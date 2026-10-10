/**
 * mediaLimitDeadEndCore — 媒体型载荷拒绝死路识别纯核心
 * 「图片数量/尺寸超限」类错误是 provider 硬性媒体预算：token 压缩无法提高该上限，
 * 压缩→重跑恢复链对此类错误必然无效，须跳过恢复直接终态收尾并给出可操作中文提示。
 * 匹配刻意收窄：要求媒体名词与数量/上限信号共现，避免「vision 模型名」「media type」
 * 等无关文案被误判成媒体预算拒绝（误判会把可恢复会话永久打进死路）。
 */

/** 英文媒体上限证据（媒体名词 + 数量/上限/尺寸信号共现） */
const EN_MEDIA_LIMIT_EVIDENCE_PATTERN =
  /\btoo many (?:images?|frames?|pixels?)\b|\b(?:images?|frames?|pixels?)\s*(?:count|limit)\b|\blimit of \d+\s*(?:images?|frames?|pixels?)\b|\bmaximum(?: of \d+)? (?:images?|frames?|pixels?)\b|\b(?:number|count) of (?:images?|frames?|pixels?)\b|\b(?:images?|frames?|pixels?)\b.{0,20}\bexceeds?\b.{0,20}\bmaximum\b|\b(?:images?|frames?) (?:is |are )?too large\b|\b(?:images?|frames?) dimensions?\b.{0,30}\bexceeds?\b.{0,30}\b(?:pixels?|\d+)\b/i;

/** 中文媒体上限证据（图片数量上限/图片过多/尺寸超限/最多 N 张等国内 provider 常见文案） */
const CN_MEDIA_LIMIT_EVIDENCE_PATTERN =
  /图片[^\n]{0,20}(?:数量)?(?:超过|超出|上限|过多|最多)|(?:图像|图片)[^\n]{0,10}尺寸[^\n]{0,20}(?:超过|超出|过大)|(?:最多|上限)[^\n]{0,10}\d+\s*[张个帧]|图像[^\n]{0,10}过大|(?:图片|图像)[^\n]{0,10}(?:太大|过大)/;

/** 沿 cause 链收集错误文本（与溢出判定同链路口径，Set 防环） */
function collectErrorTexts(error: unknown): string[] {
  const texts: string[] = [];
  const seen = new Set<object>();
  let link: unknown = error;
  while (link !== undefined && link !== null) {
    if (typeof link !== 'object') {
      if (typeof link === 'string') {
        texts.push(link);
      }
      break;
    }
    if (seen.has(link)) break;
    seen.add(link);
    const candidate = link as { message?: unknown; cause?: unknown };
    if (typeof candidate.message === 'string') {
      texts.push(candidate.message);
    }
    link = candidate.cause;
  }
  return texts;
}

/**
 * 判定错误是否携带媒体限制死路证据（逐层 cause 链检查）
 * @param error 原始错误（Error / 字符串 / 未知形态均可）
 */
export function isMediaLimitPayloadRejection(error: unknown): boolean {
  for (const text of collectErrorTexts(error)) {
    if (EN_MEDIA_LIMIT_EVIDENCE_PATTERN.test(text) || CN_MEDIA_LIMIT_EVIDENCE_PATTERN.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * 构造媒体死路的用户可见中文提示（说明原因与可操作出路）
 * @param modelId 模型标识（提示中指明受限对象；可空）
 */
export function describeMediaLimitDeadEndMessage(modelId?: string): string {
  const scope = modelId ? `当前模型（${modelId}）` : '当前模型';
  return (
    `请求被 ${scope} 的媒体限制拒绝（图片数量或尺寸超过上限）。` +
    '该限制无法通过压缩上下文恢复，请减少本轮对话中的图片数量或尺寸后重发，或更换支持更多图片的模型。'
  );
}
