/**
 * subagentRuntimeConfig — 子代理 runtime 扩展配置的类型与归一（纯函数）。
 * 该配置随 settings.agent.subagents 持久化，是 AgentManager 与运行时的唯一数据源。
 */

/** 子代理权限模式（未知值一律回落 default，只收紧不放宽） */
export type RuntimeSubagentPermissionMode =
  | 'default'
  | 'acceptEdits'
  | 'bypassPermissions'
  | 'plan';

/** 子代理记忆配置（Mastra Memory 语义） */
export interface RuntimeSubagentMemoryConfig {
  // info 保留最近消息数（null = 未设置）
  lastMessages: number | null;
  // info 工作记忆开关
  workingMemory: boolean;
  // info 观察记忆开关
  observationalMemory: boolean;
  // info 语义召回开关
  semanticRecall: boolean;
}

/** 子代理 runtime 扩展配置（settings.agent.subagents[].runtime） */
export interface RuntimeSubagentRuntimeConfig {
  // info 英文标识（表单 slug 原值）
  slug: string;
  // info 何时调用说明
  whenToCall: string;
  // info 是否可作为子代理被调用
  callableAsSubagent: boolean;
  // info 是否允许 API 调用
  apiCallable: boolean;
  // info 权限模式
  permissionMode: RuntimeSubagentPermissionMode;
  // info 执行环境变量（危险键在执行期再过滤）
  envVars: Record<string, string>;
  // info 最大轮次（只收紧设置域上限；null = 继承）
  maxTurns: number | null;
  // info 规划模型引用
  planModelRef: string | null;
  // info 小模型引用
  smallModelRef: string | null;
  // info MCP 白名单（空 = 不限制）
  mcps: string[];
  // info 禁用工具黑名单（与顶层 tools 白名单语义相反）
  disabledTools: string[];
  // info 头像
  avatar: string;
  // info 心跳开关
  heartbeatEnabled: boolean;
  // info 心跳间隔（秒）
  heartbeatInterval: number | null;
  // info 账户池 id（null = 继承主会话；未配置池时零变化）
  accountPool: string | null;
  // info 记忆配置（null = 未启用）
  memory: RuntimeSubagentMemoryConfig | null;
}

/** runtime 可回退读取的扁平字段（兼容旧配置直接平铺） */
const FLAT_RUNTIME_KEYS: readonly string[] = [
  'slug',
  'whenToCall',
  'callableAsSubagent',
  'apiCallable',
  'permissionMode',
  'envVars',
  'maxTurns',
  'planModelRef',
  'smallModelRef',
  'mcps',
  'disabledTools',
  'avatar',
  'heartbeatEnabled',
  'heartbeatInterval',
  'accountPool',
  'memory',
];

/** 权限模式合法集合 */
const PERMISSION_MODES: readonly RuntimeSubagentPermissionMode[] = [
  'default',
  'acceptEdits',
  'bypassPermissions',
  'plan',
];

/** 环境变量键名合法性（POSIX 形态，非法键名直接丢弃） */
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 字符串字段宽松归一 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 归一化字符串数组：去空白、丢弃非字符串与空值、按首次出现去重 */
function readStringList(value: unknown): string[] {
  const rawList = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const text = readString(item);
    if (text) {
      seen.add(text);
    }
  }
  return [...seen];
}

/** 归一化可空字符串引用（空串回落 null） */
function readNullableRef(value: unknown): string | null {
  return readString(value) || null;
}

/** 归一化环境变量：仅保留合法键与字符串值 */
function readEnvVars(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = rawKey.trim();
    if (ENV_KEY_PATTERN.test(key) && typeof rawValue === 'string') {
      out[key] = rawValue;
    }
  }
  return out;
}

/** 归一化正数：非正/非有限值回落 null，小数向下取整 */
function readPositiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null;
}

/** 归一化记忆配置（缺失/非法返回 null） */
function readMemory(value: unknown): RuntimeSubagentMemoryConfig | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    lastMessages: readPositiveInt(value.lastMessages),
    workingMemory: value.workingMemory !== false,
    observationalMemory: value.observationalMemory !== false,
    semanticRecall: value.semanticRecall === true,
  };
}

/** 判断是否携带 runtime 输入（对象或任一扁平扩展字段） */
export function hasSubagentRuntimeInput(raw: Record<string, unknown>): boolean {
  if (isRecord(raw.runtime)) {
    return true;
  }
  return FLAT_RUNTIME_KEYS.some((key) => raw[key] !== undefined);
}

/**
 * 归一子代理 runtime 配置。
 * runtime 对象优先，缺失字段回退扁平旧字段；权限/轮次/心跳只接受合法值，其余收敛默认。
 */
export function normalizeSubagentRuntime(
  rawRuntime: unknown,
  rawFlat?: Record<string, unknown>,
): RuntimeSubagentRuntimeConfig {
  const runtime = isRecord(rawRuntime) ? rawRuntime : {};
  const flat = rawFlat ?? {};
  // info 逐字段读取：runtime 显式声明优先，否则回退扁平旧字段
  const read = (key: string): unknown =>
    runtime[key] !== undefined ? runtime[key] : flat[key];
  const permissionRaw = readString(read('permissionMode'));
  const permissionMode = PERMISSION_MODES.includes(
    permissionRaw as RuntimeSubagentPermissionMode,
  )
    ? (permissionRaw as RuntimeSubagentPermissionMode)
    : 'default';
  return {
    slug: readString(read('slug')),
    whenToCall: readString(read('whenToCall')),
    callableAsSubagent: read('callableAsSubagent') !== false,
    apiCallable: read('apiCallable') === true,
    permissionMode,
    envVars: readEnvVars(read('envVars')),
    maxTurns: readPositiveInt(read('maxTurns')),
    planModelRef: readNullableRef(read('planModelRef')),
    smallModelRef: readNullableRef(read('smallModelRef')),
    mcps: readStringList(read('mcps')),
    disabledTools: readStringList(read('disabledTools')),
    avatar: readString(read('avatar')) || '🤖',
    heartbeatEnabled: read('heartbeatEnabled') === true,
    heartbeatInterval: readPositiveInt(read('heartbeatInterval')),
    accountPool: readNullableRef(read('accountPool')),
    memory: readMemory(read('memory')),
  };
}
