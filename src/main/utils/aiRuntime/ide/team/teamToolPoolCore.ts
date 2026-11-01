/**
 * teamToolPoolCore — 团队专家工具池纯核心（洋葱圈 Core 层）
 * 白名单过滤 + discuss 任务强制只读
 * + 团队通信工具强制补回。纯函数无 IO。
 */

/**
 * 只读工具名单（专家任务强制只读子集；讨论型专家可读取图片证据）。
 * 已外移设备档的工具（memory_read/lsp/lsp_diagnostics）不在顶层键名交集内：
 * 只读面经设备发现面（read xd:// 清单 → write xd://<tool>）仅承接 read 档动作，
 * 写/执行类动作在只读会话按设备档位失败关闭（无审批通道），副作用工具不可达。
 */
export const READ_ONLY_TOOL_NAMES = new Set([
  'read_file',
  'view_image',
  'glob',
  'grep',
  'list_mcp_resources',
  'read_mcp_resource',
  'web__search',
  'web__fetch',
  'memory_read',
  'lsp_diagnostics',
  'lsp',
  'request_from_peer',
  'escalate_to_lead',
  'ask_plan_question',
  'request_user_input',
]);

/** 团队通信工具（白名单过滤后强制补回，防止专家失联） */
const TEAM_COMM_TOOLS = new Set(['request_from_peer', 'escalate_to_lead']);

/** 团队专家强制剥离的工具（plan_submit_draft 为主对话 plan 模式专属；团队计划走提案审批门，不经该工具） */
const TEAM_EXCLUDED_TOOLS = new Set(['plan_submit_draft']);

/**
 * 工具名 → 本项目工具名映射（预设/旧配置沿用 名域：
 * Read/Glob/Grep/LSP/Write/Edit/Bash 等；双向兼容，原名命中的场景不受影响）
 */
const TOOL_NAME_ALIASES: Record<string, string> = {
  Read: 'read_file',
  Glob: 'glob',
  Grep: 'grep',
  LSP: 'lsp_diagnostics',
  Write: 'write_file',
  Edit: 'edit_file',
  Bash: 'run_command',
  Terminal: 'terminal',
  WebSearch: 'web__search',
  WebFetch: 'web__fetch',
};

/**
 * 白名单别名展开：每个条目同时保留原名与映射名（未知名原样保留，
 * 由调用方按实际工具集求交集时自然过滤）
 */
function expandAllowedToolAliases(allowed: string[]): string[] {
  const out: string[] = [];
  for (const name of allowed) {
    out.push(name);
    const mapped = TOOL_NAME_ALIASES[name];
    if (mapped) {
      out.push(mapped);
    }
  }
  return out;
}

/**
 * 专家工具池过滤（白名单过滤 + discuss 强制只读）
 * @param toolNames 基础工具集全部工具名
 * @param taskKind 任务类型（discuss 强制只读子集）
 */
export function buildSpecialistToolNames(
  toolNames: string[],
  allowedTools: string[] | undefined,
  taskKind: 'discuss' | 'deliver' = 'deliver',
): string[] {
  const allow = allowedTools?.length
    ? new Set(expandAllowedToolAliases(allowedTools))
    : null;
  let filtered = allow ? toolNames.filter((n) => allow.has(n)) : [...toolNames];
  // info 强制剥离主对话专属工具（团队专家不应见到 plan_submit_draft）
  filtered = filtered.filter((n) => !TEAM_EXCLUDED_TOOLS.has(n));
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
