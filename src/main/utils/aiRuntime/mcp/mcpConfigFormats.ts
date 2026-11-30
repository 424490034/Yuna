// info MCP 配置文本格式解析：JSONC 与 Codex config.toml 的最小可用子集
// info 只覆盖 MCP 声明需要的结构，不做通用 TOML 实现；无法解析时返回空

// info 判断 record
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 去除 JSON 注释与尾随逗号（字符串内的内容保持原样）
export function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  let inLine = false;
  let inBlock = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inLine) {
      if (ch === '\n') {
        inLine = false;
        out += ch;
      }
      continue;
    }
    if (inBlock) {
      if (ch === '*' && next === '/') {
        inBlock = false;
        i++;
      }
      continue;
    }
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      inLine = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlock = true;
      i++;
      continue;
    }
    out += ch;
  }
  // info 去掉对象/数组末尾逗号
  return out.replace(/,\s*([}\]])/g, '$1');
}

// info 去除 TOML 行内注释（引号外）
function stripTomlComment(line: string): string {
  let inString = false;
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      continue;
    }
    if (ch === '#') return line.slice(0, i);
  }
  return line;
}

// info 按顶层分隔符切分（忽略引号与嵌套括号）
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inString = false;
  let quote = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = true;
      quote = ch;
      continue;
    }
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth--;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// info 解析 TOML 标量/数组/内联表
function parseTomlValue(raw: string): unknown {
  const text = raw.trim();
  if (text.length === 0) return '';
  if (text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  if (text.startsWith('[') && text.endsWith(']')) {
    return splitTopLevel(text.slice(1, -1), ',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .map(parseTomlValue);
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    const table: Record<string, unknown> = {};
    for (const pair of splitTopLevel(text.slice(1, -1), ',')) {
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const key = unquoteKey(pair.slice(0, eq).trim());
      if (key.length > 0) table[key] = parseTomlValue(pair.slice(eq + 1));
    }
    return table;
  }
  if (text === 'true') return true;
  if (text === 'false') return false;
  const num = Number(text);
  return Number.isNaN(num) ? text : num;
}

// info 去键名引号
function unquoteKey(key: string): string {
  const text = key.trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
}

// info 写入嵌套路径
function setPath(root: Record<string, unknown>, path: string[], value: unknown): void {
  let current = root;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const next = current[key];
    if (!isRecord(next)) {
      const fresh: Record<string, unknown> = {};
      current[key] = fresh;
      current = fresh;
    } else {
      current = next;
    }
  }
  current[path[path.length - 1]] = value;
}

// info 解析 Codex config.toml 的 mcp_servers 表（其余表忽略）
export function parseCodexToml(text: string): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  let table: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (line.length === 0) continue;
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header) {
      table = splitTopLevel(header[1], '.').map((part) => unquoteKey(part.trim())).filter((part) => part.length > 0);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const keyPath = splitTopLevel(line.slice(0, eq), '.').map((part) => unquoteKey(part.trim()));
    const value = parseTomlValue(line.slice(eq + 1));
    setPath(root, [...table, ...keyPath], value);
  }
  return isRecord(root.mcp_servers) ? root.mcp_servers : {};
}
