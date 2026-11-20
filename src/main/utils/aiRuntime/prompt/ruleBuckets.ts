/**
 * ruleBuckets — 规则六桶漏斗（单次遍历完成全部分流判定）。
 *
 * 每条规则按序经过（先命中先截止）：
 *   1. disabledRules 命名剔除（先于一切分桶，被禁规则不进 TTSR 也不进 rule:// 索引）
 *   2. builtin 开关 — builtinRules === false 剔除 builtin-defaults provider 规则
 *   3. agents 域 — agents globs 不匹配 agentName 的规则剔除
 *   4. TTSR — 非空 condition/astCondition/question 的规则注册到管理器（注册成功即移出静态桶）
 *   5. alwaysApply — alwaysApply === true 进恒注入桶
 *   6. rulebook — 有 description 进索引桶
 */
import { BUILTIN_DEFAULTS_PROVIDER_ID, ruleAppliesToAgent, type Rule } from './ruleTypes';

/** 分桶结果（恒注入桶 + 索引桶） */
export interface RuleBuckets {
  /** 索引桶规则（有 description；供 <domain-rules> 一行一条渲染） */
  rulebookRules: Rule[];
  /** 恒注入桶规则（alwaysApply === true；全文注入） */
  alwaysApplyRules: Rule[];
}

/** TTSR 条件规则管理器最小接口（分桶副作用承接面） */
export interface TtsrManagerLike {
  /** 注册单条条件规则；返回是否接受（接受即从静态桶移除） */
  addRule(rule: Rule): boolean;
  /** 快照整体替换：返回本快照已注册的规则名集合 */
  replaceRules(rules: readonly Rule[]): Set<string>;
}

/**
 * 创建空 TTSR 管理器（TTSR 关闭时的兜底形态）：
 * addRule 恒返回 false（不注册）、replaceRules 恒返回空集。
 * 效果：TTSR 桶恒空，condition/question 规则按原序落入 alwaysApply/rulebook 桶。
 * 正式条件匹配运行时见 ide/chat/ttsrManager（#29 已落地），本退化形态保留作关闭开关。
 */
export function createNoopTtsrManager(): TtsrManagerLike {
  return {
    addRule(): boolean {
      return false;
    },
    replaceRules(): Set<string> {
      return new Set();
    },
  };
}

/** 分桶入参 */
export interface BucketRulesOptions {
  /** 全量剔除的规则名（bundled 默认与用户规则一视同仁；条目先裁剪空白） */
  disabledRules?: readonly string[];
  /** false 时剔除全部 builtin-defaults provider 规则 */
  builtinRules?: boolean;
  /**
   * 本会话代理名（顶层会话 main，子代理为定义名）；
   * agents globs 不匹配的规则从所有桶剔除。缺省关闭域过滤（清单展示场景）。
   */
  agentName?: string;
  /** 分桶前先以本快照整体替换既有 TTSR 注册 */
  replaceTtsrRules?: boolean;
}

/**
 * 规则过滤与分桶；TTSR 注册作为分桶副作用写入 ttsrManager。
 * disabled 规则先于一切桶判定剔除：既不被 TTSR 命中，也不经 rule:// 索引外露。
 * @param rules 待分流规则全量
 * @param ttsrManager 条件规则管理器（空管理器退化见 createNoopTtsrManager）
 * @param options 分桶开关
 */
export function bucketRules(
  rules: readonly Rule[],
  ttsrManager: TtsrManagerLike,
  options: BucketRulesOptions = {},
): RuleBuckets {
  // info builtin 开关：仅显式 false 关闭
  const includeBuiltin = options.builtinRules !== false;
  // info disabled 名单：逐条裁剪空白，空串忽略
  const disabled = new Set<string>();
  for (const raw of options.disabledRules ?? []) {
    const name = raw.trim();
    if (name.length > 0) disabled.add(name);
  }

  // info 第一段漏斗：disabled / builtin / agents 域三道剔除，产出入围名单
  const includedRules: Rule[] = [];
  for (const rule of rules) {
    if (disabled.has(rule.name)) continue;
    if (!includeBuiltin && rule._source?.provider === BUILTIN_DEFAULTS_PROVIDER_ID) continue;
    if (!ruleAppliesToAgent(rule, options.agentName)) continue;
    includedRules.push(rule);
  }

  // info TTSR 快照替换：返回已注册名单，命中者不再逐条 addRule
  const replacedTtsrNames = options.replaceTtsrRules ? ttsrManager.replaceRules(includedRules) : undefined;
  const rulebookRules: Rule[] = [];
  const alwaysApplyRules: Rule[] = [];

  // info 第二段漏斗：TTSR → alwaysApply → rulebook，先命中先截止
  for (const rule of includedRules) {
    const hasTtsrCondition =
      (rule.condition && rule.condition.length > 0) ||
      (rule.astCondition && rule.astCondition.length > 0) ||
      rule.question !== undefined;
    const isTtsrRule = hasTtsrCondition ? (replacedTtsrNames?.has(rule.name) ?? ttsrManager.addRule(rule)) : false;
    if (isTtsrRule) continue;
    if (rule.alwaysApply === true) {
      alwaysApplyRules.push(rule);
      continue;
    }
    if (rule.description) {
      rulebookRules.push(rule);
    }
  }

  return { rulebookRules, alwaysApplyRules };
}
