/**
 * replayImageBudgetCore — 历史外置图片回放预算预扫描纯核心（洋葱圈 Core 层）
 *
 * 回放前先以无 IO 占位形态构建基线消息，按 provider 预算身份统计请求体基线字节
 * 与既有图片占用，再从最新向最旧按声明大小筛选可恢复的外置图片引用；
 * 第二阶段仅对选中引用读盘，并按实际载荷复核单图/请求体/条数预算，超限或缺失时
 * 回退为带路径的文本占位，保证出站预算钳制不二次剔图、条目一致性可比对。
 */

import {
  REQUEST_ENVELOPE_BYTES,
  reachesBudgetedHost,
  resolveImageCountBudget,
  resolveInlineImageByteBudget,
  resolveRequestBodyByteLimit,
  type ProviderImageBudgetIdentity,
} from '../../core/providerImageBudgetCore';
import {
  listAllImageBlocks,
  type ImageBudgetMessageLike,
} from '../../core/providerImageBudgetClampCore';
import { resolveImageLimitAxes } from '../../compat/providerRequestLimitAxesCore';

/** 外置引用路径提取（与产物引用格式一致：括号前为相对产物路径） */
const EXTERNALIZED_REF_PATH_RE = /^\[图片已外置:\s*([^\s（(]+)/;

/**
 * 默认回放外置图片数量上限：仅恢复最新少量截图，更早引用保持带路径文本占位。
 * 图片历史逐轮累积会让请求体随步数线性膨胀并显著拉高首包耗时，按数量
 * 窗口保留最近上下文（最新两张）兼顾前后对比与响应速度，旧图仍可按引用路径回读。
 */
export const DEFAULT_REPLAY_EXTERNALIZED_IMAGE_LIMIT = 2;

/** 外置引用声明字节数提取（引用尾部「（N 字节）」） */
const EXTERNALIZED_REF_DECLARED_BYTES_RE = /[（(]\s*(\d+)\s*字节\s*[）)]\s*\]?\s*$/;

/** 外置图片回放预算单条预留估算（原始字节 + 请求体 base64 预留 + 结构差额） */
export interface ReplayImageReservation {
  /** 声明原始编码字节数（单图原始字节预算判定口径） */
  rawBytes: number;
  /** 声明大小换算的 base64 载荷字节数（请求体字节预算口径） */
  base64Bytes: number;
  /** 计入请求体预算的总预留（含 media 块与文本占位的结构差额） */
  reservedBytes: number;
}

/** 历史外置图片回放预算计划（预扫描结果，供第二阶段逐条校验） */
export interface ReplayImageBudgetPlan {
  /** 预算选中的 ref 出现下标集合（按出现顺序编号，最新优先入选） */
  selected: ReadonlySet<number>;
  /** 基线既有图片块数（用户图片与工具结果内联图片） */
  existingImageCount: number;
  /** 条数预算 */
  countBudget: number;
  /** 请求体可容纳图片总字节（含既有图片，扣除外壳预留与非图片字节） */
  imageRoomBytes: number;
  /** 既有图片占用字节 */
  existingInlineBytes: number;
  /** 新增外置图片可用字节（扣除既有图片占用） */
  availableBytes: number;
  /** 新增外置图片可用条数（扣除既有图片数） */
  availableCount: number;
  /** 选中引用预留字节合计 */
  selectedBytes: number;
}

/** 实际恢复图片载荷探针（解码前 base64 长度与解码后字节数） */
export interface ReplayImagePayloadProbe {
  /** base64 载荷长度（data.length） */
  dataLength: number;
  /** 解码后原始字节数 */
  decodedBytes: number;
}

/** 第二阶段预算守卫：仅放行预扫描选中且实际载荷仍满足预算的 occurrence */
export interface ReplayImageBudgetGuard {
  /**
   * 尝试消费一次图片预算
   * @param occurrenceIndex ref 出现下标
   * @param ref 外置引用文本
   * @param probe 实际载荷探针
   * @returns 允许恢复为 media 块时返回 true，否则返回 false（回退文本占位）
   */
  tryAccept(occurrenceIndex: number, ref: string, probe: ReplayImagePayloadProbe): boolean;
}

/** 解析外置引用声明的原始字节数（缺失/非法返回 null） */
export function parseExternalizedImageDeclaredBytes(ref: string): number | null {
  if (typeof ref !== 'string') {
    return null;
  }
  const trimmed = ref.trim();
  if (!trimmed.startsWith('[图片已外置:')) {
    return null;
  }
  const match = EXTERNALIZED_REF_DECLARED_BYTES_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

/** 由外置引用路径推断图片 MIME 类型（与产物回放解析同口径） */
function replayImageMediaType(ref: string): string {
  const path = EXTERNALIZED_REF_PATH_RE.exec(ref.trim())?.[1]?.toLowerCase() ?? '';
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

/**
 * 估算单条外置引用的预算预留：声明原始字节用于单图原始字节预算，
 * 同时换算 base64 计入请求体预留，另加 media 块相对文本占位的结构净增量
 * （占位更长时按 0 计）。
 */
export function estimateReplayImageReservation(ref: string): ReplayImageReservation | null {
  const rawBytes = parseExternalizedImageDeclaredBytes(ref);
  if (rawBytes === null) {
    return null;
  }
  const base64Bytes = Math.ceil(rawBytes / 3) * 4;
  if (base64Bytes <= 0) {
    return null;
  }
  const mediaType = replayImageMediaType(ref);
  const mediaBlockBytes = Buffer.byteLength(
    JSON.stringify({ type: 'media', data: '', mediaType }),
    'utf8',
  );
  const placeholderBlockBytes = Buffer.byteLength(
    JSON.stringify({ type: 'text', text: ref.trim() }),
    'utf8',
  );
  const overheadDelta = Math.max(0, mediaBlockBytes - placeholderBlockBytes);
  return { rawBytes, base64Bytes, reservedBytes: base64Bytes + overheadDelta };
}

/**
 * 预扫描外置图片回放预算：以无 IO 基线消息统计既有占用，
 * 从最新向最旧按声明大小累计请求体字节、单图字节、单图载荷与条数预算。
 */
export function planReplayImageBudget(input: {
  identity: ProviderImageBudgetIdentity;
  baselineMessages: readonly ImageBudgetMessageLike[];
  refs: readonly string[];
  /** 外置图片回放数量上限（缺省保留最新两张，旧图保持文本占位） */
  maxExternalizedImages?: number;
}): ReplayImageBudgetPlan {
  const { identity, baselineMessages, refs } = input;
  const maxExternalizedImages = Math.max(
    0,
    Math.floor(input.maxExternalizedImages ?? DEFAULT_REPLAY_EXTERNALIZED_IMAGE_LIMIT),
  );
  const { blocks, unsentAssistantBytes } = listAllImageBlocks(baselineMessages);
  const existingImageCount = blocks.length;
  const existingInlineBytes = blocks.reduce((sum, block) => sum + block.bytes, 0);
  const bodyLimit = resolveRequestBodyByteLimit(identity);
  const totalBytes = Buffer.byteLength(JSON.stringify(baselineMessages), 'utf8');
  // info 基线非图片字节 = 请求体总字节 - 既有图片字节 - assistant 未发送图片字节
  const baselineNonImageBytes = Math.max(
    0,
    totalBytes - existingInlineBytes - unsentAssistantBytes,
  );
  const imageRoomBytes = Math.max(
    0,
    bodyLimit - REQUEST_ENVELOPE_BYTES - baselineNonImageBytes,
  );
  const availableBytes = Math.max(0, imageRoomBytes - existingInlineBytes);
  const countBudget = resolveImageCountBudget(identity, reachesBudgetedHost(identity));
  const availableCount = Math.max(0, countBudget - existingImageCount);
  const inlineImageByteBudget = resolveInlineImageByteBudget(identity);
  const maxImagePayloadBytes = resolveImageLimitAxes(identity).maxImagePayloadBytes;
  const selected = new Set<number>();
  let remainingBytes = availableBytes;
  let remainingCount = availableCount;
  let selectedBytes = 0;
  let selectedExternalized = 0;
  for (let i = refs.length - 1; i >= 0; i -= 1) {
    if (remainingCount <= 0 || selectedExternalized >= maxExternalizedImages) {
      break;
    }
    const reservation = estimateReplayImageReservation(refs[i]);
    if (!reservation) {
      continue;
    }
    if (reservation.rawBytes > inlineImageByteBudget) {
      continue;
    }
    if (maxImagePayloadBytes !== undefined && reservation.rawBytes > maxImagePayloadBytes) {
      continue;
    }
    if (reservation.reservedBytes > remainingBytes) {
      continue;
    }
    selected.add(i);
    selectedExternalized += 1;
    remainingBytes -= reservation.reservedBytes;
    remainingCount -= 1;
    selectedBytes += reservation.reservedBytes;
  }
  return {
    selected,
    existingImageCount,
    countBudget,
    imageRoomBytes,
    existingInlineBytes,
    availableBytes,
    availableCount,
    selectedBytes,
  };
}

/**
 * 创建第二阶段回放预算守卫：按预扫描剩余额度逐个校验实际载荷，
 * 校验实际 base64 长度、解码字节数、单图限额、剩余字节与剩余条数。
 */
export function createReplayImageBudgetGuard(
  identity: ProviderImageBudgetIdentity,
  plan: ReplayImageBudgetPlan,
): ReplayImageBudgetGuard {
  const inlineImageByteBudget = resolveInlineImageByteBudget(identity);
  const maxImagePayloadBytes = resolveImageLimitAxes(identity).maxImagePayloadBytes;
  const acceptedOccurrences = new Set<number>();
  let remainingCount = plan.availableCount;
  let remainingBytes = plan.availableBytes;
  return {
    tryAccept(occurrenceIndex, ref, probe) {
      if (!plan.selected.has(occurrenceIndex) || acceptedOccurrences.has(occurrenceIndex)) {
        return false;
      }
      if (
        !Number.isFinite(probe.dataLength) ||
        probe.dataLength <= 0 ||
        !Number.isFinite(probe.decodedBytes) ||
        probe.decodedBytes <= 0
      ) {
        return false;
      }
      if (remainingCount <= 0) {
        return false;
      }
      const reservation = estimateReplayImageReservation(ref);
      if (!reservation) {
        return false;
      }
      // info 实际 base64 不得超过声明大小（产物文件被改写增长时保守放弃恢复）
      if (probe.dataLength > reservation.base64Bytes) {
        return false;
      }
      // info 单图原始字节预算按解码后真实字节判定；请求体预算另以 base64 预留计量
      if (probe.decodedBytes > inlineImageByteBudget) {
        return false;
      }
      if (maxImagePayloadBytes !== undefined && probe.decodedBytes > maxImagePayloadBytes) {
        return false;
      }
      if (reservation.reservedBytes > remainingBytes) {
        return false;
      }
      acceptedOccurrences.add(occurrenceIndex);
      remainingCount -= 1;
      remainingBytes -= reservation.reservedBytes;
      return true;
    },
  };
}
