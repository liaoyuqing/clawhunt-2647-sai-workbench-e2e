import { useEffect, useState } from 'react';
import { apiJson, errorText } from './api';
import { LeadsPage } from './pages/LeadsPage';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { ReviewPage } from './pages/ReviewPage';

export interface CurrentUser {
  id: string;
  user_key: string;
  display_name: string;
  role: 'sales' | 'supervisor' | 'finance';
}

const ACCOUNTS: { key: string; label: string }[] = [
  { key: 'sales_a', label: '业务员 A' },
  { key: 'sales_b', label: '业务员 B' },
  { key: 'supervisor', label: '招商主管' },
  { key: 'finance', label: '财务' },
];

type Tab = 'leads' | 'approvals' | 'review';

export function App() {
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState<Tab>('leads');
  const [leadId, setLeadId] = useState<string | null>(null);

  useEffect(() => {
    apiJson<{ user: CurrentUser }>('/api/auth/me')
      .then((result) => { if (result.ok) setMe(result.data.user); })
      .finally(() => setChecking(false));
  }, []);

  async function login(userKey: string) {
    setLoginError('');
    const result = await apiJson<{ user: CurrentUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ user_key: userKey }),
    });
    if (!result.ok) { setLoginError(errorText(result)); return; }
    setMe(result.data.user);
    setTab('leads');
    setLeadId(null);
  }

  async function logout() {
    await apiJson('/api/auth/logout', { method: 'POST' });
    setMe(null);
    setTab('leads');
    setLeadId(null);
  }

  if (checking) {
    return <main className="centered">加载中…</main>;
  }

  if (!me) {
    return (
      <main className="centered" data-testid="login-screen">
        <h1>招商 AI 工作台</h1>
        <p className="muted">请选择演示账号登录（全部为虚构账号）</p>
        <div className="account-grid">
          {ACCOUNTS.map((account) => (
            <button key={account.key} data-testid={`login-${account.key}`} onClick={() => login(account.key)}>
              {account.label}
            </button>
          ))}
        </div>
        {loginError ? <p className="error" data-testid="login-error">{loginError}</p> : null}
      </main>
    );
  }

  const canApprove = me.role === 'supervisor' || me.role === 'finance';

  return (
    <div className="app" data-testid="workspace">
      <header className="topbar">
        <strong>招商 AI 工作台</strong>
        <nav>
          <button data-testid="tab-leads" className={tab === 'leads' ? 'active' : ''} onClick={() => setTab('leads')}>线索</button>
          {canApprove ? (
            <button data-testid="tab-approvals" className={tab === 'approvals' ? 'active' : ''} onClick={() => setTab('approvals')}>审批中心</button>
          ) : null}
          {me.role === 'supervisor' ? (
            <button data-testid="tab-review" className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}>主管复核</button>
          ) : null}
        </nav>
        <span className="user" data-testid="current-user">{me.display_name}（{me.user_key}）· {me.role}</span>
        <button data-testid="logout" onClick={logout}>退出</button>
      </header>
      {tab === 'leads' ? <LeadsPage user={me} leadId={leadId} onSelect={setLeadId} /> : null}
      {tab === 'approvals' && canApprove ? <ApprovalsPage /> : null}
      {tab === 'review' && me.role === 'supervisor' ? <ReviewPage /> : null}
    </div>
  );
}
