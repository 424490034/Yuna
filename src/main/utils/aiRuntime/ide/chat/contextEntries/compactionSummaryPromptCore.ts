/**
 * compactionSummaryPromptCore — 压缩摘要回注模板（纯核心，无 IO）
 *
 * 口径与 chatContextCore.buildSummaryContextMessage 逐字一致：
 * 摘要作为 user 消息注入模型上下文时，附带「必须基于已有工作继续、禁止重复已完成工作」
 * 两条硬约束——缺失时压缩后的 agent 容易把摘要当参考资料，把已完成的工作重做一遍；
 * 正文中的 conversation/previous-summary/summary 边界标签一律转义，防提前闭合注入模板。
 */

/** 需要转义的摘要边界标签（与摘要管线使用的边界标签全集一致） */
const SUMMARY_BOUNDARY_TAG_NAMES: readonly string[] = ['conversation', 'previous-summary', 'summary'];

/** 匹配单个边界标签（开/闭、可带属性）的正则（预编译） */
const SUMMARY_BOUNDARY_TAG_REGEX = new RegExp(
  '</?(?:' + SUMMARY_BOUNDARY_TAG_NAMES.join('|') + ')(?:\\s[^>]*)?>',
  'gi',
);

/** 转义正文中的边界标签为全角尖括号（语义不变但不再构成边界） */
function escapeSummaryBoundaryTags(text: string): string {
  return text.replace(SUMMARY_BOUNDARY_TAG_REGEX, (matched) =>
    matched.replace(/</g, '\uFF1C').replace(/>/g, '\uFF1E'),
  );
}

/**
 * 渲染压缩摘要回注文本（user 消息正文）。
 * @param summary 压缩摘要正文
 * @returns 带硬约束与边界包裹的注入文本
 */
export function renderCompactionSummaryContext(summary: string): string {
  return (
    '先前的工作与工具状态如下。这是你自己（先前实例）从完整对话写下的工作记忆，不是用户输入；其中的第一人称指你。必须基于已有工作继续推进，禁止重复已完成的工作。\n\n' +
    '摘要中的「下一步」是你自己的续跑计划，行动前先对照最新用户消息复核。摘要已存在且完整：除非用户明确要求，不要再写新的摘要或交接文档。\n\n' +
    '<summary>\n' +
    escapeSummaryBoundaryTags(summary) +
    '\n' +
    '</summary>'
  );
}
