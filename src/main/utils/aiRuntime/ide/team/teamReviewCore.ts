/**
 * teamReviewCore — 团队评审纯核心（洋葱圈 Core 层）
 * verdict 驱动修订循环（评审 verdict 决定通过或回流修订）。
 */

/**
 * 从评审文本提取修订反馈（剥离 verdict 行，保留摘要正文）
 * @param reviewText 评审全文（第一行为 verdict: approved|revision_needed）
 */
export function extractRevisionFeedback(reviewText: string): string {
  return reviewText
    .split(/\r?\n/)
    .filter((line) => !/^\s*verdict\s*:/i.test(line))
    .join('\n')
    .trim();
}

/** 从评审文本解析 verdict（approved / revision_needed / 未知返回 null） */
export function parseReviewVerdict(reviewText: string): 'approved' | 'revision_needed' | null {
  if (/revision_needed/i.test(reviewText)) {
    return 'revision_needed';
  }
  if (/approved/i.test(reviewText)) {
    return 'approved';
  }
  return null;
}
