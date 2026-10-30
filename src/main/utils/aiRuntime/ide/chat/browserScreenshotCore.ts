// info 浏览器截图轮次附加原语：把截图虚拟路径转成末条 user 消息的图片引用（一次性、不落库）
import type { FeatureType } from '../../../nodeServer/server/ideAsync/featureEnvelope';
import type { MessageContentBlock } from '../session/sessionMessageBlocksCore';

// info 截图附件虚拟路径前缀（与 yuna 附件存储契约一致）
export const BROWSER_SCREENSHOT_PREFIX = '.yuna/ide-attachments/';

// info 截图虚拟路径长度上限（与 featureEnvelope.screenshotId 上限一致）
const SCREENSHOT_ID_MAX_CHARS = 200;

// info 参与附加的最小历史条目形状
export interface ScreenshotHistoryItem {
  // info 角色
  role: 'user' | 'assistant';
  // info 结构化内容块（优先承载图片引用）
  blocks?: MessageContentBlock[];
  // info 渲染层结构化分片（无 blocks 时回退承载）
  parts?: unknown[];
}

// info 附加参数（特性归属与本次轮次类型门控）
export interface AttachScreenshotParams {
  // info 本轮特性类型（仅 browser 生效）
  featureType?: FeatureType;
  // info 本轮截图虚拟路径（未知形状）
  screenshotId?: unknown;
  // info 通用续跑轮（瞬态注入不附加）
  continuation?: boolean;
  // info 目标续跑轮（瞬态注入不附加）
  goalContinuation?: boolean;
  // info 重启续跑转录轮（瞬态注入不附加）
  resumeTranscript?: boolean;
}

// info 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 校验并归一化浏览器截图虚拟路径
 * 仅接受 `.yuna/ide-attachments/` 下的单段文件名，拒绝子目录、反斜杠与上级引用。
 * @param value 截图标识（未知形状）
 * @returns 合法路径；非法返回 null
 */
export function normalizeBrowserScreenshotId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > SCREENSHOT_ID_MAX_CHARS) {
    return null;
  }
  if (!value.startsWith(BROWSER_SCREENSHOT_PREFIX)) {
    return null;
  }
  const remainder = value.slice(BROWSER_SCREENSHOT_PREFIX.length);
  if (!remainder) {
    return null;
  }
  if (remainder.includes('/') || remainder.includes('\\') || remainder.includes('..')) {
    return null;
  }
  return value;
}

// info 判断条目是否已包含同一截图的图片引用
function hasScreenshotRef(item: ScreenshotHistoryItem, relPath: string): boolean {
  if (Array.isArray(item.blocks)) {
    const inBlocks = item.blocks.some(
      (block) => block.type === 'image-ref' && block.relPath === relPath,
    );
    if (inBlocks) {
      return true;
    }
  }
  if (Array.isArray(item.parts)) {
    return item.parts.some(
      (part) => isRecord(part) && part.kind === 'image_ref' && part.relPath === relPath,
    );
  }
  return false;
}

/**
 * 把浏览器截图图片引用附加到最后一条 user 消息
 * blocks 优先、parts 回退；仅 browser 且非续跑轮生效；不改入参、重复调用幂等。
 * @param history 本轮历史条目（只读消费）
 * @param params 特性与轮次门控参数
 * @returns 附加后的历史副本（不生效时原样返回入参引用）
 */
export function attachScreenshotToLastUser<T extends ScreenshotHistoryItem>(
  history: readonly T[],
  params: AttachScreenshotParams,
): T[] {
  const relPath = normalizeBrowserScreenshotId(params.screenshotId);
  if (
    params.featureType !== 'browser' ||
    relPath === null ||
    params.continuation === true ||
    params.goalContinuation === true ||
    params.resumeTranscript === true
  ) {
    return history as T[];
  }

  let lastUserIndex = -1;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index]?.role === 'user') {
      lastUserIndex = index;
      break;
    }
  }
  if (lastUserIndex < 0) {
    return history as T[];
  }

  const lastUser = history[lastUserIndex];
  if (!lastUser || hasScreenshotRef(lastUser, relPath)) {
    return history as T[];
  }

  const next = [...history];
  if (Array.isArray(lastUser.blocks) && lastUser.blocks.length > 0) {
    const blocks: MessageContentBlock[] = [
      ...lastUser.blocks,
      { type: 'image-ref', relPath },
    ];
    next[lastUserIndex] = { ...lastUser, blocks };
    return next;
  }

  const parts = Array.isArray(lastUser.parts) ? lastUser.parts : [];
  next[lastUserIndex] = {
    ...lastUser,
    parts: [...parts, { kind: 'image_ref', relPath }],
  };
  return next;
}
