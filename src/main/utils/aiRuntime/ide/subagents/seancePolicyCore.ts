/**
 * seancePolicyCore — 只读聚焦会话策略核心（纯逻辑层）
 *
 * 语义：seance 是一种聚焦的只读会话子代理——工具面收窄为只读检索集合，
 * 禁写、禁命令执行、禁二次派发；策略声明与校验全部收敛在本模块，
 * 不侵入子代理注册表主流程（装配处以策略函数钩子接入）。
 * 冷复活复用既有恢复链路：本模块提供复活契约校验，保证只读策略在恢复后仍生效。
 */

/** 只读聚焦会话子代理别名 */
export const SEANCE_AGENT_NAME = 'seance';

/**
 * 只读聚焦会话只读工具白名单（聚焦语义：仅检索面，不含记忆与 MCP 资源）。
 * 已外移设备档的工具（lsp/lsp_diagnostics）不在顶层键名交集内：
 * 只读面经设备发现面（read xd:// 清单 → write xd://<tool>）仅承接 read 档动作，
 * 写/执行类动作在只读会话按设备档位失败关闭（无审批通道），副作用工具不可达。
 */
export const SEANCE_TOOL_NAMES: readonly string[] = [
  'read_file',
  'list_dir',
  'glob',
  'grep',
  'view_image',
  'lsp_diagnostics',
  'lsp',
  'web__search',
  'web__fetch',
];

/** 对外声明的任务契约（能力契约描述，供派发说明与渲染层数据面） */
export interface SeanceTaskContract {
  /** 子代理别名 */
  agentName: string;
  /** 只读会话标记 */
  readOnly: true;
  /** 禁止二次派发（工具面无 Task 族） */
  spawnAllowed: false;
  /** 只读工具面白名单 */
  toolNames: readonly string[];
  /** 契约说明 */
  note: string;
}

/** 只读聚焦会话对外契约（单一真源） */
export const SEANCE_TASK_CONTRACT: SeanceTaskContract = {
  agentName: SEANCE_AGENT_NAME,
  readOnly: true,
  spawnAllowed: false,
  toolNames: SEANCE_TOOL_NAMES,
  note: '只读聚焦会话：工具面已收窄为只读检索（读文件/目录/搜索），无写与命令执行能力。',
};

/** 只读聚焦会话系统提示（装配处作为 catalogPromptText 缺省文案） */
export const SEANCE_SYSTEM_PROMPT =
  '你是工作区内的只读聚焦会话子 agent。你只有只读检索类工具' +
  '（read_file/list_dir/glob/grep/view_image/lsp/lsp_diagnostics/web__search/web__fetch 等），没有任何写与命令执行能力；' +
  '聚焦完成本次只读探查任务，不要尝试修改任何文件；' +
  '在最终回复中汇总你的发现（结论 + 关键证据/路径列表）。';

/** 归一化委派类型（大小写不敏感 + 空格转下划线，与定义池匹配口径一致） */
function normalizeAgentType(subagentType: string | null | undefined): string {
  return (subagentType ?? '').trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * 判定委派类型是否为只读聚焦会话别名
 *
 * @param subagentType TaskCreate 传入的委派类型
 * @returns 是否命中只读聚焦会话
 */
export function isSeanceType(subagentType: string | null | undefined): boolean {
  return normalizeAgentType(subagentType) === SEANCE_AGENT_NAME;
}

/** 只读聚焦会话 profile 激活判定入参 */
export interface ResolveSeanceProfileParams {
  /** 是否命中用户配置定义（命中时自定义覆盖优先，按普通任务运行） */
  hasMatchedDefinition: boolean;
  /** TaskCreate 传入的委派类型 */
  subagentType: string | null | undefined;
}

/**
 * 判定只读聚焦会话 profile 是否激活
 *
 * 口径：仅裸别名（未命中用户定义）激活；用户配置同名定义时按普通任务运行，
 * 自定义工具白名单优先（用户配置不被内置策略覆盖）。
 *
 * @param params 激活判定入参
 * @returns 是否激活只读聚焦会话
 */
export function resolveSeanceProfile(params: ResolveSeanceProfileParams): boolean {
  if (params.hasMatchedDefinition) {
    return false;
  }
  return isSeanceType(params.subagentType);
}

/**
 * 按只读聚焦会话契约过滤工具名单（交集语义）
 *
 * @param toolNames 现有工具集键名（buildIdeToolSet 产物）
 * @returns 收窄后的只读工具名单（不入参修改，宿主工具面不受影响）
 */
export function filterToolsForSeance(toolNames: string[]): string[] {
  const allow = new Set(SEANCE_TOOL_NAMES);
  return toolNames.filter((name) => allow.has(name));
}

/** 只读聚焦会话派发校验入参 */
export interface ValidateSeanceDispatchInputParams {
  /** 是否请求 keep-alive 驻留（workpool 语义与聚焦会话互斥） */
  keepAlive?: boolean;
}

/**
 * 校验只读聚焦会话派发入参（契约校验）
 *
 * @param params 派发入参
 * @returns 拒绝说明（通过校验返回 null）
 */
export function validateSeanceDispatchInput(
  params: ValidateSeanceDispatchInputParams,
): string | null {
  if (params.keepAlive === true) {
    return (
      `只读聚焦会话（${SEANCE_AGENT_NAME}）不支持 keep-alive 驻留：` +
      '聚焦会话以普通任务运行，完成即终态。'
    );
  }
  return null;
}

/** 冷复活契约（只读会话恢复声明） */
export interface SeanceReviveContract {
  /** 只读标记（恢复后策略仍生效） */
  readOnly: true;
  /** 恢复派发必须携带的委派类型 */
  agentName: string;
  /** 恢复后只读工具面白名单 */
  toolNames: readonly string[];
}

/** 冷复活契约校验入参（结构性最小形状，避免反向依赖持久化层） */
export interface SeanceReviveRecordLike {
  /** 初始记录的委派类型 */
  subagentType?: string;
  /** 初始任务正文（可选，仅契约描述使用） */
  task?: string;
}

/**
 * 解析冷复活契约：声明只读聚焦会话的记录返回恢复契约，
 * 恢复派发必须携带契约中的委派类型（防冷复活后只读策略丢失）；其余记录返回 null。
 *
 * @param record 持久化初始记录（结构性形状）
 * @returns 复活契约（非只读记录返回 null）
 */
export function resolveSeanceReviveContract(
  record: SeanceReviveRecordLike,
): SeanceReviveContract | null {
  if (!isSeanceType(record.subagentType)) {
    return null;
  }
  return {
    readOnly: true,
    agentName: SEANCE_AGENT_NAME,
    toolNames: SEANCE_TOOL_NAMES,
  };
}
