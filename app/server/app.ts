import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  audit,
  auditsFor,
  db,
  ensureBaseUsers,
  newId,
  nowIso,
  seedEnterprises,
  userByKey,
  usersList,
  type Dims,
  type FieldChange,
  type Lead,
  type MinutesVersion,
  type Proposal,
  type Quote,
  type Role,
  type Tier,
  type User,
} from './store';
import {
  LlmError,
  runScenario,
  validateAssessment,
  validateEnrich,
  validateMinutes,
  validateProposal,
  validateQuote,
  validateRewrite,
} from './llm';
import { asrTranscribe, salesSync, STUB_SPECS } from '../../e2e/fixtures/stubs';
import { buildPdf } from './pdf';
import { outboundAttempts } from './outbound';

const TIERS: Tier[] = ['A', 'B', 'C'];
const DIM_KEYS: (keyof Dims)[] = ['scale', 'intent', 'budget'];
export const ENRICH_KEYS = ['employees', 'industry', 'funding_stage', 'region'];

class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

function fail(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message);
}

function currentUser(req: FastifyRequest): User {
  const sid = req.cookies['sai_sid'];
  const userId = sid ? db.sessions.get(sid) : undefined;
  const user = userId ? db.users.get(userId) : undefined;
  if (!user) fail(401, 'E_UNAUTHENTICATED', '请先登录');
  return user;
}

function requireRole(user: User, roles: Role[]): void {
  if (!roles.includes(user.role)) fail(403, 'E_FORBIDDEN', `角色 ${user.role} 无权执行该操作`);
}

function getLead(id: string): Lead {
  const lead = db.leads.get(id);
  if (!lead || lead.deleted_at) fail(404, 'E_LEAD_NOT_FOUND', '线索不存在');
  return lead;
}

function assertReadable(user: User, lead: Lead): void {
  if (user.role !== 'sales') return;
  if (lead.owner_user_id !== user.id) fail(403, 'E_FORBIDDEN', '只能查看本人负责的线索');
}

function assertEditable(user: User, lead: Lead): void {
  if (user.role === 'supervisor') return;
  if (user.role === 'sales' && lead.owner_user_id === user.id) return;
  fail(403, 'E_FORBIDDEN', '无权编辑该线索');
}

function syncSales(lead: Lead, fields: string[]): void {
  const receipt = salesSync({ lead_id: lead.id, tier: lead.tier ?? 'C', owner_user_id: lead.owner_user_id, updated_fields: fields });
  db.stubCalls.push({ stub: 'sales', operation: `POST /sales/v1/leads/${receipt.external_id}/sync`, at: receipt.synced_at });
}

function publicUser(user: User) {
  return { id: user.id, user_key: user.user_key, display_name: user.display_name, role: user.role };
}

function userById(id: string | null | undefined): User | undefined {
  return id ? db.users.get(id) : undefined;
}

function assignmentOf(leadId: string) {
  return [...db.assignments.values()].find((a) => a.lead_id === leadId) ?? null;
}

function quoteOf(leadId: string): Quote | null {
  return [...db.quotes.values()].find((q) => q.lead_id === leadId) ?? null;
}

function proposalOf(leadId: string): Proposal | null {
  return [...db.proposals.values()].find((p) => p.lead_id === leadId) ?? null;
}

function leadView(lead: Lead) {
  const enterprise = db.enterprises.get(lead.enterprise_id) ?? null;
  const owner = userById(lead.owner_user_id);
  const minutes = lead.minutes_versions
    .map((id) => db.minutes.get(id))
    .filter((item): item is MinutesVersion => Boolean(item));
  return {
    ...lead,
    enterprise,
    owner: owner ? publicUser(owner) : null,
    assignment: assignmentOf(lead.id),
    quote: quoteOf(lead.id),
    proposal: proposalOf(lead.id),
    minutes,
  };
}

function diffMinutes(lead: Lead, content: Record<string, string>): FieldChange[] {
  const fields = ['next_action', 'budget_hint', 'decision_maker'] as const;
  const changes: FieldChange[] = [];
  for (const field of fields) {
    const oldValue = lead[field];
    const newValue = content[field] ?? null;
    if ((oldValue ?? '') !== (newValue ?? '')) {
      changes.push({ field, old_value: oldValue, new_value: newValue });
    }
  }
  return changes;
}

