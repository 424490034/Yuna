/**
 * subagentProfileCore — 子代理定义池核心（洋葱圈纯函数）
 * subagentProfile（normalize/match/explore-full profile）与
 * agentMessagePrep（#### Subagents 系统提示注入区块）的语义还原
 */

import {
  hasSubagentRuntimeInput,
  normalizeSubagentRuntime,
  type RuntimeSubagentRuntimeConfig,
} from './subagentRuntimeConfig';
import { normalizeAgentToolsDeclaration } from './discovery/helpers';

// info 对外暴露扩展配置类型（settings 消费方直接引用）
export type {
  RuntimeSubagentMemoryConfig,
  RuntimeSubagentPermissionMode,
  RuntimeSubagentRuntimeConfig,
} from './subagentRuntimeConfig';

/** 子代理记忆作用域 */
export type AgentMemoryScope = 'none' | 'user' | 'project' | 'local';

/** 子代理结构化输出 schema（JSON Schema 形状；null 表示纯文本输出） */
export type SubagentOutputSchema = Record<string, unknown>;

/** 运行时子代理定义（设置项与磁盘项统一形状） */
export type RuntimeSubagentDefinition = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  memoryScope: AgentMemoryScope;
  enabled: boolean;
  origin: 'user' | 'project' | 'disk' | 'builtin';
  /** 指定模型条目 id（空串 = 继承主对话模型；磁盘 frontmatter model / 设置域 model） */
  model: string;
  /**
   * 工具允许清单（缺省/undefined = 继承默认子代理工具面；显式空数组 = 无工具）。
   * 磁盘 frontmatter 逗号串 / 设置域数组。
   */
  tools?: string[];
  /** 思考档位（空串 = 继承主对话档位；合法值 off/low/medium/high/max） */
  thinkingLevel: string;
  /** 派生允许名单：false 禁止；true/缺省不限制；字符串为逗号分隔允许名单 */
  spawns?: string | boolean | null;
  /**
   * 主能力继承开关（缺省/false = 旧行为；true = 继承主对话核心提示、技能索引、全量规则、
   * MCP 指令与插件提示段，并与主对话共享系统输入授权门面）
   */
  inheritMainCapabilities?: boolean;
  /** 结构化输出 schema（缺省/ null = 纯文本输出） */
  output?: SubagentOutputSchema | null;
  /** AgentManager 扩展运行时配置（缺省 = 旧定义，无扩展字段） */
  runtime?: RuntimeSubagentRuntimeConfig;
};

/** 子代理执行 profile：explore 只读 / full 完整工具 */
export type SubagentProfileKind = 'explore' | 'full';

/** 记忆作用域合法集合 */
const MEMORY_SCOPES: readonly AgentMemoryScope[] = ['none', 'user', 'project', 'local'];

/** 子代理思考档位合法集合（与 thinkingProviderOptionsCore 的 IdeThinkingLevel 取值一致） */
const THINKING_LEVELS: readonly string[] = ['off', 'low', 'medium', 'high', 'max'];

/** 字符串字段宽松归一 */
function readString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * 归一派生允许名单：boolean 原样；字符串 true/false 转布尔，其余按逗号名单保留；
 * 缺失/空串返回 undefined（= 未声明，运行时按禁止嵌套派生处理）。
 */
function normalizeSpawns(v: unknown): string | boolean | null | undefined {
  if (typeof v === 'boolean') {
    return v;
  }
  if (typeof v !== 'string') {
    return undefined;
  }
  const text = v.trim();
  if (!text) {
    return undefined;
  }
  if (text === 'true') {
    return true;
  }
  if (text === 'false') {
    return false;
  }
  return text;
}

/**
 * 归一主能力继承开关：布尔 true 或字符串 'true' 视为开启；
 * 其余值（false/缺省/非法）返回 false，保持旧定义形状不写入字段。
 */
function normalizeInheritMainCapabilities(v: unknown): boolean {
  if (typeof v === 'boolean') {
    return v;
  }
  if (typeof v === 'string') {
    return v.trim().toLowerCase() === 'true';
  }
  return false;
}

/**
 * 归一结构化输出 schema：对象直用；JSON 字符串尝试解析；
 * 非法/数组/空值返回 null（= 纯文本输出）。
 */
