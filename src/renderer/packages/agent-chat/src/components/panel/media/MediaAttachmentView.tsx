/**
 * 消息媒体附件纯展示层：由外部传入已解析的预览状态，不做任何 IO。
 * 图片可读时渲染缩略图；音视频与文件产物以芯片呈现；不可读时回落降级文案。
 */

import type { ReactElement, ReactNode } from 'react';
import type { TFunction } from '../../../i18n';
import type { MediaAttachmentItem } from '../../../utils/mediaAttachmentCore';
import { FileTypeIcon } from '../../common/fileTypeIcons';

/** 媒体附件纯展示 props */
export interface MediaAttachmentViewProps {
  /** 媒体展示项 */
  item: MediaAttachmentItem;
  /** 预览是否加载中 */
  loading: boolean;
  /** 图片预览地址（不可读为 null） */
  src: string | null;
  /** 预览错误码（成功为 null） */
  error: string | null;
  /** 预览入口（缺省不可点） */
  onOpenFile?: (path: string) => void;
  /** 翻译函数 */
  t: TFunction;
}

/** 可点击容器入参 */
interface ChipWrapperParams {
  /** 芯片类名 */
  className: string;
  /** 媒体展示项 */
  item: MediaAttachmentItem;
  /** 预览入口（缺省渲染为静态芯片） */
  onOpenFile?: (path: string) => void;
  /** 芯片内容 */
  children: ReactNode;
}

/** 芯片图标用的文件名（去掉分页后缀） */
function iconFileName(item: MediaAttachmentItem): string {
  return item.label.replace(/:page-\d+$/i, '');
}

/** 可点击容器：有预览入口时渲染为按钮，否则为静态芯片 */
function chipWrapper({ className, item, onOpenFile, children }: ChipWrapperParams): ReactElement {
  if (onOpenFile) {
    return (
      <button
        type="button"
        className={`${className} ref-msg-media-chip--button`}
        title={item.path}
        onClick={() => onOpenFile(item.path)}
      >
        {children}
      </button>
    );
  }
  return (
    <span className={className} title={item.path}>
      {children}
    </span>
  );
}

/** 单个媒体附件展示（纯展示，不含 hook） */
export function MediaAttachmentView({
  item,
  loading,
  src,
  error,
  onOpenFile,
  t,
}: MediaAttachmentViewProps) {
  if (item.kind === 'image') {
    if (loading) {
      return (
        <span className="ref-msg-media-chip is-loading" role="status">
          <span className="ref-msg-media-spinner" aria-hidden />
          <span className="ref-msg-media-chip-label">{t('media.loading')}</span>
        </span>
      );
    }
    if (error || !src) {
      return chipWrapper({
        className: 'ref-msg-media-chip is-error',
        item,
        ...(onOpenFile ? { onOpenFile } : {}),
        children: (
          <>
            <FileTypeIcon fileName={iconFileName(item)} isDirectory={false} className="ref-msg-media-chip-icon" />
            <span className="ref-msg-media-chip-label">
              {t('agent.media.unreadable', { name: item.label })}
            </span>
          </>
        ),
      });
    }
    return (
      <button
        type="button"
        className="ref-msg-media-thumb"
        title={item.path}
        onClick={() => onOpenFile?.(item.path)}
        disabled={!onOpenFile}
      >
        {/* info 按真实宽高占位，流式图片加载前后按最终尺寸稳定呈现、不跳动 */}
        <img
          className="ref-msg-media-thumb-img"
          src={src}
          alt={item.path}
          {...(item.width !== undefined ? { width: item.width } : {})}
          {...(item.height !== undefined ? { height: item.height } : {})}
        />
        <span className="ref-msg-media-thumb-label">{item.label}</span>
        {/* info 图片尺寸：仅在结果字段提供有效宽高时展示 */}
        {item.width !== undefined && item.height !== undefined ? (
          <span className="ref-msg-media-thumb-meta">
            {t('agent.read.imageSize', { width: item.width, height: item.height })}
          </span>
        ) : null}
      </button>
    );
  }

  // info 音视频：预览地址就绪时内联播放器（不自动播放），失败/加载中回退芯片
  if (item.kind === 'audio' || item.kind === 'video') {
    if (loading) {
      return (
        <span className="ref-msg-media-chip is-loading" role="status">
          <span className="ref-msg-media-spinner" aria-hidden />
          <span className="ref-msg-media-chip-label">{t('media.loading')}</span>
        </span>
      );
    }
    if (error || !src) {
      return chipWrapper({
        className: 'ref-msg-media-chip is-error',
        item,
        ...(onOpenFile ? { onOpenFile } : {}),
        children: (
          <>
            <FileTypeIcon
              fileName={iconFileName(item)}
              isDirectory={false}
              className="ref-msg-media-chip-icon"
            />
            <span className="ref-msg-media-chip-label">
              {t('agent.media.unreadable', { name: item.label })}
            </span>
          </>
        ),
      });
    }
    return (
      <div className={`ref-msg-media-${item.kind}`}>
        {item.kind === 'audio' ? (
          <audio controls preload="metadata" src={src} />
        ) : (
          <video controls preload="metadata" src={src} />
        )}
        <span className="ref-msg-media-play-label">{item.label}</span>
      </div>
    );
  }

  // info 其他媒体：预览地址不可读时给出降级文案
  // info 文件产物不签发预览地址，不按 no-source 判为不可读
  const unreadable = item.kind !== 'file' && !loading && Boolean(error);
  return chipWrapper({
    className: `ref-msg-media-chip${unreadable ? ' is-error' : ''}`,
    item,
    ...(onOpenFile ? { onOpenFile } : {}),
    children: (
      <>
        <FileTypeIcon fileName={iconFileName(item)} isDirectory={false} className="ref-msg-media-chip-icon" />
        <span className="ref-msg-media-chip-label">
          {unreadable ? t('agent.media.unreadable', { name: item.label }) : item.label}
        </span>
      </>
    ),
  });
}