function approveRecord(
  element: 'quote' | 'proposal',
  record: Quote | Proposal,
  user: User,
  comment: string,
): void {
  requireRole(user, ['supervisor', 'finance']);
  if (record.approvals.some((a) => a.user_id === user.id)) {
    fail(409, 'E_DUAL_CONTROL_SAME_USER', '同一账号不可重复审批，需双人复核');
  }
  if (record.approvals.some((a) => a.role === user.role)) {
    fail(409, 'E_ROLE_ALREADY_APPROVED', `角色 ${user.role} 已审批过该${element === 'quote' ? '报价' : '方案书'}`);
  }
  record.approvals.push({ role: user.role, user_id: user.id, at: nowIso(), comment });
  const roles = new Set(record.approvals.map((a) => a.role));
  if (roles.has('supervisor') && roles.has('finance')) record.status = 'approved';
  record.updated_at = nowIso();
  audit({
    entity_type: element,
    entity_id: record.id,
    action: 'approved',
    actor_id: user.id,
    note: comment,
    changes: [{ field: 'status', old_value: 'pending_approval', new_value: record.status }],
  });
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 8 * 1024 * 1024 });
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { limits: { fileSize: 4 * 1024 * 1024, files: 1 } });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const statusCode = (error as { statusCode?: number }).statusCode ?? 500;
    if (statusCode === 413) {
      return reply.code(413).send({ error: { code: 'E_FILE_TOO_LARGE', message: '文件超过 4MB 限制' } });
    }
    req.log.error(error);
    return reply.code(500).send({ error: { code: 'E_INTERNAL', message: '服务内部错误' } });
  });

  // ---------- 认证与基础 ----------
  app.get('/api/health', async () => ({ ok: true, service: 'sai-workbench', at: nowIso() }));

  app.get('/api/users', async () => ({ users: usersList().map(publicUser) }));

  app.post('/api/auth/login', async (req, reply) => {
    ensureBaseUsers();
    const body = (req.body ?? {}) as { user_key?: string };
    if (!body.user_key) fail(400, 'E_USER_KEY_REQUIRED', '缺少 user_key');
    const user = userByKey(body.user_key);
    if (!user) fail(401, 'E_UNKNOWN_USER', '用户不存在');
    const sid = randomBytes(16).toString('hex');
    db.sessions.set(sid, user.id);
    reply.setCookie('sai_sid', sid, { path: '/', httpOnly: true, sameSite: 'lax' });
    return { user: publicUser(user) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const sid = req.cookies['sai_sid'];
    if (sid) db.sessions.delete(sid);
    reply.clearCookie('sai_sid', { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => ({ user: publicUser(currentUser(req)) }));

  // ---------- 测试支撑端点（仅用于 E2E，不参与业务） ----------
  app.post('/api/test/seed', async (req) => {
    const body = (req.body ?? {}) as { run_suffix?: string };
    const suffix = String(body.run_suffix ?? randomBytes(3).toString('hex'));
    ensureBaseUsers();
    const enterprises = seedEnterprises(suffix);
    return { run_suffix: suffix, users: usersList().map(publicUser), enterprises };
  });

  app.get('/api/test/outbound', async () => ({
    attempts: outboundAttempts(),
    external: outboundAttempts().filter((a) => a.blocked),
  }));

  app.get('/api/test/stubs', async () => ({
    specs: STUB_SPECS,
    calls: db.stubCalls,
  }));

  // ---------- 线索与 AI 初判 ----------
  app.get('/api/enterprises', async (req) => {
    currentUser(req);
    return { enterprises: [...db.enterprises.values()].filter((item) => !item.deleted_at) };
  });

  app.get('/api/leads', async (req) => {
    const user = currentUser(req);
    const all = [...db.leads.values()].filter((lead) => !lead.deleted_at);
    const visible = user.role === 'sales' ? all.filter((lead) => lead.owner_user_id === user.id) : all;
    return { leads: visible.map(leadView) };
  });

  app.post('/api/leads', async (req, reply) => {
    const user = currentUser(req);
    requireRole(user, ['sales']);
    const body = (req.body ?? {}) as { enterprise_id?: string; contact_name?: string; llm_override?: string };
    const enterprise = body.enterprise_id ? db.enterprises.get(body.enterprise_id) : undefined;
    if (!enterprise || enterprise.deleted_at) fail(400, 'E_ENTERPRISE_REQUIRED', '请选择有效企业');
    const siblings = [...db.leads.values()].filter((lead) => lead.enterprise_id === enterprise.id && !lead.deleted_at);
    const lead: Lead = {
      id: newId('lead'),
      org_id: enterprise.org_id,
      site_id: enterprise.site_id,
      enterprise_id: enterprise.id,
      owner_user_id: user.id,
      contact_name: body.contact_name?.trim() || '联系人 A',
      stage: 'new',
      tier: null,
      dims: null,
      assessment: null,
      assessment_error: null,
      pending_override: null,
      enrichment: null,
      enrich_error: null,
      duplicate: { flag: siblings.length > 0 ? 'suspected' : 'none', candidate_ids: siblings.map((s) => s.id), decided_by: null, decided_at: null },
      consent: { granted: false, at: null },
      transcript: null,
      minutes_versions: [],
      active_minutes_id: null,
      last_writeback: null,
      next_action: null,
      budget_hint: null,
      decision_maker: null,
      llm_override: body.llm_override ?? null,
      created_at: nowIso(),
      created_by: user.id,
      updated_at: nowIso(),
      deleted_at: null,
    };
    try {
      const result = runScenario('lead_assessment', lead.llm_override);
      const value = validateAssessment(result.value, result.scenario);
      lead.assessment = { dims: value.dims as Dims, tier: value.tier as Tier, summary: value.summary, scenario: value.scenario };
      lead.tier = value.tier as Tier;
      lead.dims = value.dims as Dims;
      lead.stage = 'assessed';
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      lead.stage = 'assessment_failed';
      lead.assessment_error = { code: error.code, message: error.message, scenario: error.scenario };
    }
    db.leads.set(lead.id, lead);
    if (lead.duplicate.flag === 'suspected') {
      audit({ entity_type: 'lead', entity_id: lead.id, action: 'duplicate_suspected', actor_id: user.id, note: `与 ${siblings.length} 条线索疑似重复` });
    }
    const other = usersList().find((candidate) => candidate.role === 'sales' && candidate.id !== user.id);
    if (other) {
      const assignment = {
        id: newId('asg'),
        lead_id: lead.id,
        suggested_owner_id: other.id,
        reason: `按行业轮转建议由 ${other.display_name} 跟进`,
        status: 'pending' as const,
        decided_by: null,
        decided_at: null,
        created_at: nowIso(),
      };
      db.assignments.set(assignment.id, assignment);
    }
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'lead_created', actor_id: user.id, note: `来源企业 ${enterprise.name}` });
    return reply.code(201).send(leadView(lead));
  });

  app.get('/api/leads/:id', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertReadable(user, lead);
    return leadView(lead);
  });

  app.patch('/api/leads/:id/tier', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const body = (req.body ?? {}) as { dim?: keyof Dims; value?: Tier; reason?: string };
    if (!body.dim || !DIM_KEYS.includes(body.dim)) fail(400, 'E_DIM_INVALID', '只能修改 scale/intent/budget 单一维度');
    if (!body.value || !TIERS.includes(body.value)) fail(400, 'E_TIER_INVALID', '等级必须是 A/B/C');
    const reason = (body.reason ?? '').trim();
    if (!reason) fail(422, 'E_REASON_REQUIRED', '修改等级必须填写原因');
    const oldValue = lead.dims ? lead.dims[body.dim] : null;
    lead.pending_override = { dim: body.dim, value: body.value, reason, actor_id: user.id, at: nowIso() };
    lead.updated_at = nowIso();
    audit({
      entity_type: 'lead',
      entity_id: lead.id,
      action: 'tier_override_pending',
      actor_id: user.id,
      note: reason,
      changes: [{ field: `dims.${body.dim}`, old_value: oldValue, new_value: body.value }],
    });
    return { lead: leadView(lead) };
  });

  app.post('/api/leads/:id/tier/confirm', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const pending = lead.pending_override;
    if (!pending) fail(409, 'E_NO_PENDING_OVERRIDE', '没有待确认的等级调整');
    const oldDims = lead.dims ? { ...lead.dims } : null;
    if (!lead.dims) lead.dims = { scale: 'C', intent: 'C', budget: 'C' };
    lead.dims[pending.dim] = pending.value;
    lead.tier = pending.value;
    lead.pending_override = null;
    lead.updated_at = nowIso();
    syncSales(lead, [`dims.${pending.dim}`, 'tier']);
    audit({
      entity_type: 'lead',
      entity_id: lead.id,
      action: 'tier_override_confirmed',
      actor_id: user.id,
      note: pending.reason,
      changes: [{ field: `dims.${pending.dim}`, old_value: oldDims ? oldDims[pending.dim] : null, new_value: pending.value }],
    });
    return { lead: leadView(lead) };
  });

  app.post('/api/leads/:id/enrich', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    try {
      const result = runScenario('enterprise_enrich', lead.llm_override);
      const suggestions = validateEnrich(result.value, result.scenario);
      lead.enrichment = { suggestions, applied: [], applied_values: {}, at: nowIso() };
      lead.enrich_error = null;
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      lead.enrich_error = { code: error.code, message: error.message, scenario: error.scenario };
      fail(422, error.code, error.message);
    }
    return { suggestions: lead.enrichment?.suggestions ?? [] };
  });

  app.post('/api/leads/:id/enrich/apply', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const body = (req.body ?? {}) as { fields?: string[] };
    if (!Array.isArray(body.fields)) fail(400, 'E_FIELDS_REQUIRED', '请提供要采纳的字段');
    if (body.fields.length !== 3) fail(400, 'E_FIELDS_COUNT', '必须恰好采纳 3 个字段');
    const suggestions = lead.enrichment?.suggestions ?? [];
    if (!suggestions.length) fail(409, 'E_ENRICH_REQUIRED', '请先生成补全建议');
    const picked = body.fields.map((key) => suggestions.find((s) => s.key === key));
    if (picked.some((item) => !item)) fail(400, 'E_FIELD_UNKNOWN', '采纳字段不在建议列表中');
    const enterprise = db.enterprises.get(lead.enterprise_id);
    const appliedValues: Record<string, string> = {};
    for (const suggestion of picked) {
      if (!suggestion) continue;
      if (enterprise) {
        if (suggestion.key === 'employees') enterprise.employees = suggestion.value;
        else if (suggestion.key === 'industry') enterprise.industry = suggestion.value;
        else if (suggestion.key === 'funding_stage') enterprise.funding_stage = suggestion.value;
        else if (suggestion.key === 'region') enterprise.region = suggestion.value;
        enterprise.updated_at = nowIso();
      }
      appliedValues[suggestion.key] = suggestion.value;
    }
    if (!lead.enrichment) lead.enrichment = { suggestions, applied: [], applied_values: {}, at: nowIso() };
    lead.enrichment.applied = body.fields;
    lead.enrichment.applied_values = appliedValues;
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'enrich_applied', actor_id: user.id, note: `采纳字段：${body.fields.join(',')}` });
    return { lead: leadView(lead) };
  });

  // ---------- 疑似重复 ----------
  app.post('/api/leads/:id/duplicates/:candidateId/not-duplicate', async (req) => {
    const user = currentUser(req);
    const params = req.params as { id: string; candidateId: string };
    const lead = getLead(params.id);
    assertEditable(user, lead);
    if (lead.duplicate.flag !== 'suspected') fail(409, 'E_DUPLICATE_NOT_SUSPECTED', '该线索当前没有疑似重复标记');
    if (!lead.duplicate.candidate_ids.includes(params.candidateId)) fail(404, 'E_CANDIDATE_NOT_FOUND', '候选线索不存在');
    lead.duplicate = { flag: 'cleared', candidate_ids: lead.duplicate.candidate_ids, decided_by: user.id, decided_at: nowIso() };
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'duplicate_cleared', actor_id: user.id, note: '人工判定不是重复' });
    return { lead: leadView(lead) };
  });

  // ---------- 录音同意、上传与转写 ----------
  app.post('/api/leads/:id/consent', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const body = (req.body ?? {}) as { granted?: boolean };
    if (body.granted !== true) fail(400, 'E_CONSENT_NOT_CONFIRMED', '必须确认已取得录音同意');
    lead.consent = { granted: true, at: nowIso() };
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'consent_granted', actor_id: user.id, note: '已登记录音同意' });
    return { consent: lead.consent };
  });

  app.post('/api/leads/:id/recordings', async (req, reply) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    if (!lead.consent.granted) fail(409, 'E_CONSENT_REQUIRED', '未登记录音同意，拒绝上传');
    const file = await req.file();
    if (!file) fail(400, 'E_FILE_REQUIRED', '请选择音频文件');
    const buffer = await file.toBuffer();
    if (!buffer.length) fail(400, 'E_FILE_EMPTY', '音频文件为空');
    const recording = {
      id: newId('rec'),
      lead_id: lead.id,
      filename: file.filename,
      bytes: buffer.length,
      mime: file.mimetype,
      created_at: nowIso(),
    };
    db.recordings.set(recording.id, recording);
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'recording_uploaded', actor_id: user.id, note: `${file.filename} ${buffer.length} bytes` });
    return reply.code(201).send({ recording });
  });

  app.post('/api/leads/:id/transcribe', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    if (!lead.consent.granted) fail(409, 'E_CONSENT_REQUIRED', '未登记录音同意，拒绝转写');
    const recording = [...db.recordings.values()].filter((r) => r.lead_id === lead.id).pop();
    if (!recording) fail(409, 'E_RECORDING_REQUIRED', '请先上传录音');
    const result = asrTranscribe({ filename: recording.filename, bytes: recording.bytes });
    db.stubCalls.push({ stub: 'asr', operation: 'POST /asr/v1/jobs', at: nowIso() });
    lead.transcript = result.transcript;
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'transcribed', actor_id: user.id, note: `转写 ${result.duration_ms}ms` });
    return { transcript: lead.transcript, duration_ms: result.duration_ms };
  });

  // ---------- 纪要、差异预览、写回与撤销 ----------
  app.post('/api/leads/:id/minutes', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    if (!lead.transcript) fail(409, 'E_TRANSCRIPT_REQUIRED', '请先完成转写');
    const result = runScenario('minutes', lead.llm_override);
    const content = validateMinutes(result.value, result.scenario);
    const version = {
      id: newId('min'),
      lead_id: lead.id,
      version: lead.minutes_versions.length + 1,
      content,
      status: 'draft' as const,
      created_at: nowIso(),
      updated_at: nowIso(),
      deleted_at: null,
    };
    db.minutes.set(version.id, version);
    lead.minutes_versions.push(version.id);
    lead.active_minutes_id = version.id;
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'minutes_generated', actor_id: user.id, note: `v${version.version}` });
    return { minutes: version };
  });

  app.get('/api/leads/:id/minutes', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertReadable(user, lead);
    const active = lead.active_minutes_id ? db.minutes.get(lead.active_minutes_id) ?? null : null;
    const versions = lead.minutes_versions.map((id) => db.minutes.get(id)).filter((item): item is MinutesVersion => Boolean(item));
    return { minutes: active, versions };
  });

  app.patch('/api/leads/:id/minutes', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const active = lead.active_minutes_id ? db.minutes.get(lead.active_minutes_id) : undefined;
    if (!active) fail(409, 'E_MINUTES_REQUIRED', '请先生成纪要');
    const body = (req.body ?? {}) as { content?: Partial<Record<'summary' | 'next_action' | 'budget_hint' | 'decision_maker', string>> };
    const content = body.content ?? {};
    for (const field of ['summary', 'next_action', 'budget_hint', 'decision_maker'] as const) {
      if (typeof content[field] === 'string') active.content[field] = content[field] as string;
    }
    active.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'minutes_edited', actor_id: user.id, note: `v${active.version}` });
    return { minutes: active };
  });

  app.get('/api/leads/:id/minutes/diff', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertReadable(user, lead);
    const active = lead.active_minutes_id ? db.minutes.get(lead.active_minutes_id) : undefined;
    if (!active) fail(409, 'E_MINUTES_REQUIRED', '请先生成纪要');
    return { changes: diffMinutes(lead, active.content as unknown as Record<string, string>) };
  });

  app.post('/api/leads/:id/minutes/writeback', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const active = lead.active_minutes_id ? db.minutes.get(lead.active_minutes_id) : undefined;
    if (!active) fail(409, 'E_MINUTES_REQUIRED', '请先生成纪要');
    if (active.status !== 'draft') fail(409, 'E_MINUTES_STATE_INVALID', '当前纪要版本不可写回');
    const changes = diffMinutes(lead, active.content as unknown as Record<string, string>);
    for (const change of changes) {
      if (change.field === 'next_action' || change.field === 'budget_hint' || change.field === 'decision_maker') {
        lead[change.field] = change.new_value;
      }
    }
    lead.last_writeback = { version_id: active.id, changes, at: nowIso() };
    active.status = 'written_back';
    active.updated_at = nowIso();
    lead.updated_at = nowIso();
    syncSales(lead, changes.map((change) => change.field));
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'minutes_written_back', actor_id: user.id, note: `v${active.version}`, changes });
    return { lead: leadView(lead), changes };
  });

  app.post('/api/leads/:id/minutes/undo', async (req) => {
    const user = currentUser(req);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const last = lead.last_writeback;
    if (!last) fail(409, 'E_NOTHING_TO_UNDO', '没有可撤销的写回操作');
    const version = db.minutes.get(last.version_id);
    if (!version) fail(409, 'E_NOTHING_TO_UNDO', '写回版本不存在');
    for (const change of last.changes) {
      if (change.field === 'next_action' || change.field === 'budget_hint' || change.field === 'decision_maker') {
        lead[change.field] = change.old_value;
      }
    }
    version.status = 'deleted';
    version.deleted_at = nowIso();
    version.updated_at = nowIso();
    lead.last_writeback = null;
    lead.updated_at = nowIso();
    audit({ entity_type: 'lead', entity_id: lead.id, action: 'minutes_writeback_undone', actor_id: user.id, note: `v${version.version}`, changes: last.changes.map((c) => ({ field: c.field, old_value: c.new_value, new_value: c.old_value })) });
    return { lead: leadView(lead), minutes: version };
  });

  // ---------- 报价 ----------
  app.post('/api/leads/:id/quotes', async (req, reply) => {
    const user = currentUser(req);
    requireRole(user, ['sales']);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    if (quoteOf(lead.id)) fail(409, 'E_QUOTE_EXISTS', '该线索已有报价');
    const result = runScenario('quote', lead.llm_override);
    const draft = validateQuote(result.value, result.scenario);
    const quote: Quote = {
      id: newId('quote'),
      lead_id: lead.id,
      status: 'draft',
      lines: draft.lines,
      assumptions: draft.assumptions.map((a) => ({ ...a, verified: false, verified_by: null })),
      total_fen: draft.total_fen,
      approvals: [],
      created_by: user.id,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    db.quotes.set(quote.id, quote);
    audit({ entity_type: 'quote', entity_id: quote.id, action: 'quote_drafted', actor_id: user.id, note: `${quote.total_fen} 分` });
    return reply.code(201).send({ quote });
  });

  app.get('/api/quotes/:id', async (req) => {
    const user = currentUser(req);
    const quote = db.quotes.get((req.params as { id: string }).id);
    if (!quote) fail(404, 'E_QUOTE_NOT_FOUND', '报价不存在');
    const lead = getLead(quote.lead_id);
    assertReadable(user, lead);
    return { quote };
  });

  app.post('/api/quotes/:id/assumptions/:assumptionId/verify', async (req) => {
    const user = currentUser(req);
    const params = req.params as { id: string; assumptionId: string };
    const quote = db.quotes.get(params.id);
    if (!quote) fail(404, 'E_QUOTE_NOT_FOUND', '报价不存在');
    const lead = getLead(quote.lead_id);
    assertEditable(user, lead);
    const assumption = quote.assumptions.find((a) => a.id === params.assumptionId);
    if (!assumption) fail(404, 'E_ASSUMPTION_NOT_FOUND', '假设不存在');
    assumption.verified = true;
    assumption.verified_by = user.id;
    quote.updated_at = nowIso();
    audit({ entity_type: 'quote', entity_id: quote.id, action: 'assumption_verified', actor_id: user.id, note: assumption.id });
    return { quote };
  });

  app.post('/api/quotes/:id/submit', async (req) => {
    const user = currentUser(req);
    const quote = db.quotes.get((req.params as { id: string }).id);
    if (!quote) fail(404, 'E_QUOTE_NOT_FOUND', '报价不存在');
    const lead = getLead(quote.lead_id);
    assertEditable(user, lead);
    if (quote.status !== 'draft') fail(409, 'E_QUOTE_STATE_INVALID', '报价当前状态不可提交');
    const unverified = quote.assumptions.filter((a) => !a.verified);
    if (unverified.length) fail(409, 'E_ASSUMPTIONS_UNVERIFIED', `还有 ${unverified.length} 条假设未核实`);
    quote.status = 'pending_approval';
    quote.updated_at = nowIso();
    audit({ entity_type: 'quote', entity_id: quote.id, action: 'quote_submitted', actor_id: user.id, note: '提交双人审批' });
    return { quote };
  });

  app.post('/api/quotes/:id/approve', async (req) => {
    const user = currentUser(req);
    const quote = db.quotes.get((req.params as { id: string }).id);
    if (!quote) fail(404, 'E_QUOTE_NOT_FOUND', '报价不存在');
    if (quote.status !== 'pending_approval') fail(409, 'E_NOT_PENDING_APPROVAL', '报价不在待审批状态');
    const body = (req.body ?? {}) as { comment?: string };
    approveRecord('quote', quote, user, body.comment ?? '');
    return { quote };
  });

  app.get('/api/quotes/:id/export', async (req, reply) => {
    const user = currentUser(req);
    const quote = db.quotes.get((req.params as { id: string }).id);
    if (!quote) fail(404, 'E_QUOTE_NOT_FOUND', '报价不存在');
    const lead = getLead(quote.lead_id);
    assertReadable(user, lead);
    if (quote.status !== 'approved') fail(409, 'E_APPROVAL_REQUIRED', '报价未完成双人审批，禁止导出');
    const lines = [
      `Quote: ${quote.id}`,
      `Lead: ${quote.lead_id}`,
      `Status: ${quote.status}`,
      '',
      ...quote.lines.map((line) => `${line.item} x${line.qty} @ ${line.unit_price_fen} fen = ${line.qty * line.unit_price_fen} fen`),
      '',
      `Total (fen): ${quote.total_fen}`,
      `Approved by supervisor and finance: ${quote.approvals.map((a) => a.role).join(', ')}`,
    ];
    const pdf = buildPdf('Sai Workbench Quote', lines);
    audit({ entity_type: 'quote', entity_id: quote.id, action: 'quote_exported', actor_id: user.id, note: `${pdf.length} bytes` });
    return reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', 'attachment; filename="quote.pdf"')
      .send(pdf);
  });

  // ---------- 方案书 ----------
  app.post('/api/leads/:id/proposals', async (req, reply) => {
    const user = currentUser(req);
    requireRole(user, ['sales']);
    const lead = getLead((req.params as { id: string }).id);
    assertEditable(user, lead);
    const quote = quoteOf(lead.id);
    if (!quote || quote.status !== 'approved') fail(409, 'E_QUOTE_NOT_APPROVED', '报价未审批通过，不能生成方案书');
    if (proposalOf(lead.id)) fail(409, 'E_PROPOSAL_EXISTS', '该线索已有方案书');
    const result = runScenario('proposal', lead.llm_override);
    const draft = validateProposal(result.value, result.scenario);
    const proposal: Proposal = {
      id: newId('prop'),
      lead_id: lead.id,
      quote_id: quote.id,
      title: draft.title,
      chapters: draft.chapters.map((chapter) => ({ ...chapter, version: 1 })),
      status: 'draft',
      approvals: [],
      created_by: user.id,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    db.proposals.set(proposal.id, proposal);
    audit({ entity_type: 'proposal', entity_id: proposal.id, action: 'proposal_drafted', actor_id: user.id, note: `${proposal.chapters.length} 章` });
    return reply.code(201).send({ proposal });
  });

  app.get('/api/proposals/:id', async (req) => {
    const user = currentUser(req);
    const proposal = db.proposals.get((req.params as { id: string }).id);
    if (!proposal) fail(404, 'E_PROPOSAL_NOT_FOUND', '方案书不存在');
    const lead = getLead(proposal.lead_id);
    assertReadable(user, lead);
    return { proposal };
  });

  app.post('/api/proposals/:id/chapters/:index/rewrite', async (req) => {
    const user = currentUser(req);
    const params = req.params as { id: string; index: string };
    const proposal = db.proposals.get(params.id);
    if (!proposal) fail(404, 'E_PROPOSAL_NOT_FOUND', '方案书不存在');
    const lead = getLead(proposal.lead_id);
    assertEditable(user, lead);
    const index = Number(params.index);
    if (!Number.isInteger(index) || index < 0 || index >= proposal.chapters.length) fail(400, 'E_CHAPTER_INVALID', '章节序号无效');
    const body = (req.body ?? {}) as { instruction?: string };
    const instruction = (body.instruction ?? '').trim();
    if (!instruction) fail(422, 'E_INSTRUCTION_REQUIRED', '重写需要填写修改要求');
    const result = runScenario('chapter_rewrite', lead.llm_override);
    const rewritten = validateRewrite(result.value, result.scenario);
    const chapter = proposal.chapters[index];
    chapter.body = rewritten;
    chapter.version += 1;
    proposal.updated_at = nowIso();
    audit({ entity_type: 'proposal', entity_id: proposal.id, action: 'chapter_rewritten', actor_id: user.id, note: `第 ${index + 1} 章 v${chapter.version}：${instruction}` });
    return { proposal };
  });

  app.post('/api/proposals/:id/submit', async (req) => {
    const user = currentUser(req);
    const proposal = db.proposals.get((req.params as { id: string }).id);
    if (!proposal) fail(404, 'E_PROPOSAL_NOT_FOUND', '方案书不存在');
    const lead = getLead(proposal.lead_id);
    assertEditable(user, lead);
    if (proposal.status !== 'draft') fail(409, 'E_PROPOSAL_STATE_INVALID', '方案书当前状态不可提交');
    proposal.status = 'pending_approval';
    proposal.updated_at = nowIso();
    audit({ entity_type: 'proposal', entity_id: proposal.id, action: 'proposal_submitted', actor_id: user.id, note: '提交双人审批' });
    return { proposal };
  });

  app.post('/api/proposals/:id/approve', async (req) => {
    const user = currentUser(req);
    const proposal = db.proposals.get((req.params as { id: string }).id);
    if (!proposal) fail(404, 'E_PROPOSAL_NOT_FOUND', '方案书不存在');
    if (proposal.status !== 'pending_approval') fail(409, 'E_NOT_PENDING_APPROVAL', '方案书不在待审批状态');
    const body = (req.body ?? {}) as { comment?: string };
    approveRecord('proposal', proposal, user, body.comment ?? '');
    return { proposal };
  });

  app.get('/api/proposals/:id/export', async (req, reply) => {
    const user = currentUser(req);
    const proposal = db.proposals.get((req.params as { id: string }).id);
    if (!proposal) fail(404, 'E_PROPOSAL_NOT_FOUND', '方案书不存在');
    const lead = getLead(proposal.lead_id);
    assertReadable(user, lead);
    if (proposal.status !== 'approved') fail(409, 'E_APPROVAL_REQUIRED', '方案书未完成双人审批，禁止导出');
    const lines = [
      `Proposal: ${proposal.title}`,
      `Lead: ${proposal.lead_id}`,
      `Status: ${proposal.status}`,
      '',
      ...proposal.chapters.flatMap((chapter) => [chapter.title, chapter.body, '']),
      `Approved by: ${proposal.approvals.map((a) => a.role).join(', ')}`,
    ];
    const pdf = buildPdf('Sai Workbench Proposal', lines);
    audit({ entity_type: 'proposal', entity_id: proposal.id, action: 'proposal_exported', actor_id: user.id, note: `${pdf.length} bytes` });
    return reply
      .header('content-type', 'application/pdf')
      .header('content-disposition', 'attachment; filename="proposal.pdf"')
      .send(pdf);
  });

  // ---------- 审批中心与主管复核 ----------
  app.get('/api/approvals', async (req) => {
    const user = currentUser(req);
    requireRole(user, ['supervisor', 'finance']);
    const quotes = [...db.quotes.values()].filter((q) => q.status === 'pending_approval');
    const proposals = [...db.proposals.values()].filter((p) => p.status === 'pending_approval');
    return { quotes, proposals, viewer: publicUser(user) };
  });

  app.get('/api/review/assignments', async (req) => {
    const user = currentUser(req);
    requireRole(user, ['supervisor']);
    const items = [...db.assignments.values()].map((assignment) => {
      const lead = db.leads.get(assignment.lead_id);
      return {
        ...assignment,
        lead: lead ? { id: lead.id, enterprise: db.enterprises.get(lead.enterprise_id)?.name ?? '', owner: userById(lead.owner_user_id)?.display_name ?? '', tier: lead.tier } : null,
        suggested_owner: userById(assignment.suggested_owner_id)?.display_name ?? '',
      };
    });
    return { assignments: items };
  });

  app.post('/api/review/assignments/:id/approve', async (req) => {
    const user = currentUser(req);
    requireRole(user, ['supervisor']);
    const assignment = db.assignments.get((req.params as { id: string }).id);
    if (!assignment) fail(404, 'E_ASSIGNMENT_NOT_FOUND', '分配建议不存在');
    if (assignment.status !== 'pending') fail(409, 'E_ASSIGNMENT_DECIDED', '该建议已处理');
    const lead = getLead(assignment.lead_id);
    const previousOwner = lead.owner_user_id;
    lead.owner_user_id = assignment.suggested_owner_id;
    lead.updated_at = nowIso();
    assignment.status = 'approved';
    assignment.decided_by = user.id;
    assignment.decided_at = nowIso();
    syncSales(lead, ['owner_user_id']);
    audit({
      entity_type: 'assignment',
      entity_id: assignment.id,
      action: 'assignment_approved',
      actor_id: user.id,
      note: '主管同意分配建议',
      changes: [{ field: 'owner_user_id', old_value: previousOwner, new_value: assignment.suggested_owner_id }],
    });
    return { assignment, lead: leadView(lead) };
  });

  app.get('/api/review/policy', async (req) => {
    const user = currentUser(req);
    requireRole(user, ['supervisor']);
    return { policy: { dual_approval: true, duplicate_window_days: 30, assignment_suggestion: true } };
  });

  app.get('/api/audit', async (req) => {
    currentUser(req);
    const query = req.query as { entity_type?: string; entity_id?: string };
    if (!query.entity_type || !query.entity_id) fail(400, 'E_AUDIT_QUERY_REQUIRED', '请提供 entity_type 与 entity_id');
    return { events: auditsFor(query.entity_type, query.entity_id) };
  });

  // ---------- 静态前端 ----------
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');
  await app.register(fastifyStatic, { root: webRoot, wildcard: false });

  app.setNotFoundHandler((req, reply: FastifyReply) => {
    if (req.raw.url?.startsWith('/api/')) {
      return reply.code(404).send({ error: { code: 'E_NOT_FOUND', message: '接口不存在' } });
    }
    return reply.type('text/html').sendFile('index.html');
  });

  return app;
}
