/**
 * 思考内容回放
 *
 * 口径：
 * - 完整思考块原样回放（保留签名）；
 * - 截断的思考块（无结尾 / 无签名 / 长度不符）**丢弃**，避免触发 provider 400；
 * - 丢弃行为可观测（返回丢弃计数与原因）。
 */

/** 思考块 */
export interface ThinkingBlock {
  /** 思考正文 */
  text?: string;
  /** 签名块 */
  signature?: string;
  /** 是否被截断（上游标记） */
  truncated?: boolean;
}

/** 回放结论 */
export interface ThinkingReplayResult {
  /** 可回放的思考块 */
  replayable: ThinkingBlock[];
  /** 被丢弃的思考块数 */
  droppedCount: number;
  /** 丢弃原因（去重） */
  reasons: string[];
}

/**
 * 规划思考内容回放
 *
 * @param blocks 思考块序列
 * @param options 选项（是否要求签名）
 * @returns 回放结论
 */
export function planThinkingReplay(
  blocks: readonly ThinkingBlock[],
  options?: { requireSignature?: boolean },
): ThinkingReplayResult {
  const requireSignature = options?.requireSignature !== false;
  const replayable: ThinkingBlock[] = [];
  const reasons = new Set<string>();
  let droppedCount = 0;

  for (const block of blocks) {
    if (block.truncated === true) {
      droppedCount += 1;
      reasons.add('truncated');
      continue;
    }
    const text = block.text ?? '';
    if (!text.trim()) {
      droppedCount += 1;
      reasons.add('empty');
      continue;
    }
    if (requireSignature && !block.signature) {
      droppedCount += 1;
      reasons.add('missing-signature');
      continue;
    }
    replayable.push(block);
  }

  return { replayable, droppedCount, reasons: [...reasons] };
}

/**
 * 判定思考块是否可原样回放
 *
 * @param block 思考块
 * @param options 选项
 * @returns 是否可回放
 */
export function isReplayableThinking(
  block: ThinkingBlock,
  options?: { requireSignature?: boolean },
): boolean {
  return planThinkingReplay([block], options).replayable.length === 1;
}
