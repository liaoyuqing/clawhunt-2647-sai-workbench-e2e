import { useEffect, useState } from 'react';
import { apiJson, errorText } from '../api';
import type { CurrentUser } from '../App';
import { LeadDetail } from './LeadDetail';

interface LeadSummary {
  id: string;
  stage: string;
  tier: string | null;
  enterprise: { name: string; industry: string } | null;
  owner: { display_name: string } | null;
  duplicate: { flag: string };
}

interface Enterprise { id: string; name: string; industry: string }

export function LeadsPage({ user, leadId, onSelect }: { user: CurrentUser; leadId: string | null; onSelect: (id: string | null) => void }) {
  const [leads, setLeads] = useState<LeadSummary[]>([]);
  const [enterprises, setEnterprises] = useState<Enterprise[]>([]);
  const [enterpriseId, setEnterpriseId] = useState('');
  const [contact, setContact] = useState('联系人 A');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function reload() {
    const result = await apiJson<{ leads: LeadSummary[] }>('/api/leads');
    if (result.ok) setLeads(result.data.leads);
    const entResult = await apiJson<{ enterprises: Enterprise[] }>('/api/enterprises');
    if (entResult.ok) {
      setEnterprises(entResult.data.enterprises);
      setEnterpriseId((current) => current || entResult.data.enterprises[0]?.id || '');
    }
  }

  useEffect(() => { void reload(); }, [leadId]);

  async function createLead(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!enterpriseId) { setError('请选择企业'); return; }
    setBusy(true);
    const result = await apiJson<LeadSummary>('/api/leads', {
      method: 'POST',
      body: JSON.stringify({ enterprise_id: enterpriseId, contact_name: contact }),
    });
    setBusy(false);
    if (!result.ok) { setError(errorText(result)); return; }
    await reload();
    onSelect(result.data.id);
  }

  return (
    <div className="workspace">
      <aside className="sidebar" data-testid="lead-list">
        <h2>线索</h2>
        <form className="stack" data-testid="new-lead-form" onSubmit={createLead}>
          <label>企业
            <select data-testid="enterprise-select" value={enterpriseId} onChange={(event) => setEnterpriseId(event.target.value)}>
              {enterprises.map((enterprise) => (
                <option key={enterprise.id} value={enterprise.id}>{enterprise.name}</option>
              ))}
            </select>
          </label>
          <label>联系人<input data-testid="contact-input" value={contact} onChange={(event) => setContact(event.target.value)} /></label>
          <button data-testid="create-lead" type="submit" disabled={busy}>新建线索</button>
        </form>
        {error ? <p className="error" data-testid="list-error">{error}</p> : null}
        <div className="lead-items">
          {leads.map((lead) => (
            <button
              key={lead.id}
              className={`lead-item ${lead.id === leadId ? 'active' : ''}`}
              data-testid={`lead-item-${lead.id}`}
              onClick={() => onSelect(lead.id)}
            >
              <span className="lead-name">{lead.enterprise?.name ?? lead.id}</span>
              <span className="lead-meta">{lead.tier ? `分档 ${lead.tier}` : lead.stage} · {lead.owner?.display_name ?? '未分配'}</span>
            </button>
          ))}
        </div>
      </aside>
      <section className="detail">
        {leadId ? <LeadDetail key={leadId} leadId={leadId} user={user} onChanged={reload} /> : <p className="muted">选择左侧线索查看详情</p>}
      </section>
    </div>
  );
}
