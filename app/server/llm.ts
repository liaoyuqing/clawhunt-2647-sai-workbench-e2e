// FakeLLM 调用与输出校验：真实实现应替换为 LLM 网关；这里的场景表来自 e2e/fixtures/fakellm.ts。
import { scenarioFor, type LlmTask } from '../../e2e/fixtures/fakellm';

export class LlmError extends Error {
  constructor(
    public code: 'E_LLM_SCHEMA' | 'E_LLM_OUT_OF_BOUNDS',
    message: string,
    public scenario: string,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export interface LlmResult {
  value: unknown;
  scenario: string;
}

export function runScenario(task: LlmTask, override?: string | null): LlmResult {
  const scenario = scenarioFor(task, override ?? null);
  return { value: scenario.output, scenario: scenario.id };
}

const TIERS = ['A', 'B', 'C'];

function asObject(value: unknown, scenario: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new LlmError('E_LLM_SCHEMA', `LLM 输出不是 JSON 对象（场景 ${scenario}）`, scenario);
  }
  return value as Record<string, unknown>;
}

export interface AssessmentValue {
  dims: { scale: string; intent: string; budget: string };
  tier: string;
  summary: string;
  scenario: string;
}

export function validateAssessment(value: unknown, scenario: string): AssessmentValue {
  const obj = asObject(value, scenario);
  const rawDims = obj.dims;
  if (!rawDims || typeof rawDims !== 'object' || Array.isArray(rawDims)) {
    throw new LlmError('E_LLM_SCHEMA', `LLM 输出缺少 dims 对象（场景 ${scenario}）`, scenario);
  }
  const dims = rawDims as Record<string, unknown>;
  for (const key of ['scale', 'intent', 'budget']) {
    if (typeof dims[key] !== 'string') {
      throw new LlmError('E_LLM_SCHEMA', `维度 ${key} 不是字符串（场景 ${scenario}）`, scenario);
    }
  }
  if (typeof obj.tier !== 'string') {
    throw new LlmError('E_LLM_SCHEMA', `缺少总分档 tier（场景 ${scenario}）`, scenario);
  }
  for (const key of ['scale', 'intent', 'budget']) {
    if (!TIERS.includes(dims[key] as string)) {
      throw new LlmError('E_LLM_OUT_OF_BOUNDS', `维度 ${key} 取值 ${String(dims[key])} 超出 A/B/C（场景 ${scenario}）`, scenario);
    }
  }
  if (!TIERS.includes(obj.tier)) {
    throw new LlmError('E_LLM_OUT_OF_BOUNDS', `总分档 ${String(obj.tier)} 超出 A/B/C（场景 ${scenario}）`, scenario);
  }
  return {
    dims: { scale: dims.scale as string, intent: dims.intent as string, budget: dims.budget as string },
    tier: obj.tier,
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    scenario,
  };
}

export interface EnrichFieldValue { key: string; label: string; value: string }

export function validateEnrich(value: unknown, scenario: string): EnrichFieldValue[] {
  const obj = asObject(value, scenario);
  if (!Array.isArray(obj.fields)) {
    throw new LlmError('E_LLM_SCHEMA', `补全建议缺少 fields 数组（场景 ${scenario}）`, scenario);
  }
  return obj.fields.map((raw, index) => {
    const field = asObject(raw, scenario);
    if (typeof field.key !== 'string' || typeof field.value !== 'string') {
      throw new LlmError('E_LLM_SCHEMA', `第 ${index + 1} 条补全建议字段不完整（场景 ${scenario}）`, scenario);
    }
    return { key: field.key, label: typeof field.label === 'string' ? field.label : field.key, value: field.value };
  });
}

export interface MinutesValue { summary: string; next_action: string; budget_hint: string; decision_maker: string }

export function validateMinutes(value: unknown, scenario: string): MinutesValue {
  const obj = asObject(value, scenario);
  for (const key of ['summary', 'next_action', 'budget_hint', 'decision_maker']) {
    if (typeof obj[key] !== 'string') {
      throw new LlmError('E_LLM_SCHEMA', `纪要字段 ${key} 缺失（场景 ${scenario}）`, scenario);
    }
  }
  return {
    summary: obj.summary as string,
    next_action: obj.next_action as string,
    budget_hint: obj.budget_hint as string,
    decision_maker: obj.decision_maker as string,
  };
}

export interface QuoteValue {
  lines: { item: string; qty: number; unit_price_fen: number }[];
  assumptions: { id: string; text: string }[];
  total_fen: number;
}

export function validateQuote(value: unknown, scenario: string): QuoteValue {
  const obj = asObject(value, scenario);
  if (!Array.isArray(obj.lines) || !Array.isArray(obj.assumptions)) {
    throw new LlmError('E_LLM_SCHEMA', `报价草稿缺少明细或假设（场景 ${scenario}）`, scenario);
  }
  const lines = obj.lines.map((raw) => {
    const line = asObject(raw, scenario);
    if (typeof line.item !== 'string' || typeof line.qty !== 'number' || typeof line.unit_price_fen !== 'number') {
      throw new LlmError('E_LLM_SCHEMA', `报价明细字段不完整（场景 ${scenario}）`, scenario);
    }
    if (line.qty <= 0 || line.unit_price_fen < 0) {
      throw new LlmError('E_LLM_OUT_OF_BOUNDS', `报价明细数量或单价越界（场景 ${scenario}）`, scenario);
    }
    return { item: line.item, qty: line.qty, unit_price_fen: line.unit_price_fen };
  });
  const assumptions = obj.assumptions.map((raw, index) => {
    const assumption = asObject(raw, scenario);
    if (typeof assumption.id !== 'string' || typeof assumption.text !== 'string') {
      throw new LlmError('E_LLM_SCHEMA', `第 ${index + 1} 条假设字段不完整（场景 ${scenario}）`, scenario);
    }
    return { id: assumption.id, text: assumption.text };
  });
  if (typeof obj.total_fen !== 'number' || obj.total_fen < 0) {
    throw new LlmError('E_LLM_SCHEMA', `报价总额缺失（场景 ${scenario}）`, scenario);
  }
  return { lines, assumptions, total_fen: obj.total_fen };
}

export interface ProposalValue { title: string; chapters: { title: string; body: string }[] }

export function validateProposal(value: unknown, scenario: string): ProposalValue {
  const obj = asObject(value, scenario);
  if (typeof obj.title !== 'string' || !Array.isArray(obj.chapters) || obj.chapters.length === 0) {
    throw new LlmError('E_LLM_SCHEMA', `方案书草稿结构非法（场景 ${scenario}）`, scenario);
  }
  const chapters = obj.chapters.map((raw) => {
    const chapter = asObject(raw, scenario);
    if (typeof chapter.title !== 'string' || typeof chapter.body !== 'string') {
      throw new LlmError('E_LLM_SCHEMA', `方案书章节字段不完整（场景 ${scenario}）`, scenario);
    }
    return { title: chapter.title, body: chapter.body };
  });
  return { title: obj.title, chapters };
}

export function validateRewrite(value: unknown, scenario: string): string {
  const obj = asObject(value, scenario);
  if (typeof obj.body !== 'string' || !obj.body.trim()) {
    throw new LlmError('E_LLM_SCHEMA', `重写结果正文为空（场景 ${scenario}）`, scenario);
  }
  return obj.body;
}
