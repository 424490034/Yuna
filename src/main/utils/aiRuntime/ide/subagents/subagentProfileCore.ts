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

// info 对外暴露扩展配置类型（settings 消费方直接引用）
export type {
  RuntimeSubagentMemoryConfig,
  RuntimeSubagentPermissionMode,
  RuntimeSubagentRuntimeConfig,
} from './subagentRuntimeConfig';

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
  /** 指定模型条目 id（空串 = 继承主对话模型；磁盘 frontmatter model / 设置域 model） */
  model: string;
  /** 工具白名单（空数组 = 不限制，继承默认子代理工具面；磁盘 frontmatter 逗号串 / 设置域数组） */
  tools: string[];
  /** 思考档位（空串 = 继承主对话档位；合法值 off/low/medium/high/max） */
  thinkingLevel: string;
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
 * 子代理定义归一：name 必填；id 缺失时以 name 兜底（允许仅 name 命中）；
 * memoryScope 枚举校验回退 none；enabled 默认 true；
 * model/thinkingLevel 非法或非白名单回落空串（= 继承语义）；tools 逗号串或数组归一去空白去重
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
  // info 工具白名单归一：字符串按逗号拆分，数组逐项收窄；去空白去重，非法整体回落空数组
  const tools: string[] = (() => {
    const rawList =
      typeof rec.tools === 'string'
        ? rec.tools.split(',')
        : Array.isArray(rec.tools)
          ? rec.tools
          : [];
    const seen = new Set<string>();
    for (const item of rawList) {
      const key = readString(item).toLowerCase();
      if (key) {
        seen.add(key);
      }
    }
    return [...seen];
  })();
  const thinkingRaw = readString(rec.thinkingLevel).toLowerCase();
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
    tools,
    thinkingLevel: THINKING_LEVELS.includes(thinkingRaw) ? thinkingRaw : '',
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

/** 注入块内单个子代理 instructions 字符上限（超限截断 + read_file 引导；防大规模子代理池注入撑爆首问） */
const SUBAGENT_INSTRUCTIONS_MAX_CHARS = 2_000;

/** Subagents 注入块总字节预算（超出后剩余条目仅渲染条目头不渲染正文） */
const SUBAGENTS_BLOCK_MAX_BYTES = 24_000;

/** 截断单个子代理 instructions 并附按需读取引导 */
function truncateInstructions(instructions: string): string {
  if (instructions.length <= SUBAGENT_INSTRUCTIONS_MAX_CHARS) {
    return instructions;
  }
  return (
    instructions.slice(0, SUBAGENT_INSTRUCTIONS_MAX_CHARS) +
    '\n… (instructions truncated; read the agent definition file for the full text if needed)'
  );
}

/**
 * 渲染 `#### Subagents` 系统提示区块（仅 enabled 项；空池返回空串不注入）
 * 每项条目头（name/description/memoryScope）+ 截断后的工作指令正文；
 * 块总字节预算兜底：超预算后剩余条目仅渲染条目头（防大规模子代理池撑爆首问前缀）
 */
export function buildSubagentsSystemAppend(pool: RuntimeSubagentDefinition[]): string {
  const enabled = filterEnabledDefinitions(pool);
  if (enabled.length === 0) {
    return '';
  }
  const header =
    '#### Subagents\n\n' +
    '以下为已配置的子代理。需要委派独立任务时，调用 TaskCreate 并传入 subagentType=<name> 与 prompt（任务目标与必要上下文）；\n' +
    '子代理在后台执行，完成后结果会自动回填，可用 TaskList / TaskOutput 查询。';
  let used = Buffer.byteLength(header, 'utf8');
  const items: string[] = [];
  for (const d of enabled) {
    // info 条目头：来源 + 描述 + 记忆作用域
    const head =
      `- **${d.name}**（${d.origin === 'disk' ? '磁盘' : d.origin === 'user' ? '用户级' : '项目级'}）：${d.description || '（无描述）'}｜记忆作用域: ${d.memoryScope}`;
    // info 工作指令截断渲染（超限附 read_file 引导）；块超预算后仅条目头
    const body = d.instructions.trim() ? `\n工作指令：\n${truncateInstructions(d.instructions)}` : '';
    const cost = Buffer.byteLength(head + body, 'utf8');
    if (used + cost > SUBAGENTS_BLOCK_MAX_BYTES && items.length > 0 && body) {
      items.push(head);
      used += Buffer.byteLength(head, 'utf8');
      continue;
    }
    items.push(`${head}${body}`);
    used += cost;
  }
  // info 条目独立成段（空行分隔），防多行指令与相邻条目粘连
  return [header, ...items].join('\n\n');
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
