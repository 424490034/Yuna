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
 * 从评审文本解析 verdict（"### Verdict:" 锚定，避免摘要正文误触发；
 * 对齐 Async 全文 test 的容错：允许行首空白/引用块前缀，锚定词本身不放宽）
 * @returns approved / revision_needed / 无法识别返回 null
 */
export function parseReviewVerdict(reviewText: string): 'approved' | 'revision_needed' | null {
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*NEEDS_REVISION/im.test(reviewText)) {
    return 'revision_needed';
  }
  if (/(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*APPROVED/im.test(reviewText)) {
    return 'approved';
  }
  return null;
}
