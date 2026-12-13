// FakeLLM 场景文件：服务端（app/server/llm.ts）与测试共用同一份场景定义。
// 每个场景给出该任务返回的预设输出；default 场景用于正常路径，invalid-* 场景用于
// 验证「桩返回非法输出时用例会红」。输出全部为虚构示例，不含真实企业或个人信息。

export type LlmTask =
  | 'lead_assessment'
  | 'enterprise_enrich'
  | 'minutes'
  | 'quote'
  | 'proposal'
  | 'chapter_rewrite';

export interface LlmScenario {
  id: string;
  task: LlmTask | 'any';
  kind: 'json' | 'raw';
  description: string;
  output: unknown;
  invalid?: 'structure' | 'bounds';
}

export const SCENARIOS: Record<string, LlmScenario> = {
  'assessment-default': {
    id: 'assessment-default',
    task: 'lead_assessment',
    kind: 'json',
    description: '线索初判：三维等级与总分档',
    output: {
      dims: { scale: 'B', intent: 'A', budget: 'C' },
      tier: 'B',
      summary: '规模中等、意向明确、预算待核实（虚构示例输出）',
    },
  },
  'enrich-default': {
    id: 'enrich-default',
    task: 'enterprise_enrich',
    kind: 'json',
    description: '企业信息补全：四条字段建议',
    output: {
      fields: [
        { key: 'employees', label: '员工规模', value: '120 人' },
        { key: 'industry', label: '行业细分', value: '智能装备制造' },
        { key: 'funding_stage', label: '融资阶段', value: 'B 轮' },
        { key: 'region', label: '所在区域', value: '华东' },
      ],
    },
  },
  'minutes-default': {
    id: 'minutes-default',
    task: 'minutes',
    kind: 'json',
    description: '沟通纪要：摘要、下一步、预算线索、决策人',
    output: {
      summary: '客户关注交付周期与试点范围（虚构示例输出）',
      next_action: '下周三前发送试点方案',
      budget_hint: '预算区间 10-15 万元',
      decision_maker: '决策人代号 甲',
    },
  },
  'quote-default': {
    id: 'quote-default',
    task: 'quote',
    kind: 'json',
    description: '报价草稿：两行明细与两条待核实假设',
    output: {
      lines: [
        { item: '方案设计', qty: 1, unit_price_fen: 60000 },
        { item: '试点实施', qty: 1, unit_price_fen: 60000 },
      ],
      assumptions: [
        { id: 'as-1', text: '预算区间为 10-15 万元' },
        { id: 'as-2', text: '交付周期为 6 周' },
      ],
      total_fen: 120000,
    },
  },
  'proposal-default': {
    id: 'proposal-default',
    task: 'proposal',
    kind: 'json',
    description: '方案书草稿：三章',
    output: {
      title: '示例方案书（虚构）',
      chapters: [
        { title: '需求理解', body: '客户希望以试点方式验证会员资源对接效率。' },
        { title: '方案设计', body: '以线索工作台与 AI 初判为核心，分两期落地。' },
        { title: '实施计划', body: '六周完成试点，每周一次评审。' },
      ],
    },
  },
  'chapter-rewrite-default': {
    id: 'chapter-rewrite-default',
    task: 'chapter_rewrite',
    kind: 'json',
    description: '章节重写：更强调试点范围与验收口径',
    output: {
      body: '客户希望以六周试点验证会员资源对接效率，并以线索转化率作为验收口径。',
    },
  },
  'invalid-structure': {
    id: 'invalid-structure',
    task: 'any',
    kind: 'raw',
    description: '结构非法：返回自由文本而非 JSON 对象',
    output: '抱歉，这次无法给出结构化结果。',
    invalid: 'structure',
  },
  'invalid-bounds': {
    id: 'invalid-bounds',
    task: 'any',
    kind: 'json',
    description: '内容越界：维度等级超出 A/B/C 枚举',
    output: {
      dims: { scale: 'B', intent: 'Z', budget: 'C' },
      tier: 'B',
      summary: '维度取值越界（虚构示例输出）',
    },
    invalid: 'bounds',
  },
};

export const DEFAULT_SCENARIO: Record<LlmTask, string> = {
  lead_assessment: 'assessment-default',
  enterprise_enrich: 'enrich-default',
  minutes: 'minutes-default',
  quote: 'quote-default',
  proposal: 'proposal-default',
  chapter_rewrite: 'chapter-rewrite-default',
};

export const INVALID_SCENARIO_IDS = ['invalid-structure', 'invalid-bounds'] as const;

export function scenarioFor(task: LlmTask, override?: string | null): LlmScenario {
  const id = override && SCENARIOS[override] ? override : DEFAULT_SCENARIO[task];
  return SCENARIOS[id];
}
