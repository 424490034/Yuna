/**
 * 编辑器媒体预览面板：图片（缩放/复制/SVG 互切入口）、音频、视频。
 * 读取地址由一次性 token 签发，文件内容按 MIME + Range 由主进程端点返回。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { IconCopy, IconRefresh } from '../common/icons';
import { VoidSelect } from '../common/VoidSelect';
import { useMediaPreviewToken } from '../../hooks/useMediaPreviewToken';
import { useRequest } from '../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';
import type { TFunction } from '../../i18n';
import type { MediaPreviewKind } from '../../utils/mediaPreview';

/** 图片缩放比例（fit=适应窗口） */
type MediaScale = 'fit' | number;

/** 图片缩放档位 */
const ZOOM_LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.5, 2, 3, 5, 7, 10, 15, 20];

/** 媒体预览面板 props */
export type MediaPreviewPaneProps = {
  t: TFunction;
  kind: MediaPreviewKind;
  /** 工作区相对路径或外部绝对路径 */
  rel: string;
  rootKey?: string;
  /** 外部变更/手动刷新时递增 */
  reloadVersion: number;
  /** SVG：切换到文本编辑 */
  onReopenAsText?: () => void;
};

/** 格式化文件大小 */
function formatBytes(size: number | null): string {
  if (size == null) {
    return '';
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** 媒体预览面板 */
export function MediaPreviewPane({ t, kind, rel, rootKey, reloadVersion, onReopenAsText }: MediaPreviewPaneProps) {
  const [localReload, setLocalReload] = useState(0);
  const { loading, src, size, error } = useMediaPreviewToken(rel, rootKey, reloadVersion + localReload);
  const [scale, setScale] = useState<MediaScale>('fit');
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'failed'>('idle');
  // info 图片复制走主进程原生剪贴板（Chromium clipboard 写入在 Electron 窗口会被权限门拒绝）
  const [{ loading: copyBusy }, writeClipboardImage] = useRequest<boolean, { image: string }>(
    { url: NodeIPCServerUrl.ClipboardWriteImage, method: 'post' },
    { manual: true }
  );
  const imageRef = useRef<HTMLImageElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // 换源（刷新/切换文件）时回到适应窗口并清空加载/复制状态
  useEffect(() => {
    setScale('fit');
    setImageSize(null);
    setLoadError(false);
    setCopyState('idle');
  }, [src]);

  // 清理复制反馈定时器
  useEffect(
    () => () => {
      if (copyTimerRef.current != null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    []
  );

  // 图片缩放：fit 用 CSS 约束，数字档位用 DOM zoom（避免 JSX 内联样式）
  useEffect(() => {
    const image = imageRef.current;
    if (!image) {
      return;
    }
    if (scale === 'fit') {
      image.classList.add('is-fit');
      image.style.zoom = 'normal';
      image.style.minWidth = '';
      image.style.minHeight = '';
      return;
    }
    image.classList.remove('is-fit');
    image.style.zoom = String(scale);
    // info SVG 仅有 viewBox 时没有固有像素尺寸，缩放前补一组基准尺寸
    if (!image.naturalWidth || !image.naturalHeight) {
      const box = scrollRef.current;
      if (box) {
        image.style.minWidth = `${box.clientWidth}px`;
        image.style.minHeight = `${box.clientHeight}px`;
      }
    }
  }, [scale, imageSize, src]);

  /** 从适应窗口进入数字缩放：按当前显示宽度换算起始比例 */
  const firstZoom = useCallback(() => {
    const image = imageRef.current;
    if (!image) {
      return 1;
    }
    return image.naturalWidth > 0 ? image.clientWidth / image.naturalWidth : 1;
  }, []);

  /** 放大一档 */
  const zoomIn = useCallback(() => {
    const current = scale === 'fit' ? firstZoom() : scale;
    const next = ZOOM_LEVELS.find((level) => level > current) ?? ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
    setScale(next);
  }, [firstZoom, scale]);

  /** 缩小一档 */
  const zoomOut = useCallback(() => {
    const current = scale === 'fit' ? firstZoom() : scale;
    const next = [...ZOOM_LEVELS].reverse().find((level) => level < current) ?? ZOOM_LEVELS[0];
    setScale(next);
  }, [firstZoom, scale]);

  // Ctrl/Cmd/Alt + 滚轮缩放（原生监听以阻止浏览器默认缩放）
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || kind !== 'image') {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      if (!(event.ctrlKey || event.metaKey || event.altKey)) {
        return;
      }
      event.preventDefault();
      if (event.deltaY > 0) {
        zoomOut();
      } else {
        zoomIn();
      }
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [kind, zoomIn, zoomOut]);

  /** 图片点击：普通点击放大，Ctrl/Cmd/Alt 点击缩小 */
  const handleImageClick = useCallback(
    (event: MouseEvent<HTMLImageElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        zoomOut();
        return;
      }
      zoomIn();
    },
    [zoomIn, zoomOut]
  );

  /** 复制图片为 PNG 到剪贴板 */
  const copyImage = useCallback(async () => {
    const image = imageRef.current;
    if (!image || !image.naturalWidth || !image.naturalHeight) {
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('canvas-unavailable');
      }
      ctx.drawImage(image, 0, 0);
      const dataUrl = canvas.toDataURL('image/png');
      const response = await writeClipboardImage({ data: { image: dataUrl } });
      if (response.data !== true) {
        throw new Error('clipboard-write-failed');
      }
      setCopyState('ok');
    } catch {
      setCopyState('failed');
    }
    if (copyTimerRef.current != null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopyState('idle'), 1600);
  }, [writeClipboardImage]);

  /** 缩放下拉选项 */
  const zoomOptions = useMemo(
    () => [
      { value: 'fit', label: t('media.zoomFit') },
      ...ZOOM_LEVELS.map((level) => ({
        value: String(level),
        label: `${Math.round(level * 100)}%`,
      })),
    ],
    [t]
  );

  const zoomValue = scale === 'fit' ? 'fit' : String(scale);
  const showError = loadError || error != null;
  const sizeLabel = imageSize ? `${imageSize.width} × ${imageSize.height}` : formatBytes(size);

  return (
    <div className={`ref-media-preview ref-media-preview--${kind}`}>
      <div className="ref-media-preview-scroll" ref={scrollRef}>
        {loading ? (
          <div className="ref-media-preview-loading" role="status">
            <span className="ref-media-preview-spinner" aria-hidden="true" />
            <span>{t('media.loading')}</span>
          </div>
        ) : showError ? (
          <div className="ref-media-preview-error" role="alert">
            <span>{t('media.loadFailed')}</span>
            <div className="ref-media-preview-error-actions">
              <button
                type="button"
                className="ref-media-preview-action"
                onClick={() => setLocalReload((value) => value + 1)}
              >
                <IconRefresh />
                <span>{t('media.retry')}</span>
              </button>
              {onReopenAsText ? (
                <button type="button" className="ref-media-preview-action" onClick={onReopenAsText}>
                  {t('media.openAsText')}
                </button>
              ) : null}
            </div>
          </div>
        ) : kind === 'image' ? (
          <img
            ref={imageRef}
            className="ref-media-preview-image is-fit"
            src={src ?? ''}
            alt={rel}
            crossOrigin="anonymous"
            draggable={false}
            onClick={handleImageClick}
            onLoad={(event) => {
              setImageSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              });
              setLoadError(false);
            }}
            onError={() => setLoadError(true)}
          />
        ) : kind === 'video' ? (
          <video
            className="ref-media-preview-video"
            src={src ?? ''}
            controls
            preload="metadata"
            onError={() => setLoadError(true)}
          />
        ) : (
          <audio
            className="ref-media-preview-audio"
            src={src ?? ''}
            controls
            preload="metadata"
            onError={() => setLoadError(true)}
          />
        )}
      </div>
      {!loading && !showError ? (
        <div className="ref-media-preview-status">
          <span className="ref-media-preview-size">{sizeLabel}</span>
          {kind === 'image' ? (
            <>
              <VoidSelect
                variant="compact"
                className="ref-media-preview-zoom"
                ariaLabel={t('media.zoomAria')}
                value={zoomValue}
                onChange={(value) => setScale(value === 'fit' ? 'fit' : Number(value))}
                options={zoomOptions}
                disabled={!imageSize}
              />
              <button
                type="button"
                className="ref-media-preview-copy"
                aria-label={t('media.copyImage')}
                title={
                  copyState === 'ok'
                    ? t('media.copied')
                    : copyState === 'failed'
                      ? t('media.copyFailed')
                      : t('media.copyImage')
                }
                onClick={() => void copyImage()}
                disabled={!imageSize || !src || copyBusy}
              >
                <IconCopy />
                <span>
                  {copyState === 'ok'
                    ? t('media.copied')
                    : copyState === 'failed'
                      ? t('media.copyFailed')
                      : t('media.copyImage')}
                </span>
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
