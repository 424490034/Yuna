/**
 * teamToolPoolCore — 团队专家工具池纯核心（洋葱圈 Core 层）
 * 白名单过滤 + discuss 任务强制只读
 * + 团队通信工具强制补回。纯函数无 IO。
 */

/** 只读工具名单（专家任务强制只读子集） */
export const READ_ONLY_TOOL_NAMES = new Set([
  'read_file',
  'glob',
  'grep',
  'list_mcp_resources',
  'read_mcp_resource',
  'web__search',
  'web__fetch',
  'memory_read',
  'lsp_diagnostics',
  'request_from_peer',
  'escalate_to_lead',
  'ask_plan_question',
  'request_user_input',
]);

/** 团队通信工具（白名单过滤后强制补回，防止专家失联） */
const TEAM_COMM_TOOLS = new Set(['request_from_peer', 'escalate_to_lead']);

/**
 * 专家工具池过滤（白名单过滤 + discuss 强制只读）
 * @param toolNames 基础工具集全部工具名
 * @param allowedTools 专家白名单（缺省/空 = 全量）
 * @param taskKind 任务类型（discuss 强制只读子集）
 */
export function buildSpecialistToolNames(
  toolNames: string[],
  allowedTools: string[] | undefined,
  taskKind: 'discuss' | 'deliver' = 'deliver',
): string[] {
  const allow = allowedTools?.length ? new Set(allowedTools) : null;
  let filtered = allow ? toolNames.filter((n) => allow.has(n)) : [...toolNames];
  if (taskKind === 'discuss') {
    filtered = filtered.filter((n) => READ_ONLY_TOOL_NAMES.has(n));
  }
  // info 通信工具强制补回（防白名单误伤导致专家无法上报/求援）
  for (const comm of TEAM_COMM_TOOLS) {
    if (toolNames.includes(comm) && !filtered.includes(comm)) {
      filtered.push(comm);
    }
  }
  return filtered;
}
