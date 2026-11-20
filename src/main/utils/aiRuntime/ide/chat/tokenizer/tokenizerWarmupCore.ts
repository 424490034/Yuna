/**
 * tokenizerWarmupCore — 分词表启动预热纯核心：
 * 从 IDE 设置快照解析预热目标模型（纯函数可测），
 * 预热本体以短文本计数触发词表读盘 + SHA 校验 + Tokenizer 解析，
 * 把首轮流次约 1~2s 的词表加载成本移出 TTFT 关键路径。
 */
import { countTokensSync } from './tokenizerFacade';

/** 预热目标解析入参（IDE 设置快照最小面） */
export interface TokenizerWarmupSnapshot {
  /** 默认模型条目 id（缺省视为未配置模型，不预热） */
  defaultModel?: string;
}

/** 预热目标（modelId 即计量路由输入） */
export interface TokenizerWarmupTarget {
  /** 目标模型 id */
  modelId: string;
}

/**
 * 从设置快照解析预热目标：无默认模型（未配置/空白）时不预热
 * @param snapshot IDE 设置快照（可为 null/undefined）
 * @returns 预热目标；不预热时返回 null
 */
export function resolveTokenizerWarmupTarget(
  snapshot: TokenizerWarmupSnapshot | null | undefined,
): TokenizerWarmupTarget | null {
  const modelId = snapshot?.defaultModel?.trim();
  if (!modelId) {
    return null;
  }
  return { modelId };
}

/**
 * 触发目标模型的词表加载（短文本同步计数即可命中精确层）；
 * 词表缺失/模块不可用由计量门面统一降级，预热自身不抛错
 * @param target 预热目标
 */
export function warmupTokenizerTable(target: TokenizerWarmupTarget): void {
  countTokensSync({ modelId: target.modelId, texts: ['分词表启动预热'] });
}