function normalizeOutput(v: unknown): SubagentOutputSchema | null {
  const pick = (candidate: unknown): SubagentOutputSchema | null =>
    candidate && typeof candidate === 'object' && !Array.isArray(candidate)
      ? (candidate as SubagentOutputSchema)
      : null;
  const direct = pick(v);
  if (direct) {
    return direct;
  }
  if (typeof v === 'string' && v.trim()) {
    try {
      return pick(JSON.parse(v));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 子代理定义归一：name 必填；id 缺失时以 name 兜底（允许仅 name 命中）；
 * memoryScope 枚举校验回退 none；enabled 默认 true；
 * model/thinkingLevel 非法或非白名单回落空串（= 继承语义）；tools 缺省不写入（继承默认），
 * 显式空数组按空允许清单保留。
 * 非法输入（缺 name 或非对象）返回 null
 */
export function normalizeSubagent(
  raw: unknown,
  origin: RuntimeSubagentDefinition['origin'],
): RuntimeSubagentDefinition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const name = readString(rec.name);
  if (!name) {
    return null;
  }
  // info id 缺失时以 name 兜底（设置域手写定义可省 id，不静默丢弃）
  const id = readString(rec.id) || name;
  const scopeRaw = readString(rec.memoryScope) as AgentMemoryScope;
  const memoryScope: AgentMemoryScope = MEMORY_SCOPES.includes(scopeRaw) ? scopeRaw : 'none';
  // info 工具声明归一：缺省=继承默认；显式空数组=空允许清单；非法声明告警并收紧
  const toolsResult = normalizeAgentToolsDeclaration(rec.tools, name);
  const thinkingRaw = readString(rec.thinkingLevel).toLowerCase();
  const spawns = normalizeSpawns(rec.spawns);
  const inheritMainCapabilities = normalizeInheritMainCapabilities(rec.inheritMainCapabilities);
  const output = normalizeOutput(rec.output);
  return {
    id,
    name,
    description: readString(rec.description),
    instructions: readString(rec.instructions),
    memoryScope,
    enabled: rec.enabled !== false,
    origin,
    // info 空串 = 继承主对话模型/档位；thinkingLevel 仅白名单值放行
    model: typeof rec.model === 'string' ? rec.model.trim() : '',
    ...(toolsResult.tools !== undefined ? { tools: toolsResult.tools } : {}),
    thinkingLevel: THINKING_LEVELS.includes(thinkingRaw) ? thinkingRaw : '',
    // info 仅声明时携带（旧定义保持原形状，向后兼容）
    ...(spawns !== undefined ? { spawns } : {}),
    ...(inheritMainCapabilities ? { inheritMainCapabilities: true } : {}),
    ...(output ? { output } : {}),
    // info 仅当携带扩展字段时生成 runtime（旧定义保持原形状，向后兼容）
    ...(hasSubagentRuntimeInput(rec)
      ? { runtime: normalizeSubagentRuntime(rec.runtime, rec) }
      : {}),
  };
}

/**
 * 合并定义来源：settings（user/project 双轨）按 name 优先于 disk；
 * 合并 key 大小写不敏感（与 matchSubagentByType 归一口径一致，防同名大小写变体重复入池）
 */
export function mergeDefinitionSources(
  settings: RuntimeSubagentDefinition[],
  disk: RuntimeSubagentDefinition[],
): RuntimeSubagentDefinition[] {
  const byName = new Map<string, RuntimeSubagentDefinition>();
  for (const def of settings) {
    byName.set(def.name.toLowerCase(), def);
  }
  for (const def of disk) {
    const key = def.name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, def);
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

/** Subagents 注入块总字节预算（超预算后不再追加条目，防大规模子代理池撑爆首问前缀） */
const SUBAGENTS_BLOCK_MAX_BYTES = 8_000;

/** Subagents 注入条目上限（目录级护栏，超出按名称截断） */
const SUBAGENTS_INDEX_MAX_ITEMS = 80;

/** 工具描述中的子代理描述上限（与 omp Available Agents 同口径：名称 + 单行描述） */
const SUBAGENTS_TOOL_DESCRIPTION_CAP = 120;

/** 单行折叠文本（frontmatter description 可能含换行/制表符） */
function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 渲染 TaskCreate 工具描述中的 Available Agents 段（omp 同款：清单随工具 schema，不占 system 静态主体）。
 * 仅保留 name + 单行描述；origin/memoryScope 不进入选择面，避免固定前缀膨胀。
 * @param pool 子代理定义池
 * @returns 工具描述追加段；空池返回空串
 */
export function buildSubagentsToolCatalog(pool: RuntimeSubagentDefinition[]): string {
  const enabled = filterEnabledDefinitions(pool);
  if (enabled.length === 0) {
    return '';
  }
  let used = 0;
  const lines: string[] = [];
  let omitted = 0;
  for (const d of enabled) {
    if (lines.length >= SUBAGENTS_INDEX_MAX_ITEMS) {
      omitted += 1;
      continue;
    }
    const description = singleLine(d.description ?? '').slice(0, SUBAGENTS_TOOL_DESCRIPTION_CAP);
    const line = `- \`${d.name}\`${description ? `: ${description}` : ''}`;
    const cost = Buffer.byteLength(line, 'utf8') + 1;
    if (used + cost > SUBAGENTS_BLOCK_MAX_BYTES) {
      omitted += 1;
      continue;
    }
    lines.push(line);
    used += cost;
  }
  if (lines.length === 0) {
    return '';
  }
  const tail = omitted > 0 ? `\n…（其余 ${omitted} 个子代理省略，可按名称直接传入 subagentType）` : '';
  return `# Available Agents\n\n${lines.join('\n')}${tail}`;
}

/**
 * 按 subagent_type 匹配定义池（enabled !== false 才命中；未命中返回 null）
 * 归一化：大小写不敏感 + 空格转下划线 + id 命中——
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
    ) ??
    enabled.find((d) => d.id.toLowerCase() === normalized) ??
    enabled.find((d) => d.runtime?.slug.toLowerCase() === normalized);
  return hit ?? null;
}
