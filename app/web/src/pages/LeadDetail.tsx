import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiJson, errorText } from '../api';
import type { CurrentUser } from '../App';

type JsonResult = { ok: boolean; status: number; data: any };

export function LeadDetail({ leadId, user, onChanged }: { leadId: string; user: CurrentUser; onChanged: () => void }) {
  const [lead, setLead] = useState<any>(null);
  const [error, setError] = useState('');
  const [tierDim, setTierDim] = useState('scale');
  const [tierValue, setTierValue] = useState('B');
  const [tierReason, setTierReason] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [minutesForm, setMinutesForm] = useState<Record<string, string>>({});
  const [diff, setDiff] = useState<any[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  async function reload() {
    const result = await apiJson<any>('/api/leads/' + leadId);
    if (result.ok) setLead(result.data);
    else setError(errorText(result));
  }

  useEffect(() => { void reload(); }, [leadId]);

  useEffect(() => {
    const active = lead?.minutes?.find((item: any) => item.id === lead.active_minutes_id);
    if (active) setMinutesForm({ ...active.content });
  }, [lead?.active_minutes_id, lead?.minutes]);

  async function run(request: () => Promise<JsonResult>) {
    setError('');
    const result = await request();
    if (!result.ok) setError(errorText(result));
    await reload();
    onChanged();
    return result;
  }

  async function download(path: string, filename: string) {
    setError('');
    const response = await fetch(path);
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      setError(`${payload?.error?.code ?? 'E_HTTP'}：${payload?.error?.message ?? '导出失败'}`);
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  if (!lead) {
    return <p className="muted">加载线索…</p>;
  }

  const duplicate = lead.duplicate ?? { flag: 'none' };
  const quote = lead.quote;
  const proposal = lead.proposal;
  const activeMinutes = lead.minutes?.find((item: any) => item.id === lead.active_minutes_id);

  function togglePick(key: string) {
    setPicked((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  }

  async function createLeadTier(event: FormEvent) {
    event.preventDefault();
    await run(() => apiJson('/api/leads/' + leadId + '/tier', {
      method: 'PATCH',
      body: JSON.stringify({ dim: tierDim, value: tierValue, reason: tierReason }),
    }));
  }

  async function uploadRecording() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setError('请选择音频文件'); return; }
    const form = new FormData();
    form.append('file', file);
    await run(() => apiJson('/api/leads/' + leadId + '/recordings', { method: 'POST', body: form }));
  }

  return (
    <article className="lead-detail" data-testid="lead-detail">
      <header className="detail-head">
        <div>
          <h1 data-testid="lead-enterprise">{lead.enterprise?.name}</h1>
          <p className="muted">负责人：{lead.owner?.display_name} · 阶段：<span data-testid="lead-stage">{lead.stage}</span></p>
        </div>
        <div className="tier-box">
          <span className="badge" data-testid="tier-badge">分档 {lead.tier ?? '未判定'}</span>
          <div className="dims">
            <span data-testid="dim-scale">规模 {lead.dims?.scale ?? '-'}</span>
            <span data-testid="dim-intent">意向 {lead.dims?.intent ?? '-'}</span>
            <span data-testid="dim-budget">预算 {lead.dims?.budget ?? '-'}</span>
          </div>
        </div>
      </header>

      {error ? <p className="error" data-testid="action-error">{error}</p> : null}

      <section className="card" data-testid="assessment-card">
        <h2>AI 初判</h2>
        {lead.assessment_error ? (
          <p className="error" data-testid="assessment-error">AI 初判失败：{lead.assessment_error.code} · {lead.assessment_error.message}</p>
        ) : (
          <p data-testid="assessment-summary">{lead.assessment?.summary}</p>
        )}
      </section>

      <section className="card">
        <h2>等级调整（单一维度）</h2>
        <form className="row" onSubmit={createLeadTier}>
          <select data-testid="tier-dim" value={tierDim} onChange={(event) => setTierDim(event.target.value)}>
            <option value="scale">规模</option>
            <option value="intent">意向</option>
            <option value="budget">预算</option>
          </select>
          <select data-testid="tier-value" value={tierValue} onChange={(event) => setTierValue(event.target.value)}>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </select>
          <input data-testid="tier-reason" aria-label="填写调整原因" value={tierReason} onChange={(event) => setTierReason(event.target.value)} />
          <button data-testid="save-tier" type="submit">保存调整</button>
        </form>
        {lead.pending_override ? (
          <div className="pending" data-testid="pending-override">
            <span>待确认：{lead.pending_override.dim} → {lead.pending_override.value}，原因：{lead.pending_override.reason}</span>
            <button data-testid="confirm-tier" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/tier/confirm', { method: 'POST' }))}>确认写回</button>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h2>企业信息补全</h2>
        <button data-testid="enrich-generate" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/enrich', { method: 'POST' }))}>生成补全建议</button>
        {lead.enrich_error ? <p className="error" data-testid="enrich-error">{lead.enrich_error.code}：{lead.enrich_error.message}</p> : null}
        <div className="options" data-testid="enrich-options">
          {(lead.enrichment?.suggestions ?? []).map((suggestion: any) => (
            <label key={suggestion.key} className="option">
              <input
                type="checkbox"
                data-testid={'enrich-option-' + suggestion.key}
                checked={picked.includes(suggestion.key)}
                onChange={() => togglePick(suggestion.key)}
              />
              {suggestion.label}：{suggestion.value}
            </label>
          ))}
        </div>
        <button data-testid="enrich-apply" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/enrich/apply', { method: 'POST', body: JSON.stringify({ fields: picked }) }))}>采纳所选</button>
        {lead.enrichment?.applied?.length ? (
          <p className="ok" data-testid="enrich-applied">已采纳：{Object.entries(lead.enrichment.applied_values ?? {}).map(([key, value]) => `${key}=${value}`).join('；')}</p>
        ) : null}
      </section>

      {duplicate.flag === 'suspected' ? (
        <section className="card warn" data-testid="duplicate-badge">
          <h2>疑似重复</h2>
          <p>与 {duplicate.candidate_ids.length} 条既有线索疑似重复</p>
          <button data-testid="duplicate-clear" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/duplicates/' + duplicate.candidate_ids[0] + '/not-duplicate', { method: 'POST' }))}>标记不是重复</button>
        </section>
      ) : (
        <p className="muted" data-testid="duplicate-state">重复判定：{duplicate.flag === 'cleared' ? '已人工确认不是重复' : '无重复'}</p>
      )}

      <section className="card">
        <h2>录音同意与转写</h2>
        {lead.consent?.granted ? (
          <p className="ok" data-testid="consent-state">已登记录音同意</p>
        ) : (
          <button data-testid="consent-grant" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/consent', { method: 'POST', body: JSON.stringify({ granted: true }) }))}>登记已取得录音同意</button>
        )}
        <div className="row">
          <input ref={fileRef} type="file" accept="audio/*" data-testid="recording-input" />
          <button data-testid="upload-recording" onClick={uploadRecording}>上传录音</button>
          <button data-testid="transcribe" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/transcribe', { method: 'POST' }))}>转写</button>
        </div>
        {lead.transcript ? <p className="transcript" data-testid="transcript">{lead.transcript}</p> : null}
      </section>

      <section className="card">
        <h2>拜访纪要</h2>
        <button data-testid="minutes-generate" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/minutes', { method: 'POST' }))}>生成纪要</button>
        {activeMinutes ? (
          <div className="stack">
            <label>摘要<textarea data-testid="minutes-summary" value={minutesForm.summary ?? ''} onChange={(event) => setMinutesForm({ ...minutesForm, summary: event.target.value })} /></label>
            <label>下一步动作<input data-testid="minutes-next-action" value={minutesForm.next_action ?? ''} onChange={(event) => setMinutesForm({ ...minutesForm, next_action: event.target.value })} /></label>
            <label>预算线索<input data-testid="minutes-budget-hint" value={minutesForm.budget_hint ?? ''} onChange={(event) => setMinutesForm({ ...minutesForm, budget_hint: event.target.value })} /></label>
            <label>决策人<input data-testid="minutes-decision-maker" value={minutesForm.decision_maker ?? ''} onChange={(event) => setMinutesForm({ ...minutesForm, decision_maker: event.target.value })} /></label>
            <div className="row">
              <button data-testid="save-minutes" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/minutes', { method: 'PATCH', body: JSON.stringify({ content: minutesForm }) }))}>保存修改</button>
              <button data-testid="preview-diff" onClick={async () => { const result = await apiJson<any>('/api/leads/' + leadId + '/minutes/diff'); if (result.ok) { setDiff(result.data.changes); setError(''); } else setError(errorText(result)); }}>预览差异</button>
              <button data-testid="writeback" onClick={async () => { await run(() => apiJson('/api/leads/' + leadId + '/minutes/writeback', { method: 'POST' })); setDiff([]); }}>一键写回</button>
              {lead.last_writeback ? (
                <button data-testid="undo-writeback" onClick={async () => { await run(() => apiJson('/api/leads/' + leadId + '/minutes/undo', { method: 'POST' })); setDiff([]); }}>撤销写回</button>
              ) : null}
            </div>
            <div data-testid="diff-list">
              {diff.map((change) => (
                <div key={change.field} data-testid={'diff-' + change.field}>
                  {change.field}：{change.old_value ?? '空'} → {change.new_value ?? '空'}
                </div>
              ))}
            </div>
            <p className="muted" data-testid="minutes-versions">
              版本：{lead.minutes.map((item: any) => `v${item.version}:${item.status}`).join('、')}
            </p>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h2>报价</h2>
        {quote ? (
          <div className="stack">
            <p>状态：<span data-testid="quote-status">{quote.status}</span> · 总额 {quote.total_fen} 分</p>
            <ul className="lines">
              {quote.lines.map((line: any, index: number) => (
                <li key={index}>{line.item} × {line.qty} @ {line.unit_price_fen} 分</li>
              ))}
            </ul>
            <div data-testid="quote-assumptions">
              {quote.assumptions.map((assumption: any) => (
                <div key={assumption.id} className="row" data-testid={'assumption-' + assumption.id}>
                  <span>{assumption.text}</span>
                  {assumption.verified ? (
                    <span className="ok">已核实</span>
                  ) : (
                    <button data-testid={'verify-' + assumption.id} onClick={() => run(() => apiJson('/api/quotes/' + quote.id + '/assumptions/' + assumption.id + '/verify', { method: 'POST' }))}>核实</button>
                  )}
                </div>
              ))}
            </div>
            <div className="row">
              <button data-testid="quote-submit" onClick={() => run(() => apiJson('/api/quotes/' + quote.id + '/submit', { method: 'POST' }))}>提交审批</button>
              <button data-testid="quote-export" onClick={() => download('/api/quotes/' + quote.id + '/export', 'quote.pdf')}>导出 PDF</button>
            </div>
            <p className="muted" data-testid="quote-approvals">审批记录：{quote.approvals.map((item: any) => item.role).join('、') || '无'}</p>
          </div>
        ) : (
          <button data-testid="quote-generate" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/quotes', { method: 'POST' }))}>生成报价草稿</button>
        )}
      </section>

      <section className="card">
        <h2>方案书</h2>
        {proposal ? (
          <div className="stack">
            <p>状态：<span data-testid="proposal-status">{proposal.status}</span> · {proposal.title}</p>
            {proposal.chapters.map((chapter: any, index: number) => (
              <div key={index} className="chapter">
                <h3>{chapter.title}</h3>
                <p data-testid={'chapter-body-' + index}>{chapter.body}</p>
                <span className="muted" data-testid={'chapter-version-' + index}>v{chapter.version}</span>
                <div className="row">
                  <input data-testid={'chapter-instruction-' + index} aria-label="重写要求" />
                  <button data-testid={'chapter-rewrite-' + index} onClick={(event) => {
                    const input = (event.currentTarget.parentElement?.querySelector('input') as HTMLInputElement | null);
                    run(() => apiJson('/api/proposals/' + proposal.id + '/chapters/' + index + '/rewrite', { method: 'POST', body: JSON.stringify({ instruction: input?.value ?? '' }) }));
                  }}>重写本章</button>
                </div>
              </div>
            ))}
            <div className="row">
              <button data-testid="proposal-submit" onClick={() => run(() => apiJson('/api/proposals/' + proposal.id + '/submit', { method: 'POST' }))}>提交审批</button>
              <button data-testid="proposal-export" onClick={() => download('/api/proposals/' + proposal.id + '/export', 'proposal.pdf')}>导出方案书</button>
            </div>
            <p className="muted" data-testid="proposal-approvals">审批记录：{proposal.approvals.map((item: any) => item.role).join('、') || '无'}</p>
          </div>
        ) : (
          <button data-testid="proposal-generate" onClick={() => run(() => apiJson('/api/leads/' + leadId + '/proposals', { method: 'POST' }))}>生成方案书</button>
        )}
      </section>
    </article>
  );
}
