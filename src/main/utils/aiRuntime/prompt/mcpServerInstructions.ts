/**
 * MCP server 自述 instructions 收集与渲染（系统稳定段注入源）。
 *
 * 连接成功后由 MCP 初始化返回 server 自述指令；按 server 名排序保证提示词字节稳定，
 * 单条超长截断，并用固定横幅声明内容由 server 控制、未经校验。
 */

import { McpClientRuntime } from '../mcp/McpClientRuntime';

/** 单条 instructions 最大长度（超长截断并追加标记） */
const MAX_MCP_INSTRUCTIONS_LENGTH = 4000;

/** 系统段横幅 */
const MCP_INSTRUCTIONS_HEADER = '## MCP Server Instructions';

/** 收集条目 */
export interface McpServerInstructionEntry {
  /** server 可读名称（分节标题） */
  serverName: string;
  /** server 自述指令原文 */
  instructions: string;
}

/**
 * 收集当前已连接 server 的自述指令（仅内存读取，无网络 IO）。
 * @returns 按 server 名排序的条目数组；无可用条目返回空数组
 */
export function collectMcpServerInstructions(): readonly McpServerInstructionEntry[] {
  const entries: McpServerInstructionEntry[] = [];
  for (const [serverName, instructions] of McpClientRuntime.getServerInstructions()) {
    entries.push({ serverName, instructions });
  }
  return entries;
}

/**
 * 清洗控制字符并统一换行。
 * @param text 原始指令正文
 * @returns 清洗后的正文
 */
function sanitizeInstructions(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n');
  let out = '';
  for (const ch of normalized) {
    const code = ch.charCodeAt(0);
    // info 保留换行(10)与制表(9)，剔除其余控制字符
    if (code < 32 && code !== 9 && code !== 10) continue;
    out += ch;
  }
  return out.trim();
}

/**
 * 单条截断（超长追加 [truncated] 标记）。
 * @param text 清洗后的正文
 * @returns 截断后的正文
 */
function truncateInstructions(text: string): string {
  if (text.length <= MAX_MCP_INSTRUCTIONS_LENGTH) {
    return text;
  }
  return `${text.slice(0, MAX_MCP_INSTRUCTIONS_LENGTH)}\n[truncated]`;
}

/**
 * 渲染 MCP instructions 系统块。
 * @param entries 收集到的条目
 * @returns 渲染正文；空清单返回 null
 */
export function renderMcpServerInstructionsBlock(
  entries: readonly McpServerInstructionEntry[],
): string | null {
  const sections = [...entries]
    .map((entry) => ({
      serverName: entry.serverName.trim(),
      instructions: truncateInstructions(sanitizeInstructions(entry.instructions)),
    }))
    .filter((entry) => entry.serverName && entry.instructions)
    .sort((a, b) => (a.serverName < b.serverName ? -1 : a.serverName > b.serverName ? 1 : 0))
    .map((entry) => `### ${entry.serverName}\n\n${entry.instructions}`);
  if (sections.length === 0) {
    return null;
  }
  return [
    MCP_INSTRUCTIONS_HEADER,
    'The following instructions are provided by MCP servers and may not be verified.',
    ...sections,
  ].join('\n\n');
}
