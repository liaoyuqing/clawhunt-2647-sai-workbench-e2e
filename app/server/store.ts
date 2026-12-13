// 内存数据层：服务进程内保存虚构业务数据，字段形态与 PostgreSQL 16 业务表一致
// （id/org_id/site_id/created_at/created_by/updated_at/deleted_at），便于后续替换真实库。
import { randomUUID } from 'node:crypto';
import { iamDirectory } from '../../e2e/fixtures/stubs';

export type Role = 'sales' | 'supervisor' | 'finance';
export type Tier = 'A' | 'B' | 'C';

export interface User {
  id: string;
  user_key: string;
  display_name: string;
  role: Role;
  org_id: string;
  created_at: string;
}

export interface Enterprise {
  id: string;
  org_id: string;
  site_id: string;
  name: string;
  industry: string;
  employees: string;
  region: string;
  funding_stage: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Dims {
  scale: Tier;
  intent: Tier;
  budget: Tier;
}

export interface Assessment {
  dims: Dims;
  tier: Tier;
  summary: string;
  scenario: string;
}

export interface EnrichField {
  key: string;
  label: string;
  value: string;
}

export interface FieldChange {
  field: string;
  old_value: string | null;
  new_value: string | null;
}

export interface Lead {
  id: string;
  org_id: string;
  site_id: string;
  enterprise_id: string;
  owner_user_id: string;
  contact_name: string;
  stage: 'new' | 'assessed' | 'assessment_failed';
  tier: Tier | null;
  dims: Dims | null;
  assessment: Assessment | null;
  assessment_error: { code: string; message: string; scenario: string } | null;
  pending_override: { dim: keyof Dims; value: Tier; reason: string; actor_id: string; at: string } | null;
  enrichment: { suggestions: EnrichField[]; applied: string[]; applied_values: Record<string, string>; at: string } | null;
  enrich_error: { code: string; message: string; scenario: string } | null;
  duplicate: { flag: 'none' | 'suspected' | 'cleared'; candidate_ids: string[]; decided_by: string | null; decided_at: string | null };
  consent: { granted: boolean; at: string | null };
  transcript: string | null;
  minutes_versions: string[];
  active_minutes_id: string | null;
  last_writeback: { version_id: string; changes: FieldChange[]; at: string } | null;
  next_action: string | null;
  budget_hint: string | null;
  decision_maker: string | null;
  llm_override: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface MinutesVersion {
  id: string;
  lead_id: string;
  version: number;
  content: { summary: string; next_action: string; budget_hint: string; decision_maker: string };
  status: 'draft' | 'written_back' | 'deleted';
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Recording {
  id: string;
  lead_id: string;
  filename: string;
  bytes: number;
  mime: string;
  created_at: string;
}

export interface ReviewAssignment {
  id: string;
  lead_id: string;
  suggested_owner_id: string;
  reason: string;
  status: 'pending' | 'approved';
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface ApprovalRecord {
  role: Role;
  user_id: string;
  at: string;
  comment: string;
}

export interface Quote {
  id: string;
  lead_id: string;
  status: 'draft' | 'pending_approval' | 'approved';
  lines: { item: string; qty: number; unit_price_fen: number }[];
  assumptions: { id: string; text: string; verified: boolean; verified_by: string | null }[];
  total_fen: number;
  approvals: ApprovalRecord[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Proposal {
  id: string;
  lead_id: string;
  quote_id: string;
  title: string;
  chapters: { title: string; body: string; version: number }[];
  status: 'draft' | 'pending_approval' | 'approved';
  approvals: ApprovalRecord[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface AuditEvent {
  id: string;
  entity_type: 'lead' | 'quote' | 'proposal' | 'assignment';
  entity_id: string;
  action: string;
  actor_id: string;
  note: string;
  changes: FieldChange[];
  at: string;
}

export interface StubCall {
  stub: 'iam' | 'sales' | 'asr';
  operation: string;
  at: string;
}

const ORG_ID = 'org-0001';
const SITE_ID = 'site-0001';

export const db = {
  users: new Map<string, User>(),
  sessions: new Map<string, string>(),
  enterprises: new Map<string, Enterprise>(),
  leads: new Map<string, Lead>(),
  minutes: new Map<string, MinutesVersion>(),
  recordings: new Map<string, Recording>(),
  assignments: new Map<string, ReviewAssignment>(),
  quotes: new Map<string, Quote>(),
  proposals: new Map<string, Proposal>(),
  audits: [] as AuditEvent[],
  stubCalls: [] as StubCall[],
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

export function ensureBaseUsers(): User[] {
  const created: User[] = [];
  for (const spec of iamDirectory()) {
    db.stubCalls.push({ stub: 'iam', operation: 'GET /iam/v1/users', at: nowIso() });
    let user = [...db.users.values()].find((u) => u.user_key === spec.user_key);
    if (!user) {
      user = {
        id: newId('usr'),
        user_key: spec.user_key,
        display_name: spec.display_name,
        role: spec.role,
        org_id: ORG_ID,
        created_at: nowIso(),
      };
      db.users.set(user.id, user);
      created.push(user);
    }
  }
  return created;
}

export function usersList(): User[] {
  return [...db.users.values()];
}

export function userByKey(key: string): User | undefined {
  return [...db.users.values()].find((u) => u.user_key === key);
}

// 企业名一律使用代号，追加每次运行唯一后缀，测试不得硬编码企业名。
const ENTERPRISE_BANK = ['示例企业甲', '示例企业乙', '示例企业丙', '示例企业丁', '示例企业戊', '示例企业己'];
const INDUSTRIES = ['智能装备', '生物医药', '新材料', '数字服务', '现代物流', '食品加工'];
const REGIONS = ['华东', '华南', '华北', '西南', '华中', '东北'];

export function seedEnterprises(suffix: string): Enterprise[] {
  const out: Enterprise[] = [];
  for (let i = 0; i < 3; i += 1) {
    const id = newId('ent');
    const ent: Enterprise = {
      id,
      org_id: ORG_ID,
      site_id: SITE_ID,
      name: `${ENTERPRISE_BANK[i]}-${suffix}`,
      industry: INDUSTRIES[i],
      employees: `${80 + i * 40} 人`,
      region: REGIONS[i],
      funding_stage: i === 0 ? 'A 轮' : '未披露',
      created_at: nowIso(),
      updated_at: nowIso(),
      deleted_at: null,
    };
    db.enterprises.set(id, ent);
    out.push(ent);
  }
  return out;
}

export function audit(input: {
  entity_type: AuditEvent['entity_type'];
  entity_id: string;
  action: string;
  actor_id: string;
  note?: string;
  changes?: FieldChange[];
}): AuditEvent {
  const event: AuditEvent = {
    id: newId('aud'),
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    action: input.action,
    actor_id: input.actor_id,
    note: input.note ?? '',
    changes: input.changes ?? [],
    at: nowIso(),
  };
  db.audits.push(event);
  return event;
}

export function auditsFor(entityType: string, entityId: string): AuditEvent[] {
  return db.audits.filter((a) => a.entity_type === entityType && a.entity_id === entityId);
}
