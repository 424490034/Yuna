/**
 * advisorEvictionCore — 审阅输入大工具结果驱逐的纯核（无 IO）。
 *
 * transcript 按空行分块；识别工具结果块（tool:/tool result:/toolResult: 前缀）
 * 且字节达门槛者，在总字节超预算时按块从大到小驱逐（保留头尾 + 可追溯标记），
 * 直到预算内。非工具块不驱逐（超预算兜底由有界装配负责）。
 */
import { ADVISOR_INPUT_MAX_BYTES, sliceUtf8Head, sliceUtf8Tail } from './advisorCore';

/** 可驱逐块最小字节门槛（小块不值得驱逐） */
export const ADVISOR_EVICT_MIN_BLOCK_BYTES = 2048;

/** 驱逐后每块保留的头/尾字节数 */
export const ADVISOR_EVICT_KEEP_BYTES = 256;

/** 工具结果块识别（块首行 tool:/tool result:/toolResult: 等前缀） */
const TOOL_BLOCK_RE = /^\s*(?:tool(?:[\s_-]?result)?|toolresult)\s*[:：]/i;

/** 单条驱逐记录（可追溯） */
export interface AdvisorEvictedEntry {
  /** 被驱逐块在原分块序列中的下标 */
  index: number;
  /** 被驱逐块原始字节数 */
  originalBytes: number;
  /** 注入的驱逐标记文本 */
  marker: string;
}

/** 驱逐结果 */
export interface AdvisorEvictionResult {
  /** 驱逐后的 transcript */
  transcript: string;
  /** 驱逐记录（按驱逐顺序，从大到小） */
  evicted: AdvisorEvictedEntry[];
}

/** 构建驱逐标记文本（注入原位置，供追溯） */
function buildEvictionMarker(originalBytes: number): string {
  return `…[工具结果已驱逐: 原 ${originalBytes} 字节, 保留头尾]…`;
}

/**
 * 执行驱逐：超预算时按块从大到小裁剪工具结果块，返回驱逐后文本与驱逐记录。
 * @param transcript 审阅输入文本
 * @param budgetBytes 字节预算（缺省与审阅输入上限一致）
 */
export function evictAdvisorToolResults(
  transcript: string,
  budgetBytes: number = ADVISOR_INPUT_MAX_BYTES,
): AdvisorEvictionResult {
  const text = transcript ?? '';
  const blocks = text.split('\n\n');
  const byteLengths = blocks.map((block) => Buffer.byteLength(block, 'utf8'));
  // 总字节数 = 块字节和 + 分隔符（\n\n × 块数-1）
  let totalBytes = byteLengths.reduce((sum, bytes) => sum + bytes, 0) + Math.max(0, blocks.length - 1) * 2;
  // 候选块：工具结果块且字节达门槛，按字节从大到小排序
  const candidates = blocks
    .map((block, index) => ({ block, index, bytes: byteLengths[index] ?? 0 }))
    .filter((item) => item.bytes >= ADVISOR_EVICT_MIN_BLOCK_BYTES && TOOL_BLOCK_RE.test(item.block))
    .sort((a, b) => b.bytes - a.bytes);
  const evicted: AdvisorEvictedEntry[] = [];
  for (const candidate of candidates) {
    // 已在预算内：停止驱逐
    if (totalBytes <= budgetBytes) {
      break;
    }
    // 保留头尾 + 标记替换原块
    const marker = buildEvictionMarker(candidate.bytes);
    const kept = `${sliceUtf8Head(candidate.block, ADVISOR_EVICT_KEEP_BYTES)}\n${marker}\n${sliceUtf8Tail(candidate.block, ADVISOR_EVICT_KEEP_BYTES)}`;
    const keptBytes = Buffer.byteLength(kept, 'utf8');
    blocks[candidate.index] = kept;
    totalBytes -= candidate.bytes - keptBytes;
    evicted.push({ index: candidate.index, originalBytes: candidate.bytes, marker });
  }
  return { transcript: blocks.join('\n\n'), evicted };
}
