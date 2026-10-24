/**
 * 思考块核心模块 — provider 原生 reasoning 的落库形态、校验与预算
 *
 * 思考块仅用于跨请求回传（thinking 模式要求历史 assistant 消息回传 reasoning），
 * 不参与正文渲染、不进入可读轨迹与压缩摘要。
 */

/**
 * 思考块，provider 原生 reasoning 原文，按助手响应分组：
 * - text：provider 返回的思考原文
 * - signature：provider 侧签名（Anthropic thinking block 回传必需；OpenAI 兼容形态无此字段）
 * - redactedData：provider 分类器脱敏的思考密文（有值时 text 为空串，回放为 redacted_thinking）
 * - model：签名/密文的签发模型 id（跨模型回放时发送前据此剔除，防签名失配 400）
 * - step：所属助手响应序号（与 text/tool part 的 step 保持一致；缺失视为 0）
 */
export type AgentAssistantReasoningBlock = {
  /** provider 返回的思考原文 */
  text: string;
  /** provider 侧签名（Anthropic thinking block 回传必需；OpenAI 兼容形态无此字段） */
  signature?: string;
  /** provider 分类器脱敏的思考密文（Anthropic redacted_thinking；有值时 text 为空串） */
  redactedData?: string;
  /** 签名/密文的签发模型 id（仅承载签名或密文的块有值） */
  model?: string;
  /**
   * 所属助手响应序号（与 text/tool part 的 step 保持一致；缺失视为 0）。
   * 回放时同 step 的思考块整体置于该响应正文之前。
   */
  step?: number;
};

/** 单个思考块校验（可选字段；畸形返回 false） */
function isValidReasoningBlock(item: unknown): item is AgentAssistantReasoningBlock {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return false;
  }
  const block = item as Record<string, unknown>;
  if (typeof block.text !== 'string') {
    return false;
  }
  if (block.signature !== undefined && typeof block.signature !== 'string') {
    return false;
  }
  if (block.redactedData !== undefined && typeof block.redactedData !== 'string') {
    return false;
  }
  if (block.model !== undefined && typeof block.model !== 'string') {
    return false;
  }
  if (block.step !== undefined && typeof block.step !== 'number') {
    return false;
  }
  return true;
}

/** 思考块数组校验（可选字段；畸形返回 false） */
export function isValidReasoningBlocks(
  value: unknown,
): value is AgentAssistantReasoningBlock[] {
  if (!Array.isArray(value)) {
    return false;
  }
  for (const item of value) {
    if (!isValidReasoningBlock(item)) {
      return false;
    }
  }
  return true;
}

/**
 * 畸形思考块急救：逐条过滤，只保留合法块；无任何合法块返回 undefined（调用方删除该键）。
 * info 单条畸形不连坐整个载荷（正文/工具/待办照常保留），避免坏思考数据毁掉会话历史
 */
export function salvageReasoningBlocks(value: unknown): AgentAssistantReasoningBlock[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const kept = value.filter(isValidReasoningBlock);
  return kept.length > 0 ? kept : undefined;
}

/** 单个思考块字符上限（超出截断正文并丢弃签名：签名覆盖原文，截断后必然失配） */
export const REASONING_BLOCK_MAX_CHARS = 16_000;

/** 签名/密文槽字符上限（Responses 思考密文可达数十 KB；超限丢槽保正文——回放端跳过无槽思考块而非报错） */
export const REASONING_SIGNATURE_MAX_CHARS = 64_000;

/** 单轮落库思考块总字符上限（超出从最旧的无工具轮次开始整块丢弃） */
export const REASONING_TOTAL_MAX_CHARS = 64_000;

/**
 * 思考块落库预算：思考内容会随轮次无限增长，需设上限避免落库载荷与后续请求体膨胀
 * info 含工具调用的轮次必须原样保留（provider 要求工具块前置思考块，且签名覆盖原文不可改动）；
 * info 其余轮次可裁剪：截断正文后必须丢弃签名，否则会带着失配签名回传导致 provider 拒绝
 */
export function budgetReasoningBlocks(
  blocks: AgentAssistantReasoningBlock[],
  toolSteps: Set<number | undefined>,
): AgentAssistantReasoningBlock[] {
  if (blocks.length === 0) {
    return blocks;
  }
  // info 逐块限长：超限块截断正文并丢弃签名（无签名思考块会被 provider 侧跳过，不会造成非法请求）；
  // info 签名槽超限（如 Responses 思考密文）同样丢槽保正文，防落库载荷被单槽撑爆
  const capped = blocks.map((block) => {
    let next = block;
    if (next.text.length > REASONING_BLOCK_MAX_CHARS && !toolSteps.has(next.step)) {
      next = {
        ...next,
        text: next.text.slice(0, REASONING_BLOCK_MAX_CHARS),
        signature: undefined,
      };
    }
    if (next.signature !== undefined && next.signature.length > REASONING_SIGNATURE_MAX_CHARS) {
      next = { ...next, signature: undefined };
    }
    return next;
  });
  const totalOf = (list: AgentAssistantReasoningBlock[]): number =>
    list.reduce((sum, block) => sum + block.text.length, 0);
  if (totalOf(capped) <= REASONING_TOTAL_MAX_CHARS) {
    return capped;
  }
  // info 总量超限：保留最新的无工具轮次思考块（工具轮次原样保留，其签名不可动）
  const kept: AgentAssistantReasoningBlock[] = [];
  let total = 0;
  for (let i = capped.length - 1; i >= 0; i -= 1) {
    const block = capped[i];
    if (block.step !== undefined && toolSteps.has(block.step)) {
      kept.unshift(block);
      total += block.text.length;
      continue;
    }
    // info 超限的无工具块仅跳过自身：退出循环会连坐丢弃更旧的工具轮块，
    // info 违反「工具轮次原样保留」不变量，且令轮内已发送前缀与跨轮回放前缀分叉（缓存持续 miss）
    if (total + block.text.length > REASONING_TOTAL_MAX_CHARS) {
      continue;
    }
    kept.unshift(block);
    total += block.text.length;
  }
  return kept;
}
