/**
 * 消息媒体附件核心：把工具结果中的 mediaPath/displayTargets 归一化为可渲染的展示项。
 * 纯函数无副作用：仅做字段读取、去重、类别判定与文案，不发起任何 IO。
 */

import { mediaPreviewKindFromPath } from './mediaPreview';

/** 媒体展示类别（图片内联缩略图；其余以文件芯片 + 预览入口呈现） */
export type MediaAttachmentKind = 'image' | 'audio' | 'video' | 'file';

/** 工具结果携带的媒体字段（仅透传，字段缺失即视为无媒体） */
export interface MediaAttachmentSource {
  /** 图片实际来源文件绝对路径 */
  mediaPath?: string;
  /** 结果对应的展示目标列表（工作区相对路径） */
  displayTargets?: string[];
  /** read 结果真实 contentType（存在时用于分流） */
  contentType?: string;
  /** 图片显示宽（真实字段存在时） */
  width?: number;
  /** 图片显示高（真实字段存在时） */
  height?: number;
}

/** 归一化后的单个媒体展示项 */
export interface MediaAttachmentItem {
  /** 稳定渲染键（去重后的目标路径） */
  key: string;
  /** 展示目标路径（工作区相对或外部绝对路径） */
  path: string;
  /** 展示类别 */
  kind: MediaAttachmentKind;
  /** 展示文案（取路径末段） */
  label: string;
  /** 归属根键：外部绝对路径为 ext，其余缺省主项目 */
  rootKey?: string;
  /** 图片显示宽（真实字段存在时） */
  width?: number;
  /** 图片显示高（真实字段存在时） */
  height?: number;
}

/** 单条消息最多展示的媒体项数量（防御异常长列表） */
export const MAX_MEDIA_ATTACHMENTS = 6;

/** 外部根键（绝对路径经主进程二次校验后签发） */
const EXTERNAL_ROOT_KEY = 'ext';

/** 判定是否为绝对路径（Windows 盘符/UNC 或 POSIX 根） */
export function isAbsoluteMediaPath(filePath: string): boolean {
  return /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(filePath);
}

/** 取路径末段作为展示文案（保留 `:page-N` 后缀） */
export function mediaAttachmentLabel(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/');
  return parts[parts.length - 1] || normalized;
}

/** 按扩展名判定媒体展示类别（非图片/音视频回退为文件芯片） */
export function mediaAttachmentKind(filePath: string): MediaAttachmentKind {
  return mediaPreviewKindFromPath(filePath) ?? 'file';
}

/** 读取正整数（非正/非法返回 undefined） */
function readPositiveDimension(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined;
}

/** 从嵌套图片对象读取宽高（字段缺失/非法返回 undefined） */
function readNestedDimension(value: unknown, key: 'width' | 'height'): number | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return readPositiveDimension((value as Record<string, unknown>)[key]);
}

/** 读取工具结果对象上的媒体字段（字段缺失/非法返回 undefined） */
export function readMediaAttachmentSource(value: unknown): MediaAttachmentSource | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const mediaPath =
    typeof record.mediaPath === 'string' && record.mediaPath.trim().length > 0
      ? record.mediaPath
      : undefined;
  const displayTargets = Array.isArray(record.displayTargets)
    ? record.displayTargets.filter(
        (target): target is string => typeof target === 'string' && target.trim().length > 0,
      )
    : undefined;
  if (mediaPath === undefined && (displayTargets === undefined || displayTargets.length === 0)) {
    return undefined;
  }
  // info read 结果真实 contentType：优先 camelCase，其次 snake_case
  const contentType =
    typeof record.contentType === 'string' && record.contentType.trim().length > 0
      ? record.contentType
      : typeof record.content_type === 'string' && record.content_type.trim().length > 0
        ? record.content_type
        : undefined;
  // info 图片宽高：优先顶层字段，其次嵌套 image 对象；缺失即不展示
  const width =
    readPositiveDimension(record.width) ??
    readPositiveDimension(record.imageWidth) ??
    readNestedDimension(record.image, 'width');
  const height =
    readPositiveDimension(record.height) ??
    readPositiveDimension(record.imageHeight) ??
    readNestedDimension(record.image, 'height');
  return {
    ...(mediaPath !== undefined ? { mediaPath } : {}),
    ...(displayTargets !== undefined && displayTargets.length > 0 ? { displayTargets } : {}),
    ...(contentType !== undefined ? { contentType } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}

/** 收集去重后的展示目标：优先展示目标列表，缺失时回退来源绝对路径 */
export function collectMediaTargets(source: MediaAttachmentSource | undefined): string[] {
  if (!source) {
    return [];
  }
  const rawTargets =
    source.displayTargets !== undefined && source.displayTargets.length > 0
      ? source.displayTargets
      : source.mediaPath !== undefined
        ? [source.mediaPath]
        : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const target of rawTargets) {
    const trimmed = target.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** 构建可渲染的媒体展示项列表（字段缺失或无目标返回空数组，不产生空块） */
export function buildMediaAttachmentItems(
  source: MediaAttachmentSource | undefined,
): MediaAttachmentItem[] {
  const targets = collectMediaTargets(source);
  if (targets.length === 0) {
    return [];
  }
  return targets.slice(0, MAX_MEDIA_ATTACHMENTS).map((target) => {
    const kind = mediaAttachmentKind(target);
    // info 尺寸只对图片生效；非图片或字段缺失时不写入
    const dimensions =
      kind === 'image'
        ? {
            ...(source?.width !== undefined ? { width: source.width } : {}),
            ...(source?.height !== undefined ? { height: source.height } : {}),
          }
        : {};
    return {
      key: target,
      path: target,
      kind,
      label: mediaAttachmentLabel(target),
      ...(isAbsoluteMediaPath(target) ? { rootKey: EXTERNAL_ROOT_KEY } : {}),
      ...dimensions,
    };
  });
}
