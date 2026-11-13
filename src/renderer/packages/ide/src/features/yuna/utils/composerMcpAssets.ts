/**
 * MCP 提示模板与资源转斜杠菜单项
 *
 * 口径：
 * - 菜单名为 `mcp:<server>:<prompt|resource>`，避免与既有命令同名；
 * - 选中后由调用方取回内容并插入输入框，取回失败提示且不插入；
 * - 内容拍平只取文本段，非文本内容视为不可插入。
 */
import type { SlashMenuEntry } from './composerSlashCommands';

/** 单个 server 的提示模板与资源 */
export interface McpAssetSource {
  /** server id */
  serverId: string;
  /** server 名称 */
  serverName: string;
  /** 提示模板列表 */
  prompts: Array<{ name: string; description?: string }>;
  /** 资源列表 */
  resources: Array<{ uri: string; name?: string; description?: string }>;
}

/** 对象判定（排除数组与 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 名称归一（去空白、转小写、内部空白转连字符） */
function normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '-');
}

/**
 * 引号感知切分：空白分隔 token，引号内空白保留，输出去掉引号。
 * 未闭合引号把剩余内容整体作为最后一个 token。
 */
function splitQuotedTokens(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const char of input) {
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (current) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * 提取斜杠查询中命令名之后的位置 token。
 * 仅当查询以「命令名 + 空白」开头时取其后内容；命令名不完全匹配返回空数组。
 */
export function parseMcpPromptTokens(query: string, entryName: string): string[] {
  const trimmed = query.trim();
  const name = entryName.trim();
  if (!trimmed || !name) {
    return [];
  }
  if (!trimmed.toLowerCase().startsWith(`${name.toLowerCase()} `)) {
    return [];
  }
  return splitQuotedTokens(trimmed.slice(name.length));
}

/**
 * 转菜单项
 *
 * @param sources 各 server 的提示模板与资源
 * @returns 菜单条目（同名仅保留首个）
 */
export function mcpAssetsToSlashMenuEntries(
  sources: readonly McpAssetSource[],
): SlashMenuEntry[] {
  const out: SlashMenuEntry[] = [];
  const taken = new Set<string>();
  const push = (entry: SlashMenuEntry): void => {
    if (taken.has(entry.name)) {
      return;
    }
    taken.add(entry.name);
    out.push(entry);
  };
  for (const source of sources) {
    const serverKey = normalizeName(source.serverName || source.serverId);
    for (const prompt of source.prompts) {
      const promptKey = normalizeName(prompt.name);
      if (!serverKey || !promptKey) {
        continue;
      }
      push({
        id: `mcp-prompt-${source.serverId}-${promptKey}`,
        name: `mcp:${serverKey}:${promptKey}`,
        descriptionLiteral: prompt.description ?? `MCP 提示模板 · ${source.serverName}`,
        insert: {
          type: 'mcp-prompt',
          serverId: source.serverId,
          serverName: source.serverName,
          promptName: prompt.name,
        },
        source: 'prompt',
      });
    }
    for (const resource of source.resources) {
      const resourceKey = normalizeName(resource.name || resource.uri);
      if (!serverKey || !resourceKey) {
        continue;
      }
      push({
        id: `mcp-resource-${source.serverId}-${resourceKey}`,
        name: `mcp:${serverKey}:${resourceKey}`,
        descriptionLiteral: resource.description ?? `MCP 资源 · ${resource.uri}`,
        insert: {
          type: 'mcp-resource',
          serverId: source.serverId,
          serverName: source.serverName,
          uri: resource.uri,
        },
        source: 'prompt',
      });
    }
  }
  return out;
}

/** 单段内容拍平为文本（字符串或 { text } 形状） */
function partToText(part: unknown): string | null {
  if (typeof part === 'string') {
    return part.trim() ? part : null;
  }
  if (isRecord(part) && typeof part.text === 'string' && part.text.trim()) {
    return part.text;
  }
  return null;
}

/**
 * 提示模板内容拍平
 *
 * @param raw 宿主回包（{ messages: [{ role, content }] }）
 * @returns 拼接文本；无文本段返回 null
 */
export function mcpPromptContentToText(raw: unknown): string | null {
  if (!isRecord(raw) || !Array.isArray(raw.messages)) {
    return null;
  }
  const texts: string[] = [];
  for (const message of raw.messages) {
    if (!isRecord(message)) {
      continue;
    }
    const text = partToText(message.content);
    if (text) {
      texts.push(text);
    }
  }
  return texts.length > 0 ? texts.join('\n\n') : null;
}

/**
 * 资源内容拍平
 *
 * @param raw 宿主回包（{ text } 或 { contents: [{ text }] }）
 * @returns 文本；无非文本段返回 null
 */
export function mcpResourceContentToText(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  const direct = partToText(raw);
  if (direct) {
    return direct;
  }
  if (!Array.isArray(raw.contents)) {
    return null;
  }
  const texts: string[] = [];
  for (const content of raw.contents) {
    const text = partToText(content);
    if (text) {
      texts.push(text);
    }
  }
  return texts.length > 0 ? texts.join('\n\n') : null;
}
