/**
 * builtinStreamRules — 内置默认规则到流式规则配置的转换
 *
 * 口径：把最低优先级内置规则（prompt/builtinRules）转换为 streamRules 可编译形态：
 * - condition/astCondition → pattern/astCondition；
 * - scope 的 `tool:name(glob)` 拆为工具名 + 路径 glob 细粒度作用域；
 * - interruptMode=never → warn（非中断式提示），其余按可中断处理；
 * - repeatMode 映射到 once/always。
 */
import { getBuiltinRules } from '../../../prompt/builtinRules';
import type { Rule } from '../../../prompt/ruleTypes';
import type {
  TtsrStreamRule,
  TtsrStreamSource,
  TtsrStreamToolScope,
} from './ttsrRuleTypes';

/** 工具 scope token 解析结果 */
interface ParsedRuleScope {
  /** 生效来源集合 */
  sources: Set<TtsrStreamSource>;
  /** 工具细粒度作用域 */
  toolScopes: TtsrStreamToolScope[];
}

/** 解析 scope token（`tool:name(glob)` / `tool` / `text` / `thinking`） */
function parseRuleScope(tokens: readonly string[] | undefined): ParsedRuleScope {
  const sources = new Set<TtsrStreamSource>();
  const toolScopes: TtsrStreamToolScope[] = [];
  for (const raw of tokens ?? []) {
    const token = raw.trim();
    if (token.length === 0) {
      continue;
    }
    const lower = token.toLowerCase();
    if (lower === 'text') {
      sources.add('text');
      continue;
    }
    if (lower === 'thinking') {
      sources.add('thinking');
      continue;
    }
    if (lower === 'tool' || lower === 'toolcall') {
      sources.add('tool');
      toolScopes.push({});
      continue;
    }
    const match = /^tool:([a-z0-9_-]+)(?:\((.+)\))?$/i.exec(token);
    if (!match) {
      continue;
    }
    sources.add('tool');
    toolScopes.push({
      tool: match[1].toLowerCase(),
      ...(match[2] ? { glob: match[2].trim() } : {}),
    });
  }
  // info 无有效 scope 时沿用流式规则缺省（仅正文）
  if (sources.size === 0) {
    sources.add('text');
  }
  return { sources, toolScopes };
}

/** 解析中断模式为流式动作（never → warn；always/tool-only/prose-only → interrupt） */
function resolveAction(rule: Rule): 'warn' | 'interrupt' {
  return rule.interruptMode === 'always' ||
    rule.interruptMode === 'tool-only' ||
    rule.interruptMode === 'prose-only'
    ? 'interrupt'
    : 'warn';
}

/** 单条内置规则转换 */
function toStreamRule(rule: Rule): TtsrStreamRule {
  const { sources, toolScopes } = parseRuleScope(rule.scope);
  return {
    name: rule.name,
    ...(rule.condition ? { pattern: rule.condition } : {}),
    ...(rule.astCondition ? { astCondition: rule.astCondition } : {}),
    ...(rule.question ? { question: rule.question } : {}),
    action: resolveAction(rule),
    scope: [...sources],
    ...(toolScopes.length > 0 ? { toolScopes } : {}),
    repeat: rule.repeatMode === 'always' ? 'always' : 'once',
  };
}

/**
 * 获取内置规则对应的流式规则清单。
 * @param disabled 需剔除的规则名
 * @returns 流式规则清单
 */
export function getBuiltinStreamRules(disabled: ReadonlySet<string> = new Set()): TtsrStreamRule[] {
  const rules: TtsrStreamRule[] = [];
  for (const rule of getBuiltinRules()) {
    if (disabled.has(rule.name)) {
      continue;
    }
    const streamRule = toStreamRule(rule);
    streamRule.enabled = true;
    rules.push(streamRule);
  }
  return rules;
}
