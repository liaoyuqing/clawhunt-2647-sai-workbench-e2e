import { useEffect, useState } from 'react';
import { apiJson, errorText } from '../api';

export function ApprovalsPage() {
  const [quotes, setQuotes] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [error, setError] = useState('');

  async function reload() {
    const result = await apiJson<{ quotes: any[]; proposals: any[] }>('/api/approvals');
    if (result.ok) {
      setQuotes(result.data.quotes);
      setProposals(result.data.proposals);
    } else {
      setError(errorText(result));
    }
  }

  useEffect(() => { void reload(); }, []);

  async function approve(kind: 'quotes' | 'proposals', id: string) {
    setError('');
    const result = await apiJson('/api/' + kind + '/' + id + '/approve', {
      method: 'POST',
      body: JSON.stringify({ comment: '同意' }),
    });
    if (!result.ok) setError(errorText(result));
    await reload();
  }

  return (
    <main className="page" data-testid="approvals-page">
      <h1>审批中心</h1>
      <p className="muted">报价与方案书需招商主管、财务两个不同账号分别审批后生效。</p>
      {error ? <p className="error" data-testid="approvals-error">{error}</p> : null}
      <section className="card">
        <h2>待审批报价</h2>
        {quotes.length === 0 ? <p className="muted" data-testid="no-pending-quotes">暂无待审批报价</p> : null}
        {quotes.map((quote) => (
          <div key={quote.id} className="approval-row" data-testid={'approval-quote-' + quote.id}>
            <span>报价 {quote.id.slice(-8)} · 总额 {quote.total_fen} 分</span>
            <span className="muted">审批记录：{quote.approvals.map((item: any) => item.role).join('、') || '无'}</span>
            <span data-testid={'quote-approval-status-' + quote.id}>{quote.status}</span>
            <button data-testid={'approve-quote-' + quote.id} onClick={() => approve('quotes', quote.id)}>审批通过</button>
          </div>
        ))}
      </section>
      <section className="card">
        <h2>待审批方案书</h2>
        {proposals.length === 0 ? <p className="muted" data-testid="no-pending-proposals">暂无待审批方案书</p> : null}
        {proposals.map((proposal) => (
          <div key={proposal.id} className="approval-row" data-testid={'approval-proposal-' + proposal.id}>
            <span>{proposal.title}</span>
            <span className="muted">审批记录：{proposal.approvals.map((item: any) => item.role).join('、') || '无'}</span>
            <span data-testid={'proposal-approval-status-' + proposal.id}>{proposal.status}</span>
            <button data-testid={'approve-proposal-' + proposal.id} onClick={() => approve('proposals', proposal.id)}>审批通过</button>
          </div>
        ))}
      </section>
    </main>
  );
}
