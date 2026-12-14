/**
 * 用户气泡媒体条：把已发送消息中的图片/音频/视频文件从文本 chip 中取出，
 * 图片以紧凑芯片呈现（点击在右侧预览，不在气泡上方展开大图占位）；
 * 音视频仍按内联播放器呈现。无媒体段时整块不渲染；宿主缺失时芯片不可点，不抛错。
 */

import { useMemo } from 'react';
import type { ComposerSegment } from '../../utils/composerSegments';
import {
  buildMediaAttachmentItems,
  mediaAttachmentKind,
  type MediaAttachmentItem,
} from '../../utils/mediaAttachmentCore';
import { useOptionalMediaPreviewToken } from '../../hooks/useOptionalMediaPreviewToken';
import { useI18n } from '../../i18n';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { MediaAttachmentView } from '../panel/media/MediaAttachmentView';

/** 单个媒体项：图片走紧凑芯片（点击预览），音视频/文件走纯展示层 */
function UserMediaItem({
  item,
  onOpenFile,
}: {
  item: MediaAttachmentItem;
  onOpenFile?: (path: string) => void;
}) {
  const { t } = useI18n();
  // info 图片不签发内联预览地址：气泡只留芯片，点击后由侧栏预览按需签发
  const tokenRel = item.kind === 'image' ? '' : item.path;
  const { loading, src, error } = useOptionalMediaPreviewToken(tokenRel, item.rootKey, 0);
  if (item.kind === 'image') {
    const body = (
      <>
        <FileTypeIcon
          fileName={item.label.replace(/:page-\d+$/i, '')}
          isDirectory={false}
          className="ref-msg-media-chip-icon"
        />
        <span className="ref-msg-media-chip-label">{item.label}</span>
      </>
    );
    return onOpenFile ? (
      <button
        type="button"
        className="ref-msg-media-chip ref-msg-media-chip--button"
        title={item.path}
        onClick={() => onOpenFile(item.path)}
      >
        {body}
      </button>
    ) : (
      <span className="ref-msg-media-chip" title={item.path}>
        {body}
      </span>
    );
  }
  return (
    <MediaAttachmentView
      item={item}
      loading={loading}
      src={src}
      error={error}
      {...(onOpenFile ? { onOpenFile } : {})}
      t={t}
    />
  );
}

/** 判定文件段是否为可内联展示的媒体（图片/音频/视频） */
function isMediaFileSegment(segment: ComposerSegment): boolean {
  if (segment.kind !== 'file' || segment.isDirectory) {
    return false;
  }
  return mediaAttachmentKind(segment.path) !== 'file';
}

/** 从消息段中收集媒体文件路径（保持顺序，供媒体条构建展示项） */
export function collectUserMediaPaths(segments: ComposerSegment[]): string[] {
  const out: string[] = [];
  for (const segment of segments) {
    if (isMediaFileSegment(segment) && segment.kind === 'file') {
      out.push(segment.path);
    }
  }
  return out;
}

/** 过滤掉媒体文件段（媒体改由气泡媒体条展示，避免与文本 chip 重复） */
export function stripUserMediaSegments(segments: ComposerSegment[]): ComposerSegment[] {
  return segments.filter((segment) => !isMediaFileSegment(segment));
}

/** 用户气泡媒体条 props */
export interface UserMessageMediaStripProps {
  /** 已解析的消息段 */
  segments: ComposerSegment[];
  /** 点击媒体打开工作区文件（缺省仅展示不可点） */
  onOpenFile?: (path: string) => void;
}

/** 用户气泡媒体条：无媒体段时不渲染 */
export function UserMessageMediaStrip({ segments, onOpenFile }: UserMessageMediaStripProps) {
  const items = useMemo(
    () => buildMediaAttachmentItems({ displayTargets: collectUserMediaPaths(segments) }),
    [segments]
  );
  if (items.length === 0) {
    return null;
  }
  return (
    <div className="ref-msg-media-strip ref-msg-user-media">
      {items.map((item) => (
        <UserMediaItem key={item.key} item={item} {...(onOpenFile ? { onOpenFile } : {})} />
      ))}
    </div>
  );
}
