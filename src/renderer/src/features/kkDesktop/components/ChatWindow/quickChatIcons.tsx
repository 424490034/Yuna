/**
 * quickChatIcons — 快速对话弹框的内联 SVG 图标（图片 / 相机 / 话筒 / 发送）。
 */
import React from 'react';

/** 图标公共描边 */
const STROKE_PROPS = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

/** 图片图标 */
export const PictureIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width={16} height={16} {...STROKE_PROPS}>
    <rect x={3} y={3} width={18} height={18} rx={2} />
    <circle cx={8.5} cy={8.5} r={1.5} />
    <path d="M21 15l-5-5L5 21" />
  </svg>
);

/** 相机图标 */
export const CameraIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width={16} height={16} {...STROKE_PROPS}>
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
    <circle cx={12} cy={13} r={4} />
  </svg>
);

/** 话筒图标 */
export const MicIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width={16} height={16} {...STROKE_PROPS}>
    <rect x={9} y={2} width={6} height={11} rx={3} />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
    <path d="M12 17.5V21" />
    <path d="M8.5 21h7" />
  </svg>
);
