import { useEffect, useState } from 'react';
import { apiJson, errorText } from '../api';

export function ReviewPage() {
  const [assignments, setAssignments] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>(null);
  const [error, setError] = useState('');

  async function reload() {
    const result = await apiJson<{ assignments: any[] }>('/api/review/assignments');
    if (result.ok) setAssignments(result.data.assignments);
    else setError(errorText(result));
    const policyResult = await apiJson<{ policy: any }>('/api/review/policy');
    if (policyResult.ok) setPolicy(policyResult.data.policy);
  }

  useEffect(() => { void reload(); }, []);

  async function approve(id: string) {
    setError('');
    const result = await apiJson('/api/review/assignments/' + id + '/approve', { method: 'POST' });
    if (!result.ok) setError(errorText(result));
    await reload();
  }

  return (
    <main className="page" data-testid="review-page">
      <h1>主管复核</h1>
      {policy ? (
        <p className="muted" data-testid="review-policy">
          复核策略：双人审批 {policy.dual_approval ? '开启' : '关闭'} · 重复判定窗口 {policy.duplicate_window_days} 天 · 分配建议 {policy.assignment_suggestion ? '开启' : '关闭'}
        </p>
      ) : null}
      {error ? <p className="error" data-testid="review-error">{error}</p> : null}
      <section className="card">
        <h2>分配建议</h2>
        {assignments.length === 0 ? <p className="muted" data-testid="no-assignments">暂无分配建议</p> : null}
        {assignments.map((assignment) => (
          <div key={assignment.id} className="approval-row" data-testid={'assignment-' + assignment.id}>
            <span>{assignment.lead?.enterprise || assignment.lead_id} · 当前负责人 {assignment.lead?.owner}</span>
            <span className="muted">建议 {assignment.suggested_owner}：{assignment.reason}</span>
            <span data-testid={'assignment-status-' + assignment.id}>{assignment.status}</span>
            {assignment.status === 'pending' ? (
              <button data-testid={'approve-assignment-' + assignment.id} onClick={() => approve(assignment.id)}>同意分配</button>
            ) : null}
          </div>
        ))}
      </section>
    </main>
  );
}
