// info 截图缩略图（标注点击点）与点击环/拖拽箭头 lightbox
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { Point } from './describe';
import { useEscape } from './ui';

/** lightbox 展示内容：图片及可选的点击点/拖拽起止点（图片像素坐标） */
export interface LightboxImage {
  src: string;
  alt: string;
  point?: Point;
  drag?: { from: Point; to: Point };
}

/** 图片原始尺寸 */
interface Natural {
  width: number;
  height: number;
}

/** 缩略图宽 */
const THUMB_W = 36;
/** 缩略图高 */
const THUMB_H = 28;

/**
 * 36×28 步骤缩略图；点击点按 cover 裁剪跟随图像
 * @param props 图片与打开回调
 */
export function Thumb(props: { image: LightboxImage; imgAlt?: string; onOpen(image: LightboxImage): void }): ReactNode {
  const { image } = props;
  const [natural, setNatural] = useState<Natural | null>(null);
  let dot: { left: number; top: number } | null = null;
  if (natural !== null && image.point !== undefined && natural.width > 0 && natural.height > 0) {
    // info object-fit: cover 按较大比例缩放并居中裁剪超出部分
    const scale = Math.max(THUMB_W / natural.width, THUMB_H / natural.height);
    const left = (THUMB_W - natural.width * scale) / 2 + image.point.x * scale;
    const top = (THUMB_H - natural.height * scale) / 2 + image.point.y * scale;
    dot = { left: Math.max(3, Math.min(THUMB_W - 3, left)), top: Math.max(3, Math.min(THUMB_H - 3, top)) };
  }
  return (
    <button type="button" className="relay-thumb" aria-label={`打开 ${image.alt}`} title={`打开 ${image.alt}`} onClick={() => props.onOpen(image)}>
      <img
        src={image.src}
        alt={props.imgAlt ?? ''}
        draggable={false}
        onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      />
      {dot !== null ? <span className="relay-thumb-dot" style={{ left: dot.left, top: dot.top }} /> : null}
    </button>
  );
}

/**
 * 全尺寸预览：点击环与拖拽箭头叠在图上
 * @param props 图片与关闭回调
 */
export function Lightbox(props: { image: LightboxImage; onClose(): void }): ReactNode {
  const { image, onClose } = props;
  useEscape(true, onClose);
  const [natural, setNatural] = useState<Natural | null>(null);
  /** 点坐标转百分比 */
  const percent = (point: Point): { left: string; top: string } | null =>
    natural === null || natural.width === 0 || natural.height === 0
      ? null
      : { left: `${(point.x / natural.width) * 100}%`, top: `${(point.y / natural.height) * 100}%` };
  const ring = image.point === undefined ? null : percent(image.point);
  const from = image.drag === undefined ? null : percent(image.drag.from);
  const to = image.drag === undefined ? null : percent(image.drag.to);
  return (
    <div className="relay-lightbox" role="dialog" aria-modal="true" aria-label={image.alt} onClick={onClose}>
      {/* 相框包住等比缩放的图片，百分比即图片百分比 */}
      <div className="relay-lightbox-frame" onClick={(event) => event.stopPropagation()}>
        <img
          src={image.src}
          alt={image.alt}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        />
        {ring !== null ? <span className="relay-lightbox-ring" style={ring} /> : null}
        {from !== null && to !== null ? (
          <svg className="relay-lightbox-drag" aria-hidden="true">
            <defs>
              <marker id="relay-drag-head" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0 0l10 3.5L0 7z" />
              </marker>
            </defs>
            <line x1={from.left} y1={from.top} x2={to.left} y2={to.top} markerEnd="url(#relay-drag-head)" />
            <circle cx={from.left} cy={from.top} r="4" />
            <circle cx={to.left} cy={to.top} r="4" />
          </svg>
        ) : null}
      </div>
    </div>
  );
}
