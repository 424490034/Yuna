/**
 * dshPrimitivesIcons — DSH primitives 图标映射（渲染层）。
 *
 * 官方 primitives 的图标以 ui-theme 文档 sprite（`#dsw-icon-*`）承载，
 * 宿主无该 sprite：此处按官方 artwork 的 viewBox / 路径 / 1px 线性口径
 * 等价实现为独立 SVG 组件，颜色继承 currentColor（无字面色）。
 *
 * 覆盖插件实测消费集：桌面控制（cursor/keyboard/screenshot/window/sparkle/
 * inspect/warning/layers/settings）、披露行箭头（chevron-down/up）、
 * 预览流（loading/close）、提示条成功态（check-circle）。
 */
import type { CSSProperties, ReactElement } from 'react';

/** 图标通用 props（DSH 口径：渲染只传 size） */
export interface DshIconProps {
  /** 图标边长（px，缺省 16） */
  size?: number;
  /** 附加类名 */
  className?: string;
  /** 附加行内样式 */
  style?: CSSProperties;
}

/** 图标通用外壳：线性 stroke，颜色继承 currentColor */
const iconProps = (size: number): Record<string, unknown> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

/** 队列/流水图标（命令面孔：余额） */
export const DshIconQueueOutlineRegular = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconProps(size)} className={props.className} style={props.style}>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h10" />
    </svg>
  );
};

/** 用户群图标（命令面孔：桌宠） */
export const DshIconUsersOutlineRegular = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconProps(size)} className={props.className} style={props.style}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6S14 16 14.6 19" />
      <circle cx="16.5" cy="9" r="2.6" />
      <path d="M15.5 14.6c2.6.2 4.3 1.6 4.9 4" />
    </svg>
  );
};

/** 仪表盘图标（命令面孔：聊天） */
export const DshIconGaugeOutlineRegular = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconProps(size)} className={props.className} style={props.style}>
      <path d="M4 18a8 8 0 1 1 16 0" />
      <path d="M12 14.5 16 9" />
      <circle cx="12" cy="15" r="1.4" />
    </svg>
  );
};

/** 滑杆设置图标（设置导航） */
export const DshIconSlidersTwoOutlineMedium = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconProps(size)} className={props.className} style={props.style}>
      <path d="M4 8h9" />
      <circle cx="16" cy="8" r="2.2" />
      <path d="M20 8h-1.5" />
      <path d="M20 16h-9" />
      <circle cx="8" cy="16" r="2.2" />
      <path d="M4 16h1.5" />
    </svg>
  );
};
