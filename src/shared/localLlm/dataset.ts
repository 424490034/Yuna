/**
 * 数据集生成器：用一份提示词模板跑一批输入（可多模型、多采样），人工保留 / 拒绝 / 编辑每条输出，并导出训练数据。
 */

// 运行 ID 格式
export const DATASET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// 上限
export const MAX_DATASET_INPUTS = 5000;
export const MAX_DATASET_MODELS = 4;
export const MAX_DATASET_SAMPLES = 4;
export const MAX_INPUT_CHARS = 20000;
export const MAX_TEMPLATE_CHARS = 20000;

// 一行输入：列名 → 文本
export type DatasetInput = Record<string, string>;

// 模型配置
export interface DatasetModel {
  modelId: string;
  // 0 到 2
  temperature: number;
  topP: number | null;
  // 回复长度（token）
  maxTokens: number;
}

// 运行配置
export interface DatasetConfig {
  // 用户消息模板，含 {{column}} 字段
  template: string;
  // '' = 无
  systemPrompt: string;
  models: DatasetModel[];
  // 每个输入 × 模型的输出条数（1–4，各自独立 seed）
  samples: number;
  // 模板要求不思考
  thinkingOff: boolean;
}

// 条目状态
export type DatasetItemState = 'pending' | 'running' | 'done' | 'error' | 'stopped';
// 人工判定
export type DatasetVerdict = 'keep' | 'reject' | null;

// 一个生成条目
export interface DatasetItem {
  id: string;
  // 对应 inputs 的下标
  input: number;
  modelId: string;
  // 采样序号（从 0 开始）
  sample: number;
  seed: number;
  state: DatasetItemState;
  // 模型输出
  output: string;
  // 用户编辑后的文本；导出时优先使用
  edited: string | null;
  verdict: DatasetVerdict;
  error: string | null;
  // 'length' = 达到长度上限被截断
  stopReason: string | null;
  tokens: number | null;
  tokensPerSecond: number | null;
}

// 运行状态
export type DatasetRunStatus = 'idle' | 'running' | 'waiting' | 'done';

// 一次运行
export interface DatasetRun {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  config: DatasetConfig;
  inputs: DatasetInput[];
  // 模型优先排序：同一模型的所有输入挨在一起
  items: DatasetItem[];
  status: DatasetRunStatus;
  // 等待原因或停止原因
  note: string | null;
}

// 列表条目（不含 items）
export interface DatasetSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: DatasetRunStatus;
  total: number;
  done: number;
  kept: number;
  rejected: number;
  models: string[];
}

// 新建运行请求
export interface DatasetCreate {
  title: string;
  config: DatasetConfig;
  inputs: DatasetInput[];
}

// 拆分 CSV（支持引号、双引号转义与引号内换行）
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// 规范化列名
const columnName = (raw: string, i: number): string => {
  const n = raw.trim().replace(/[^A-Za-z0-9 _-]/g, '').trim().slice(0, 40);
  return /^[A-Za-z]/.test(n) ? n : `column${i + 1}`;
};

// 从文本解析输入行（JSONL / CSV / 纯文本每行一条）
export function parseInputs(text: string, kind: 'jsonl' | 'csv' | 'lines'): DatasetInput[] {
  const out: DatasetInput[] = [];
  const push = (r: DatasetInput): void => {
    const clean: DatasetInput = {};
    for (const [k, v] of Object.entries(r)) {
      if (typeof v === 'string' && v.trim()) clean[k] = v.slice(0, MAX_INPUT_CHARS);
    }
    if (Object.keys(clean).length > 0) out.push(clean);
  };
  if (kind === 'lines') {
    for (const line of text.split(/\r?\n/)) if (line.trim()) push({ input: line.trim() });
  } else if (kind === 'csv') {
    const [head, ...rows] = parseCsv(text);
    if (!head) return [];
    const names = head.map(columnName);
    for (const r of rows) push(Object.fromEntries(names.map((n, i) => [n, r[i] ?? ''])));
  } else {
    text.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      let v: unknown;
      try {
        v = JSON.parse(line);
      } catch {
        throw new Error(`第 ${i + 1} 行不是 JSON。`);
      }
      if (typeof v === 'string') push({ input: v });
      else if (v && typeof v === 'object' && !Array.isArray(v)) {
        push(
          Object.fromEntries(
            Object.entries(v as Record<string, unknown>).map(([k, x]) => [
              columnName(k, 0),
              typeof x === 'string'
                ? x
                : typeof x === 'number' || typeof x === 'boolean'
                  ? String(x)
                  : '',
            ]),
          ),
        );
      }
    });
  }
  if (out.length > MAX_DATASET_INPUTS) {
    throw new Error(`每次运行最多 ${MAX_DATASET_INPUTS.toLocaleString()} 条输入。`);
  }
  return out;
}

