// 外部模块接口桩：S2-IAM（身份与数据范围）、S3-SALES（业务员工作台同步）、ASR（转写）。
// 服务端只依赖这里的纯函数，不发起任何真实网络请求；替换点见 docs/stubs.md。

export interface StubSpec {
  id: string;
  name: string;
  replaces: string;
  real_endpoint: string;
  request_fields: string[];
  response_fields: string[];
  note: string;
}

export const STUB_SPECS: StubSpec[] = [
  {
    id: 'iam',
    name: 'S2-IAM 身份与数据范围桩',
    replaces: 'S2-IAM 的用户目录、登录态与数据范围判定',
    real_endpoint: 'POST /iam/v1/sessions、GET /iam/v1/users、GET /iam/v1/scopes',
    request_fields: ['user_key', 'org_id', 'role'],
    response_fields: ['user_id', 'display_name', 'role', 'data_scope'],
    note: '本工程用固定 4 个虚构账号（2 业务员/1 主管/1 财务）与内存会话表替代；数据范围规则为“业务员仅本人线索”。',
  },
  {
    id: 'sales',
    name: 'S3-SALES 业务员工作台同步桩',
    replaces: '线索写回后向业务员工作台推送最新状态',
    real_endpoint: 'POST /sales/v1/leads/{lead_id}/sync',
    request_fields: ['lead_id', 'tier', 'owner_user_id', 'updated_fields'],
    response_fields: ['external_id', 'synced_at', 'status'],
    note: '本工程返回固定格式的同步回执并写入审计事件，不发起网络请求。',
  },
  {
    id: 'asr',
    name: 'ASR 转写桩',
    replaces: '录音转写服务',
    real_endpoint: 'POST /asr/v1/transcriptions',
    request_fields: ['audio_filename', 'audio_bytes', 'language'],
    response_fields: ['transcript', 'duration_ms', 'segments'],
    note: '依据上传文件元数据返回固定虚构文本，用于验证上传→转写→纪要链路。',
  },
];

export interface StubUser {
  user_key: string;
  display_name: string;
  role: 'sales' | 'supervisor' | 'finance';
}

// IAM 桩的用户目录（虚构代号，不含任何真实姓名或企业信息）
export function iamDirectory(): StubUser[] {
  return [
    { user_key: 'sales_a', display_name: '业务员 A', role: 'sales' },
    { user_key: 'sales_b', display_name: '业务员 B', role: 'sales' },
    { user_key: 'supervisor', display_name: '招商主管', role: 'supervisor' },
    { user_key: 'finance', display_name: '财务', role: 'finance' },
  ];
}

export interface AsrResult {
  transcript: string;
  duration_ms: number;
  segments: { start_ms: number; end_ms: number; text: string }[];
}

// ASR 桩：根据文件名长度派生一个固定时长，输出虚构转写文本
export function asrTranscribe(input: { filename: string; bytes: number }): AsrResult {
  const minutes = Math.max(1, Math.round(input.bytes / 16000));
  const text = `客户（代号甲）：我们关注试点范围与验收口径，希望先在小范围验证。（虚构转写，时长约 ${minutes} 分钟）`;
  return {
    transcript: text,
    duration_ms: minutes * 60000,
    segments: [
      { start_ms: 0, end_ms: 15000, text: '我们关注试点范围与验收口径。' },
      { start_ms: 15000, end_ms: minutes * 60000, text: '希望先在小范围验证，再决定是否扩大。' },
    ],
  };
}

export interface SalesSyncReceipt {
  external_id: string;
  synced_at: string;
  status: 'synced';
}

// S3-SALES 桩：返回固定格式同步回执
export function salesSync(input: { lead_id: string; tier: string; owner_user_id: string; updated_fields: string[] }): SalesSyncReceipt {
  return {
    external_id: `sales-${input.lead_id.slice(0, 8)}`,
    synced_at: new Date().toISOString(),
    status: 'synced',
  };
}
