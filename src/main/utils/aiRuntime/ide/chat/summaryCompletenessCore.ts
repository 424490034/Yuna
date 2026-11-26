/**
 * summaryCompletenessCore — 摘要输出完成度守卫核心。
 *
 * 摘要与交接共用同一判定：模型输出因长度上限结束（finishReason=length）时，
 * 正文可能缺失后半段，不能作为完整上下文落库或注入；空正文同样视为无产物。
 */

/** 摘要产物判定入参 */
export interface SummaryTextInput {
  /** 模型结束原因（网关归一后的 finishReason） */
  finishReason?: string;
  /** 已从输出块提取的正文 */
  text: string;
  /** 产物标签（用于失败说明） */
  label: string;
}

/** 摘要产物判定结论 */
export type SummaryTextOutcome =
  | { ok: true; text: string }
  | { ok: false; reason: 'truncated' | 'empty'; message: string };

/**
 * 判定摘要正文是否可用（纯函数）：
 * 长度上限截断一律拒绝，避免半截摘要被当成完整上下文；
 * 非空正文通过，空白正文判为空产物。
 */
export function resolveSummaryText(input: SummaryTextInput): SummaryTextOutcome {
  if (input.finishReason === 'length') {
    return {
      ok: false,
      reason: 'truncated',
      message: `${input.label}失败：模型输出因长度上限截断（finishReason: length），产物不可用`,
    };
  }
  // info 去除首尾空白后判定空产物
  const text = input.text.trim();
  if (!text) {
    return {
      ok: false,
      reason: 'empty',
      message: `${input.label}失败：模型未返回正文`,
    };
  }
  return { ok: true, text };
}

/** 摘要锚点候选上限（防止把普通文本误收集成锚点清单） */
const SUMMARY_ANCHOR_LIMIT = 20;

/** 单个锚点最大长度 */
const SUMMARY_ANCHOR_MAX_CHARS = 40;

/** 用户显式要求记住的短语（记住/口令/关键词等冒号后的词） */
const SUMMARY_ANCHOR_PATTERNS: readonly RegExp[] = [
  /(?:记住|记下|保留|别忘)[^。\n]{0,24}?[:：]\s*([^\s，。；;、\n]+)/gu,
  /(?:口令|关键词|关键字|标记|暗号|编号|代号|token)[^。\n]{0,12}?[:：]\s*([^\s，。；;、\n]+)/giu,
];

/** 摘要锚点来源消息（仅使用用户消息中的显式记忆指令） */
export interface SummaryAnchorMessage {
  /** 消息角色 */
  role: string;
  /** 消息文本 */
  content: string;
}

/**
 * 从用户消息中收集显式要求记住的锚点。
 *
 * @param messages 参与压缩的消息
 * @returns 去重后的锚点列表
 */
export function collectSummaryAnchors(
  messages: readonly SummaryAnchorMessage[],
): string[] {
  // 锚点集合（按首次出现顺序）
  const anchors: string[] = [];
  // 已收录锚点（去重）
  const seen = new Set<string>();
  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }
    for (const pattern of SUMMARY_ANCHOR_PATTERNS) {
      pattern.lastIndex = 0;
      for (const match of message.content.matchAll(pattern)) {
        // 候选锚点文本
        const value = (match[1] ?? '').trim();
        if (
          value.length === 0 ||
          value.length > SUMMARY_ANCHOR_MAX_CHARS ||
          seen.has(value)
        ) {
          continue;
        }
        seen.add(value);
        anchors.push(value);
        if (anchors.length >= SUMMARY_ANCHOR_LIMIT) {
          return anchors;
        }
      }
    }
  }
  return anchors;
}

/**
 * 把源消息中缺失的显式锚点补进摘要，避免压缩误删口令/编号/专名。
 *
 * @param summary 模型生成的摘要
 * @param messages 参与压缩的消息
 * @returns 补齐锚点后的摘要
 */
export function preserveSummaryAnchors(
  summary: string,
  messages: readonly SummaryAnchorMessage[],
): string {
  // 摘要去空白后用于包含性判断
  const normalizedSummary = summary.replace(/\s/g, '');
  // 摘要中缺失的锚点
  const missing = collectSummaryAnchors(messages).filter(
    (anchor) => !normalizedSummary.includes(anchor.replace(/\s/g, '')),
  );
  if (missing.length === 0) {
    return summary;
  }
  // 锚点补录行（跟随既有「关键上下文」段落或新建该段）
  const anchorLine = `- 用户明确要求记住：${missing.join('、')}`;
  // 已有「关键上下文」标题时插入到标题后
  if (/^##\s*关键上下文\s*$/mu.test(summary)) {
    return summary.replace(/^(##\s*关键上下文\s*)$/mu, `$1\n${anchorLine}`);
  }
  return `${summary}\n\n## 关键上下文\n${anchorLine}`;
}