// 全部列名（首次出现顺序）
export function inputColumns(inputs: DatasetInput[]): string[] {
  const out: string[] = [];
  for (const r of inputs) for (const k of Object.keys(r)) if (!out.includes(k)) out.push(k);
  return out;
}

// 模板中的 {{字段}}
const FIELD_RE = /\{\{\s*([A-Za-z][A-Za-z0-9 _-]{0,39}?)\s*\}\}/g;

// 模板用到的字段（去重）
export function templateFields(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(FIELD_RE)) if (!out.includes(m[1].trim())) out.push(m[1].trim());
  return out;
}

// 填模板；缺列变成 ''
export function fillTemplate(template: string, row: DatasetInput): string {
  return template.replace(FIELD_RE, (_a, name: string) => row[name.trim()] ?? '');
}

// 新运行的问题列表
export function datasetProblems(c: DatasetCreate): string[] {
  const p: string[] = [];
  if (!c.title.trim()) p.push('给这次运行起个名字。');
  if (!c.inputs.length) p.push('添加一些输入。');
  if (!c.config.template.trim()) p.push('写提示词模板。');
  if (!c.config.models.length) p.push('至少选一个模型。');
  const cols = inputColumns(c.inputs);
  const missing = templateFields(c.config.template).filter((f) => !cols.includes(f));
  if (missing.length && c.inputs.length) {
    p.push(`输入里没有列 ${missing.map((m) => `"${m}"`).join(', ')}。`);
  }
  if (!templateFields(c.config.template).length && c.inputs.length) {
    p.push('模板里没有 {{field}}，所有输入会得到同一个提示词。请加 {{input}}（或某个列名）。');
  }
  return p;
}

// 为新运行生成条目（模型优先，各自独立 seed）
export function planItems(
  inputs: DatasetInput[],
  config: DatasetConfig,
  newId: () => string,
  random: () => number = Math.random,
): DatasetItem[] {
  const items: DatasetItem[] = [];
  for (const m of config.models) {
    for (let i = 0; i < inputs.length; i += 1) {
      for (let s = 0; s < config.samples; s += 1) {
        items.push({
          id: newId(),
          input: i,
          modelId: m.modelId,
          sample: s,
          seed: Math.floor(random() * 2_000_000_000),
          state: 'pending',
          output: '',
          edited: null,
          verdict: null,
          error: null,
          stopReason: null,
          tokens: null,
          tokensPerSecond: null,
        });
      }
    }
  }
  return items;
}

// 运行摘要
export function summarize(run: DatasetRun): DatasetSummary {
  return {
    id: run.id,
    title: run.title,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    status: run.status,
    total: run.items.length,
    done: run.items.filter((i) => i.state === 'done' || i.state === 'error').length,
    kept: run.items.filter((i) => i.verdict === 'keep').length,
    rejected: run.items.filter((i) => i.verdict === 'reject').length,
    models: [...new Set(run.config.models.map((m) => m.modelId))],
  };
}

// 条目的最终文本：编辑优先，否则模型输出
export const itemText = (i: Pick<DatasetItem, 'output' | 'edited'>): string =>
  (i.edited ?? i.output).trim();

// 条目是否可作训练数据：已完成、未截断、非空
export function usable(i: DatasetItem): boolean {
  return i.state === 'done' && !i.error && i.stopReason !== 'length' && !!itemText(i);
}

// 训练样本行
export interface DatasetTrainRow {
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  tools: unknown[];
  meta: Record<string, unknown>;
}

// 偏好对行
export interface DatasetPairRow {
  prompt: { role: 'system' | 'user'; content: string }[];
  chosen: string;
  rejected: string;
  meta: { id: string; source: 'dataset' | 'edit'; rejectedId?: string };
}

