/**
 * 规则能力类型面：Rule 规范形状、内建 provider 标识与 agents 域解析。
 * 分桶漏斗（ruleBuckets）与后续条件匹配运行时共享此类型面。
 */

/** 规则来源元数据（provider 去重与观测共用最小面） */
export interface SourceMeta {
  /** 来源 provider 标识（如 project / user / builtin-defaults） */
  provider: string;
  /** 来源文件绝对路径 */
  path: string;
  /** 来源层级（user 全局 / project 工作区） */
  level?: 'user' | 'project';
  /** 注册表/插件根来源标识（user 级门控判定用） */
  origin?: string;
  /** 提供方插件名（技能命名空间推导优先取用） */
  pluginName?: string;
}

/** 内建默认规则 provider id（最低优先级，同名用户/项目规则覆盖之） */
export const BUILTIN_DEFAULTS_PROVIDER_ID = 'builtin-defaults';

/** 顶层（非子代理）会话在 agents 域判定中的代理名 */
export const MAIN_AGENT_RULE_NAME = 'main';

/** 规则条目规范形状（磁盘规则与设置域规则归一后的目标形状） */
export interface Rule {
  /** 规则名（派生自文件名或设置域 id） */
  name: string;
  /** 规则文件绝对路径 */
  path: string;
  /** 正文（frontmatter 剥离后） */
  content: string;
  /** 适用文件 glob（供索引展示与路径匹配） */
  globs?: string[];
  /** 显式恒注入（仅 true 生效） */
  alwaysApply?: boolean;
  /** 描述（rulebook 索引展示用；非空才进索引桶） */
  description?: string;
  /** TTSR 触发正则条件（非空即候选条件规则） */
  condition?: string[];
  /** TTSR ast-grep 模式条件（非空即候选条件规则） */
  astCondition?: string[];
  /** 判定式问题（judge 模型对产出回答 yes/no） */
  question?: string;
  /** TTSR 流范围 token（如 text / tool:edit(*.ts)） */
  scope?: string[];
  /** 适用代理名 glob（小写；缺省对全部代理生效） */
  agents?: string[];
  /** TTSR 中断模式逐条覆盖 */
  interruptMode?: 'never' | 'prose-only' | 'tool-only' | 'always';
  /** TTSR 重复模式逐条覆盖 */
  repeatMode?: 'once' | 'after-gap' | 'always';
  /** 来源元数据 */
  _source: SourceMeta;
}

/** 归一化列表型字段：字符串单值转单元素列表；数组滤非字符串并去空白去重 */
function normalizeListField(value: unknown): string[] | undefined {
  if (typeof value === 'string') {
    const token = value.trim();
    return token.length > 0 ? [token] : undefined;
  }
  if (!Array.isArray(value)) {
    return undefined;
  }
  const tokens = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (tokens.length === 0) {
    return undefined;
  }
  return Array.from(new Set(tokens));
}

/** 逗号切分 token（括号/方括号/花括号/引号内的逗号不切分） */
function splitScopeTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let quote: '"' | "'" | undefined;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    // info 引号段内字符原样保留，成对闭合即退出
    if (quote) {
      current += char;
      if (char === quote && value[i - 1] !== '\\') {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(') {
      parenDepth++;
      current += char;
      continue;
    }
    if (char === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += char;
      continue;
    }
    if (char === '[') {
      bracketDepth++;
      current += char;
      continue;
    }
    if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += char;
      continue;
    }
    if (char === '{') {
      braceDepth++;
      current += char;
      continue;
    }
    if (char === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      current += char;
      continue;
    }
    if (char === ',' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const token = current.trim();
      if (token.length > 0) {
        tokens.push(token);
      }
      current = '';
      continue;
    }
    current += char;
  }
  const tail = current.trim();
  if (tail.length > 0) {
    tokens.push(tail);
  }
  return tokens;
}

/** scope 字段归一：列表化后按逗号再切分，剥成对包裹引号并去重 */
function normalizeScopeField(value: unknown): string[] | undefined {
  const normalized = normalizeListField(value);
  if (!normalized) {
    return undefined;
  }
  const tokens = normalized
    .flatMap(splitScopeTokens)
    .map((token) => {
      // info 容忍 frontmatter 解析残留的成对引号（宽松单行解析的历史形态）
      const quote = token[0];
      if (token.length >= 2 && (quote === '"' || quote === "'") && token[token.length - 1] === quote) {
        return token.slice(1, -1).trim();
      }
      return token;
    })
    .filter((item) => item.length > 0);
  if (tokens.length === 0) {
    return undefined;
  }
  return Array.from(new Set(tokens));
}

/**
 * 解析规则 frontmatter 的 agents 字段为小写代理名 glob 列表。
 * 接受字符串（含逗号串）与字符串数组；`{a,b}` 分组随 token 保留。
 * @param value frontmatter 原始值
 * @returns 小写 glob 列表；无有效 token 返回 undefined
 */
export function parseRuleAgents(value: unknown): string[] | undefined {
  const tokens = normalizeScopeField(value);
  if (!tokens) {
    return undefined;
  }
  return Array.from(new Set(tokens.map((token) => token.replace(/\s*,\s*/g, ',').toLowerCase())));
}

/** glob 编译缓存（模式级复用，防逐规则重复编译） */
const agentGlobCache = new Map<string, RegExp | null>();

/** 编译代理名 glob（模式非法返回 null 不抛出） */
function compileAgentGlob(pattern: string): RegExp | null {
  let compiled = agentGlobCache.get(pattern);
  if (compiled === undefined) {
    try {
      compiled = new RegExp(
        `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`,
        'i',
      );
    } catch {
      compiled = null;
    }
    agentGlobCache.set(pattern, compiled);
  }
  return compiled;
}

/**
 * 判定规则 agents 域是否容纳 agentName。
 * 无 agents 字段对全部代理生效；agentName 缺省关闭域过滤（清单展示场景）。
 * @param rule 规则（仅读 agents 字段）
 * @param agentName 当前会话代理名（顶层会话为 main）
 */
export function ruleAppliesToAgent(rule: Pick<Rule, 'agents'>, agentName: string | undefined): boolean {
  const patterns = rule.agents;
  if (!patterns || patterns.length === 0 || agentName === undefined) {
    return true;
  }
  const name = agentName.trim().toLowerCase();
  return patterns.some((pattern) => {
    if (pattern === name) {
      return true;
    }
    const compiled = compileAgentGlob(pattern);
    return compiled !== null && compiled.test(name);
  });
}
