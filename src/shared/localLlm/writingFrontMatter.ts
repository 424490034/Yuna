/**
 * 写作设定集（bible）条目的受限 YAML front matter + Markdown 正文解析与格式化。
 *
 * 文件可能被手工编辑：解析永不抛错，无法理解的内容记录在 problems 中。
 */
import type { WritingBibleEntry, WritingBibleKind } from './writing';

// 设定类型
const KINDS: WritingBibleKind[] = ['character', 'place', 'lore', 'other'];
// 已知 front matter 键
const KNOWN_KEYS = ['name', 'kind', 'aliases', 'triggers', 'priority', 'always'];

// front matter 块
interface Block {
  key: string;
  lines: string[];
  value: string;
  items: string[];
}

// 标量值
type Scalar = string | number | boolean;

// 拆分 front matter 与正文
function splitFile(text: string): { front: string[] | null; body: string; unclosed: boolean } {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!/^---[ \t]*\n/.test(t)) return { front: null, body: t, unclosed: false };
  const rest = t.slice(t.indexOf('\n') + 1);
  const lines = rest.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (/^---[ \t]*$/.test(lines[i])) {
      return { front: lines.slice(0, i), body: lines.slice(i + 1).join('\n'), unclosed: false };
    }
  }
  return { front: null, body: t, unclosed: true };
}

// 去掉不在引号内的行尾注释
function stripComment(s: string): string {
  let quote = '';
  let tokenStart = true;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === '\\' && quote === '"') i += 1;
      else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && tokenStart) {
      quote = c;
      tokenStart = false;
    } else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
    else if (c === '[' || c === ',') tokenStart = true;
    else if (!/\s/.test(c)) tokenStart = false;
  }
  return s.trimEnd();
}

// 把 front matter 行解析为块
function toBlocks(front: string[]): Block[] {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  for (const line of front) {
    const m = /^([A-Za-z_][\w-]*)[ \t]*:(.*)$/.exec(line);
    if (m && !/^\s/.test(line)) {
      cur = { key: m[1].toLowerCase(), lines: [line], value: stripComment(m[2].trim()), items: [] };
      blocks.push(cur);
    } else if (cur && (/^\s/.test(line) || /^-(\s|$)/.test(line) || line.trim() === '')) {
      cur.lines.push(line);
      const item = /^\s*-\s+(.*)$/.exec(line);
      if (item) cur.items.push(stripComment(item[1].trim()));
    } else if (line.trim() !== '') {
      cur = { key: '', lines: [line], value: '', items: [] };
      blocks.push(cur);
    }
  }
  for (const b of blocks) {
    while (b.lines.length > 1 && b.lines[b.lines.length - 1].trim() === '') b.lines.pop();
  }
  return blocks;
}

// 解析标量
function parseScalar(raw: string): Scalar {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^(true|yes)$/i.test(s)) return true;
  if (/^(false|no)$/i.test(s)) return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

// 拆分逗号列表（引号内逗号保留）
function splitList(inner: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < inner.length; i += 1) {
    const c = inner[i];
    if (quote) {
      cur += c;
      if (c === '\\' && quote === '"' && i + 1 < inner.length) {
        i += 1;
        cur += inner[i];
      } else if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && cur.trim() === '') {
      quote = c;
      cur += c;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== '');
}

// 读取列表值
function listOf(b: Block, problems: string[]): string[] {
  const v = b.value;
  if (v.startsWith('[')) {
    if (!v.endsWith(']')) {
      problems.push(`"${b.key}" 缺少闭合的 ]。`);
      return splitList(v.slice(1)).map((x) => String(parseScalar(x)));
    }
    return splitList(v.slice(1, -1)).map((x) => String(parseScalar(x)));
  }
  if (v === '') {
    return b.items.map((x) => String(parseScalar(x))).filter((x) => x !== '');
  }
  return [String(parseScalar(v))];
}

// 读取一个设定条目；无法理解的内容记入 problems
export function parseBibleEntry(id: string, fileText: string): WritingBibleEntry {
  const problems: string[] = [];
  const { front, body, unclosed } = splitFile(fileText);
  if (unclosed) problems.push('front matter 没有用 --- 行闭合；整个文件按正文显示。');
  const entry: WritingBibleEntry = {
    id,
    name: id,
    kind: 'other',
    aliases: [],
    triggers: [],
    priority: 50,
    always: false,
    body,
    problems,
  };
  if (!front) return entry;
  const seen = new Set<string>();
  for (const b of toBlocks(front)) {
    if (!KNOWN_KEYS.includes(b.key)) continue;
    if (seen.has(b.key)) {
      problems.push(`"${b.key}" 出现多次；使用第一个。`);
      continue;
    }
    seen.add(b.key);
    switch (b.key) {
      case 'name': {
        const v = String(parseScalar(b.value));
        if (v) entry.name = v;
        else problems.push('"name" 为空；使用文件名。');
        break;
      }
      case 'kind': {
        const v = String(parseScalar(b.value)).toLowerCase();
        if ((KINDS as string[]).includes(v)) entry.kind = v as WritingBibleKind;
        else problems.push(`"kind" 必须是 character、place、lore 或 other（找到 "${v}"）。`);
        break;
      }
      case 'aliases':
        entry.aliases = listOf(b, problems);
        break;
      case 'triggers':
        entry.triggers = listOf(b, problems);
        break;
      case 'priority': {
        const v = parseScalar(b.value);
        if (typeof v === 'number' && Number.isFinite(v)) {
          entry.priority = Math.min(100, Math.max(0, Math.round(v)));
          if (v < 0 || v > 100) problems.push('"priority" 必须在 0 到 100 之间；已截断。');
        } else problems.push('"priority" 必须是 0 到 100 的数字。');
        break;
      }
      case 'always': {
        const v = parseScalar(b.value);
        if (typeof v === 'boolean') entry.always = v;
        else problems.push('"always" 必须是 true 或 false。');
        break;
      }
    }
  }
  return entry;
}

// 不加引号也能原样读回的字符串
function isPlain(s: string): boolean {
  if (s === '' || s !== s.trim() || /[\r\n,"']/.test(s)) return false;
  if (/^[-"'#[\]{}&*!|>%@`]/.test(s) || /:(\s|$)/.test(s) || /\s#/.test(s)) return false;
  return typeof parseScalar(s) === 'string';
}

// 标量写成文本
function scalarText(s: string): string {
  return isPlain(s) ? s : JSON.stringify(s);
}

// 列表写成文本
function listText(items: string[]): string {
  return `[${items.map((x) => (isPlain(x) && !x.includes(']') ? x : JSON.stringify(x))).join(', ')}]`;
}

// 把设定条目格式化为文件文本（保留未知的 front matter 行）
export function formatBibleEntry(
  entry: Omit<WritingBibleEntry, 'id' | 'problems'>,
  originalFileText?: string,
): string {
  const lines = [
    `name: ${scalarText(entry.name)}`,
    `kind: ${entry.kind}`,
    `aliases: ${listText(entry.aliases)}`,
    `triggers: ${listText(entry.triggers)}`,
    `priority: ${Math.min(100, Math.max(0, Math.round(entry.priority)))}`,
    `always: ${entry.always ? 'true' : 'false'}`,
  ];
  if (originalFileText !== undefined) {
    const { front } = splitFile(originalFileText);
    if (front) {
      for (const b of toBlocks(front)) {
        if (KNOWN_KEYS.includes(b.key)) continue;
        lines.push(...b.lines);
      }
    }
  }
  return `---\n${lines.join('\n')}\n---\n${entry.body}`;
}