// 运行的训练行：train = 保留（或未决）条目；pairs = 保留 vs 拒绝、编辑 vs 原输出
export function datasetRows(
  run: DatasetRun,
  opts: { undecided: boolean },
): { train: DatasetTrainRow[]; pairs: DatasetPairRow[]; dropped: Record<string, number> } {
  const train: DatasetTrainRow[] = [];
  const pairs: DatasetPairRow[] = [];
  const dropped: Record<string, number> = {};
  const drop = (k: string): void => {
    dropped[k] = (dropped[k] ?? 0) + 1;
  };
  const promptOf = (input: number): DatasetPairRow['prompt'] => [
    ...(run.config.systemPrompt.trim()
      ? [{ role: 'system' as const, content: run.config.systemPrompt }]
      : []),
    { role: 'user' as const, content: fillTemplate(run.config.template, run.inputs[input] ?? {}) },
  ];
  const byInput = new Map<number, DatasetItem[]>();
  for (const i of run.items) {
    byInput.set(i.input, [...(byInput.get(i.input) ?? []), i]);
  }
  for (const [input, items] of [...byInput.entries()].sort((a, b) => a[0] - b[0])) {
    const prompt = promptOf(input);
    const chosen: DatasetItem[] = [];
    for (const it of items) {
      const wanted = it.verdict === 'keep' || (opts.undecided && it.verdict === null);
      if (!wanted) continue;
      if (!usable(it)) {
        drop(
          it.stopReason === 'length'
            ? 'cutOff'
            : it.state !== 'done'
              ? 'notFinished'
              : it.error
                ? 'error'
                : 'empty',
        );
        continue;
      }
      chosen.push(it);
      train.push({
        messages: [...prompt, { role: 'assistant', content: itemText(it) }],
        tools: [],
        meta: {
          id: it.id,
          run: run.id,
          model: it.modelId,
          sample: it.sample,
          edited: it.edited !== null,
          verdict: it.verdict ?? 'undecided',
        },
      });
      if (
        it.edited !== null &&
        it.edited.trim() &&
        it.output.trim() &&
        it.edited.trim() !== it.output.trim()
      ) {
        pairs.push({
          prompt,
          chosen: it.edited.trim(),
          rejected: it.output.trim(),
          meta: { id: it.id, source: 'edit' },
        });
      }
    }
    for (const bad of items.filter(
      (x) => x.verdict === 'reject' && x.state === 'done' && itemText(x),
    )) {
      for (const good of chosen.filter((x) => x.verdict === 'keep')) {
        pairs.push({
          prompt,
          chosen: itemText(good),
          rejected: itemText(bad),
          meta: { id: good.id, source: 'dataset', rejectedId: bad.id },
        });
      }
    }
  }
  return { train, pairs, dropped };
}

// 从磁盘读到的运行做规范化；不像就返回 null
export function cleanRun(raw: unknown): DatasetRun | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (typeof r.id !== 'string' || !DATASET_ID_RE.test(r.id) || typeof r.title !== 'string') {
    return null;
  }
  const c = (r.config ?? {}) as Record<string, unknown>;
  if (
    typeof c.template !== 'string' ||
    !Array.isArray(c.models) ||
    !Array.isArray(r.inputs) ||
    !Array.isArray(r.items)
  ) {
    return null;
  }
  const config: DatasetConfig = {
    template: c.template,
    systemPrompt: typeof c.systemPrompt === 'string' ? c.systemPrompt : '',
    models: (c.models as Record<string, unknown>[])
      .filter((m) => m && typeof m.modelId === 'string')
      .map((m) => ({
        modelId: m.modelId as string,
        temperature:
          typeof m.temperature === 'number' ? Math.min(2, Math.max(0, m.temperature)) : 0.8,
        topP: typeof m.topP === 'number' ? Math.min(1, Math.max(0, m.topP)) : null,
        maxTokens:
          typeof m.maxTokens === 'number'
            ? Math.min(32768, Math.max(16, Math.round(m.maxTokens)))
            : 1024,
      })),
    samples:
      typeof c.samples === 'number'
        ? Math.min(MAX_DATASET_SAMPLES, Math.max(1, Math.round(c.samples)))
        : 1,
    thinkingOff: c.thinkingOff !== false,
  };
  const inputs = (r.inputs as unknown[]).map(
    (x) =>
      Object.fromEntries(
        Object.entries((x ?? {}) as Record<string, unknown>).filter(
          ([, v]) => typeof v === 'string',
        ),
      ) as DatasetInput,
  );
  const states: DatasetItemState[] = ['pending', 'running', 'done', 'error', 'stopped'];
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const items: DatasetItem[] = [];
  for (const x of r.items as Record<string, unknown>[]) {
    if (
      !x ||
      typeof x.id !== 'string' ||
      typeof x.modelId !== 'string' ||
      typeof x.input !== 'number' ||
      x.input < 0 ||
      x.input >= inputs.length
    ) {
      continue;
    }
    const state = states.includes(x.state as DatasetItemState)
      ? (x.state as DatasetItemState)
      : 'pending';
    items.push({
      id: x.id,
      input: x.input,
      modelId: x.modelId,
      sample: num(x.sample) ?? 0,
      seed: num(x.seed) ?? 0,
      state: state === 'running' ? 'pending' : state,
      output: typeof x.output === 'string' ? x.output : '',
      edited: typeof x.edited === 'string' ? x.edited : null,
      verdict: x.verdict === 'keep' || x.verdict === 'reject' ? x.verdict : null,
      error: typeof x.error === 'string' ? x.error : null,
      stopReason: typeof x.stopReason === 'string' ? x.stopReason : null,
      tokens: num(x.tokens),
      tokensPerSecond: num(x.tokensPerSecond),
    });
  }
  const at = num(r.createdAt) ?? 0;
  return {
    id: r.id,
    title: r.title,
    createdAt: at,
    updatedAt: num(r.updatedAt) ?? at,
    config,
    inputs,
    items,
    status: r.status === 'done' ? 'done' : 'idle',
    note: null,
  };
}
