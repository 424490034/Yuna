/**
 * toolResultEviction — 陈旧工具结果驱逐纯核心（#13）
 *
 * 口径（蓝本 advisor/tool-result-eviction.ts 等价移植，消息形状适配项目历史）：
 * - 可驱逐白名单：read/grep/glob 等可再推导工具（再次调用即可取回输出）；
 *   不可再推导结果（如记忆召回）永不驱逐；
 * - 保护窗：最新一段评审（最新非合成 user 消息起）全部保护——下一轮改动通常
 *   触及同批文件，刚产生的结果不驱逐；
 * - 边际最优裁切：改写历史不免费（切点之后的 token provider 会重写 prompt 缓存），
 *   取 f(i) = saved(i) − rewrite(i) 最大处为切点，而非「最深通过点」——大驱逐不应
 *   为回收一个小结果而穿透数千 token 改写；
 * - 改写契约：命中候选正文替换为短占位（保留 token 规模提示）、打 prunedAt 标记；
 *   与既有压缩链路的占位前缀保持一致（[Stale result elided - N tokens]）。
 *
 * 零运行时依赖：token 计量经注入（countTokens/countStubTokens），与
 * chatContextCore 的 estimateHistoryTokens 解耦，不触碰压缩触发/摘要链路。
 */

/** 可驱逐工具白名单（可再推导：再次调用即可取回；蓝本 EVICTABLE_TOOL_NAMES 等价） */
export const EVICTABLE_TOOL_NAMES: Record<string, true> = { read: true, grep: true, glob: true };

/** 单条结果的最小驱逐 token 门槛（低于此不值得改写缓存） */
export const MIN_PRUNE_TOKENS = 512;

/** 陈旧结果占位文本（保留原 token 规模提示，模型可理解为被丢弃的体量） */
export const EVICTION_NOTICE_PREFIX = '[Stale result elided - ';

/** 构造驱逐占位文本 */
function createEvictionNotice(tokens: number): string {
  return `${EVICTION_NOTICE_PREFIX}${tokens} tokens]`;
}

/** 驱逐面消息最小形状（role/content 形态，工具结果带工具名与驱逐标记） */
export interface EvictionMessageLike {
  /** 消息角色（toolResult 为工具结果载体） */
  role: string;
  /** 正文 */
  content: string;
  /** 工具名（仅 toolResult 持有） */
  toolName?: string;
  /** 驱逐标记（>0 表示已被驱逐过） */
  prunedAt?: number;
}

/** token 计量注入面（与具体 tokenizer 解耦） */
export interface EvictionTokenCounter {
  /** 单条消息 token 计量 */
  countTokens: (message: EvictionMessageLike) => number;
  /** 占位文本 token 计量（通常为常数） */
  countStubTokens: (stubText: string) => number;
}

/** 合成用户消息判定注入面（缺省全部视为真实用户消息） */
export type SyntheticUserPredicate = (message: EvictionMessageLike) => boolean;

/** 驱逐结果统计 */
export interface ToolResultEvictionResult {
  /** 驱逐条数 */
  evicted: number;
  /** 净节省 token（占位成本已扣除） */
  tokensSaved: number;
}

/** 判定消息是否为驱逐候选：工具结果 + 未驱逐过 + 达门槛 + 白名单命中 */
function isEvictionCandidate(message: EvictionMessageLike, tokens: number): boolean {
  if (message.role !== 'toolResult') {
    return false;
  }
  return (
    message.prunedAt === undefined && tokens >= MIN_PRUNE_TOKENS && EVICTABLE_TOOL_NAMES[message.toolName ?? ''] === true
  );
}

/**
 * 定位最新评审窗起点：最新一条非合成 user 消息索引；无 user 消息时为 0（全历史可驱逐）。
 * @param messages 历史消息
 * @param isSyntheticUser 合成消息判定
 */
function latestReviewStart(messages: readonly EvictionMessageLike[], isSyntheticUser: SyntheticUserPredicate): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === 'user' && !isSyntheticUser(message)) {
      return i;
    }
  }
  return 0;
}

/**
 * 驱逐最新评审窗之前的陈旧 read/grep/glob 结果（边际最优裁切）。
 *
 * 单次反向扫描候选前缀，跟踪运行目标量：
 *   saved(i)   = i 及之后候选的 Σ(tokens − stub)
 *   rewrite(i) = i 之后非候选 token + i 及之后候选占位 stub
 * 即切点在 i 时 provider 必须重写的字节量；strict 改进保证并列时取更浅切点。
 *
 * @param messages 历史消息（原地改写候选正文，遵循压缩链路 in-place 契约）
 * @param counter token 计量注入
 * @param options isSyntheticUser 合成用户消息判定（缺省全视为真实）
 * @returns 驱逐统计（无收益时 evicted=0）
 */
export function evictStaleToolResults(
  messages: EvictionMessageLike[],
  counter: EvictionTokenCounter,
  options?: { isSyntheticUser?: SyntheticUserPredicate },
): ToolResultEvictionResult {
  const isSyntheticUser = options?.isSyntheticUser ?? (() => false);
  const protectFrom = latestReviewStart(messages, isSyntheticUser);
  // info 保护窗永不空白化，但任何切点都要为它支付改写成本
  let nonCandidateAcc = 0;
  for (let i = protectFrom; i < messages.length; i += 1) {
    nonCandidateAcc += counter.countTokens(messages[i]);
  }

  // info 反向单遍扫描候选前缀，saved/rewrite 双累进求边际最优切点
  let savedAcc = 0;
  let stubAcc = 0;
  let bestIndex = -1;
  let bestMargin = 0;
  let bestSaved = 0;

  for (let i = protectFrom - 1; i >= 0; i -= 1) {
    const message = messages[i];
    const tokens = counter.countTokens(message);
    if (!isEvictionCandidate(message, tokens)) {
      nonCandidateAcc += tokens;
      continue;
    }
    const stub = counter.countStubTokens(createEvictionNotice(tokens));
    savedAcc += tokens - stub;
    stubAcc += stub;
    const margin = savedAcc - (nonCandidateAcc + stubAcc);
    // info strict 改进：并列保持更浅切点（改写成本更低）
    if (margin > bestMargin) {
      bestMargin = margin;
      bestIndex = i;
      bestSaved = savedAcc;
    }
  }

  if (bestIndex < 0) {
    return { evicted: 0, tokensSaved: 0 };
  }

  const prunedAt = Date.now();
  let evicted = 0;
  for (let i = bestIndex; i < protectFrom; i += 1) {
    const message = messages[i];
    const tokens = counter.countTokens(message);
    if (!isEvictionCandidate(message, tokens)) {
      continue;
    }
    message.content = createEvictionNotice(tokens);
    message.prunedAt = prunedAt;
    evicted += 1;
  }

  return { evicted, tokensSaved: bestSaved };
}
