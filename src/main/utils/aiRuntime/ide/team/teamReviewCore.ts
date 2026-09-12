/**
 * teamReviewCore — 团队评审纯核心（洋葱圈 Core 层）
 * verdict 驱动修订循环（评审 verdict 决定通过或回流修订）。
 */

/**
 * 从评审文本提取修订反馈（剥离 verdict 行，保留摘要正文）
 * @param reviewText 评审全文（含 "verdict:" 或 "### Verdict:" 结论行）
 */
export function extractRevisionFeedback(reviewText: string): string {
  return reviewText
    .split(/\r?\n/)
    .filter((line) => !/^\s*(?:#+\s*)?verdict\s*:/i.test(line))
    .join('\n')
    .trim();
}

/**
 * 从评审文本解析 verdict：
 * 1. "### Verdict:" 锚定（允许行首空白/引用前缀，避免摘要正文误触发）；
 * 2. 锚定未命中时全文宽松兜底（对齐 Async 全文 test：wrap-up 收尾/正文句中 Verdict 也能命中，
 *    防止「模型明确要求返工但格式行丢失」被静默判 approved）
 * @returns approved / revision_needed / 两级均未命中返回 null（走 failedCount 兜底）
 */
export function parseReviewVerdict(reviewText: string): 'approved' | 'revision_needed' | null {
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*NEEDS_REVISION/im.test(reviewText)) {
    return 'revision_needed';
  }
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*APPROVED/im.test(reviewText)) {
    return 'approved';
  }
  // info 锚定未命中：全文宽松兜底（与 Async 全文 test 同面）
  if (/NEEDS_REVISION/i.test(reviewText)) {
    return 'revision_needed';
  }
  if (/APPROVED/i.test(reviewText)) {
    return 'approved';
  }
  return null;
}
