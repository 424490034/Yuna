/**
 * branchSummaryPromptCore — 分支返回摘要的纯文本拼接与注入包裹（无 IO）
 *
 * 口径：
 * - 生成期：在 LLM 摘要正文前追加来源说明，指明内容来自另一条已离开的对话分支；
 * - 注入期：把存库摘要包裹为 `<summary>` 边界文本，并转义正文中伪造的边界标签，
 *   防止摘要里的 `</summary>` 提前闭合注入模板让后续内容逃出摘要区。
 */

/** 生成期摘要前缀：说明另开过对话分支后又返回，正文为探索摘要 */
export const BRANCH_SUMMARY_PREAMBLE =
  'User explored another conversation branch, then returned here.\nExploration summary:\n';

/** 注入期摘要正文的边界标签 */
const BRANCH_SUMMARY_TAG = 'summary';

/** 匹配 summary 边界标签（开/闭、可带属性）的正则（预编译） */
const BRANCH_SUMMARY_TAG_REGEX = /<\/?summary(?:\s[^>]*)?>/gi;

/**
 * 转义正文中伪造的 summary 边界标签：
 * 改写为全角尖括号，语义不变但不再构成边界。
 * @param text 待转义正文
 * @returns 转义后正文
 */
function escapeBranchSummaryTags(text: string): string {
  return text.replace(BRANCH_SUMMARY_TAG_REGEX, (matched) =>
    matched.replace(/</g, '\uFF1C').replace(/>/g, '\uFF1E'),
  );
}

/**
 * 在生成的摘要正文前追加来源说明。
 * 正文为空时返回空串（由调用方决定空摘要兜底文案）；已是前缀开头时不重复追加。
 * @param summary 摘要正文
 * @returns 带前缀的摘要正文
 */
export function prependBranchSummaryPreamble(summary: string): string {
  const trimmed = summary.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.startsWith(BRANCH_SUMMARY_PREAMBLE.trim())) {
    return summary;
  }
  return `${BRANCH_SUMMARY_PREAMBLE}${summary}`;
}

/**
 * 把分支摘要渲染为注入模型上下文的 user 文本（分支返回摘要边界包裹）。
 * @param summary 存库分支摘要正文
 * @returns 注入文本
 */
export function renderBranchSummaryContext(summary: string): string {
  return [
    'Branch-return summary:',
    '',
    `<${BRANCH_SUMMARY_TAG}>`,
    escapeBranchSummaryTags(summary),
    `</${BRANCH_SUMMARY_TAG}>`,
  ].join('\n');
}
