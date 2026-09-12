/**
 * subagentProfileCore — 子代理定义池核心（洋葱圈纯函数）
 * 基准：原版 subagentProfile（normalize/match/explore-full profile）与
 * agentMessagePrep（#### Subagents 系统提示注入区块）的语义还原
 */

/** 子代理记忆作用域 */
export type AgentMemoryScope = 'none' | 'user' | 'project' | 'local';

/** 运行时子代理定义（设置项与磁盘项统一形状） */
export type RuntimeSubagentDefinition = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  memoryScope: AgentMemoryScope;
  enabled: boolean;
  origin: 'user' | 'project' | 'disk';
};

/** 子代理执行 profile：explore 只读 / full 完整工具 */
export type SubagentProfileKind = 'explore' | 'full';

/** 记忆作用域合法集合 */
const MEMORY_SCOPES: readonly AgentMemoryScope[] = ['none', 'user', 'project', 'local'];

/** 字符串字段宽松归一 */
function readString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * 子代理定义归一：id/name 必填；memoryScope 枚举校验回退 none；enabled 默认 true
 * 非法输入（缺 id/name 或非对象）返回 null
 */
export function normalizeSubagent(
  raw: unknown,
  origin: RuntimeSubagentDefinition['origin'],
): RuntimeSubagentDefinition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id = readString(rec.id);
  const name = readString(rec.name);
  if (!id || !name) {
    return null;
  }
  const scopeRaw = readString(rec.memoryScope) as AgentMemoryScope;
  const memoryScope: AgentMemoryScope = MEMORY_SCOPES.includes(scopeRaw) ? scopeRaw : 'none';
  return {
    id,
    name,
    description: readString(rec.description),
    instructions: readString(rec.instructions),
    memoryScope,
    enabled: rec.enabled !== false,
    origin,
  };
}

/**
 * 合并定义来源：settings（user/project 双轨）按 name 优先于 disk
 */
export function mergeDefinitionSources(
  settings: RuntimeSubagentDefinition[],
  disk: RuntimeSubagentDefinition[],
): RuntimeSubagentDefinition[] {
  const byName = new Map<string, RuntimeSubagentDefinition>();
  for (const def of settings) {
    byName.set(def.name, def);
  }
  for (const def of disk) {
    if (!byName.has(def.name)) {
      byName.set(def.name, def);
    }
  }
  return [...byName.values()];
}

/** 过滤启用项（enabled !== false） */
export function filterEnabledDefinitions(
  pool: RuntimeSubagentDefinition[],
): RuntimeSubagentDefinition[] {
  return pool.filter((d) => d.enabled);
}

/**
 * 渲染 `#### Subagents` 系统提示区块（仅 enabled 项；空池返回空串不注入）
 * 语义对齐原版 agentMessagePrep：每项 name/description/memoryScope + 委派方式说明
 */
export function buildSubagentsSystemAppend(pool: RuntimeSubagentDefinition[]): string {
  const enabled = filterEnabledDefinitions(pool);
  if (enabled.length === 0) {
    return '';
  }
  const lines = enabled.map(
    (d) =>
      `- **${d.name}**（${d.origin === 'disk' ? '磁盘' : d.origin === 'user' ? '用户级' : '项目级'}）：${d.description || '（无描述）'}｜记忆作用域: ${d.memoryScope}`,
  );
  return [
    '#### Subagents',
    '',
    '以下为已配置的子代理。需要委派独立任务时，调用 TaskCreate 并传入 subagentType=<name> 与 prompt（任务目标与必要上下文）；',
    '子代理在后台执行，完成后结果会自动回填，可用 TaskList / TaskOutput 查询。',
    ...lines,
    '',
  ].join('\n');
}

/**
 * 按 subagent_type 匹配定义池（enabled !== false 才命中；未命中返回 null）
 * 归一化（对齐 Async subagentProfile）：大小写不敏感 + 空格转下划线 + id 命中——
 * 模型传 "Explore"/"explore agent"/定义 id 均可命中，防大小写差异静默 miss
 */
export function matchSubagentByType(
  pool: RuntimeSubagentDefinition[],
  subagentType: string,
): RuntimeSubagentDefinition | null {
  const raw = subagentType.trim();
  if (!raw) {
    return null;
  }
  const normalized = raw.toLowerCase().replace(/\s+/g, '_');
  const enabled = pool.filter((d) => d.enabled);
  const hit =
    enabled.find(
      (d) =>
        d.name.toLowerCase().replace(/\s+/g, '_') === normalized,
    ) ?? enabled.find((d) => d.id.toLowerCase() === normalized);
  return hit ?? null;
}
