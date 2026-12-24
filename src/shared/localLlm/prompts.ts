/**
 * 提示词库：带 {{字段}} 的已保存提示词，可在输入框用 “/” 命令选择并填字段。
 */

// 已保存的提示词
export interface SavedPrompt {
  id: string;
  title: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  // 使用次数（常用排前）
  uses: number;
}

// 提示词字段
export interface PromptField {
  name: string;
  default: string;
  // 应用自动填的字段：{{date}} / {{time}} / {{clipboard}}
  builtin: boolean;
}

// 上限
export const MAX_PROMPTS = 500;
export const MAX_PROMPT_TEXT = 20000;
export const MAX_PROMPT_TITLE = 80;

// 内置字段
export const BUILTIN_FIELDS = ['date', 'time', 'clipboard'] as const;
// 字段正则
const FIELD_RE = /\{\{\s*([A-Za-z][A-Za-z0-9 _-]{0,39}?)\s*(?:\|([^}]{0,200}))?\}\}/g;

// 文本中的字段（去重，按首次出现顺序）
export function promptFields(text: string): PromptField[] {
  const out: PromptField[] = [];
  for (const m of text.matchAll(FIELD_RE)) {
    const name = m[1].trim();
    if (out.some((f) => f.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({
      name,
      default: (m[2] ?? '').trim(),
      builtin: (BUILTIN_FIELDS as readonly string[]).includes(name.toLowerCase()),
    });
  }
  return out;
}

// 填字段：先看 values（不区分大小写），否则用默认值
export function fillPrompt(text: string, values: Record<string, string>): string {
  const lower = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
  return text.replace(
    FIELD_RE,
    (_all, name: string, def?: string) => lower.get(name.trim().toLowerCase()) ?? (def ?? '').trim(),
  );
}

// 内置字段的值
export function builtinValues(now: Date, clipboard: string): Record<string, string> {
  return {
    date: now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }),
    time: now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
    clipboard,
  };
}

// 输入框里的 “/” 命令查询
export function slashQuery(text: string): string | null {
  const m = /^\/([^\s/]{0,40})$/.exec(text);
  return m ? m[1] : null;
}

// 规范化标题用于匹配
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

// 按 “/” 查询匹配提示词：标题开头优先，其次包含，组内常用排前
export function matchPrompts(list: SavedPrompt[], query: string, max = 8): SavedPrompt[] {
  const q = norm(query);
  const score = (p: SavedPrompt): number => {
    const t = norm(p.title);
    if (!q) return 1;
    if (t.startsWith(q)) return 2;
    if (t.includes(q) || norm(p.text).includes(q)) return 1;
    return 0;
  };
  return list
    .map((p) => ({ p, s: score(p) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.p.uses - a.p.uses || a.p.title.localeCompare(b.p.title))
    .slice(0, max)
    .map((x) => x.p);
}

// 规范化一条提示词；无效返回 null
export function cleanPrompt(raw: unknown, now: number): SavedPrompt | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title =
    typeof r.title === 'string'
      ? r.title.trim().replace(/\s+/g, ' ').slice(0, MAX_PROMPT_TITLE)
      : '';
  const text = typeof r.text === 'string' ? r.text.slice(0, MAX_PROMPT_TEXT) : '';
  if (!title || !text.trim()) return null;
  const id = typeof r.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.id) ? r.id : '';
  const num = (v: unknown, d: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d;
  return {
    id,
    title,
    text,
    createdAt: num(r.createdAt, now),
    updatedAt: num(r.updatedAt, now),
    uses: Math.floor(num(r.uses, 0)),
  };
}

// 解析导入文件（{ prompts: [...] } 或数组）
export function parsePromptFile(body: unknown, now: number): SavedPrompt[] {
  const list = Array.isArray(body)
    ? body
    : Array.isArray((body as { prompts?: unknown })?.prompts)
      ? (body as { prompts: unknown[] }).prompts
      : null;
  if (!list) throw new Error('This file holds no prompts.');
  return list.map((p) => cleanPrompt(p, now)).filter((p): p is SavedPrompt => !!p);
}
