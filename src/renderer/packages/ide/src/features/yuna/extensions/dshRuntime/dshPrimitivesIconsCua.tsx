/**
 * dshPrimitivesIconsCua — 桌面控制与预览流消费的 DSH primitives 图标（渲染层）。
 *
 * 官方以 ui-theme 文档 sprite（`#dsw-icon-*`）承载图标，宿主无该 sprite：
 * 此处按官方 artwork 的 viewBox、路径与 1px 线性口径等价实现为独立 SVG，
 * 颜色一律继承 currentColor（无字面色、无内联样式）。
 *
 * 覆盖范围：桌面控制工具面（光标/键盘/截图/窗口/星标/审查/告警/图层/设置）、
 * 披露行箭头（下/上）、预览流（加载/关闭）、提示条成功态（对勾圆）。
 */
import type { ReactElement } from 'react';

import type { DshIconProps } from './dshPrimitivesIcons';

/** 图标外壳公共属性（尺寸由调用方决定，颜色继承） */
const iconShellProps = (size: number, viewBox: string): Record<string, unknown> => ({
  width: size,
  height: size,
  viewBox,
  fill: 'none',
  strokeWidth: 1,
  'aria-hidden': true,
});

/** 光标图标（桌面控制操作指示） */
export const DshIconCursorOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M3.385 3.66A0.6 0.6 0 0 1 4.16 2.885L13.344 6.417A0.5 0.5 0 0 1 13.333 7.354L9.7 8.657A0.9 0.9 0 0 0 9.157 9.2L7.854 12.833A0.5 0.5 0 0 1 6.917 12.844Z"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 键盘图标（按键输入面） */
export const DshIconKeyboardOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M3 3.5H13C13.8284 3.5 14.5 4.17157 14.5 5V11C14.5 11.8284 13.8284 12.5 13 12.5H3C2.17157 12.5 1.5 11.8284 1.5 11V5C1.5 4.17157 2.17157 3.5 3 3.5Z"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M4.25 6.5H4.26M6.75 6.5H6.76M9.25 6.5H9.26M11.75 6.5H11.76"
        strokeLinecap="round"
        stroke="currentColor"
      />
      <path vectorEffect="non-scaling-stroke" d="M5.5 9.5H10.5" strokeLinecap="round" stroke="currentColor" />
    </svg>
  );
};

/** 截图图标（画面观察面） */
export const DshIconScreenshotOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path vectorEffect="non-scaling-stroke" d="M1.5 5V3.5C1.5 2.39543 2.39543 1.5 3.5 1.5H5" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M11 1.5H12.5C13.6046 1.5 14.5 2.39543 14.5 3.5V5" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M14.5 11V12.5C14.5 13.6046 13.6046 14.5 12.5 14.5H11" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M5 14.5H3.5C2.39543 14.5 1.5 13.6046 1.5 12.5V11" stroke="currentColor" />
      <circle vectorEffect="non-scaling-stroke" cx="8" cy="8" r="3" stroke="currentColor" />
    </svg>
  );
};

/** 窗口图标（应用与窗口面） */
export const DshIconWindowOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M3 2.5H13C13.8284 2.5 14.5 3.17157 14.5 4V12C14.5 12.8284 13.8284 13.5 13 13.5H3C2.17157 13.5 1.5 12.8284 1.5 12V4C1.5 3.17157 2.17157 2.5 3 2.5Z"
        stroke="currentColor"
      />
      <path vectorEffect="non-scaling-stroke" d="M1.5 6.5H14.5" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M3.5 4.5H6.5" stroke="currentColor" />
    </svg>
  );
};

/** 星标图标（智能动作入口） */
export const DshIconSparkle = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M5.875 3C5.875 6.33333 7.54167 8 10.875 8C7.54167 8 5.875 9.66667 5.875 13C5.875 9.66667 4.20833 8 0.875 8C4.20833 8 5.875 6.33333 5.875 3Z"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M12.375 1.55823C12.375 3.39156 13.2917 4.30823 15.125 4.30823C13.2917 4.30823 12.375 5.22489 12.375 7.05823C12.375 5.22489 11.4583 4.30823 9.625 4.30823C11.4583 4.30823 12.375 3.39156 12.375 1.55823Z"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M12.375 10.4418C12.375 11.7751 13.0417 12.4418 14.375 12.4418C13.0417 12.4418 12.375 13.1084 12.375 14.4418C12.375 13.1084 11.7083 12.4418 10.375 12.4418C11.7083 12.4418 12.375 11.7751 12.375 10.4418Z"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 审查图标（元素检查入口，默认 12px） */
export const DshIconInspectOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 12;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M4.67398 4.25061L1.36094 7.86484C1.29085 7.9413 1.29085 8.05866 1.36094 8.13513L4.67398 11.7494"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M11.3262 4.25061L14.6392 7.86484C14.7093 7.9413 14.7093 8.05866 14.6392 8.13513L11.3262 11.7494"
        stroke="currentColor"
      />
      <path vectorEffect="non-scaling-stroke" d="M9.56222 3.62573L6.43774 12.3743" stroke="currentColor" />
    </svg>
  );
};

/** 告警图标（被拦截或不可用提示） */
export const DshIconWarningOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M8 14.5C11.5899 14.5 14.5 11.5899 14.5 8C14.5 4.41015 11.5899 1.5 8 1.5C4.41015 1.5 1.5 4.41015 1.5 8C1.5 11.5899 4.41015 14.5 8 14.5Z"
        stroke="currentColor"
      />
      <path vectorEffect="non-scaling-stroke" d="M8 4.29199V9.79199" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M8 10.708V11.708" stroke="currentColor" />
    </svg>
  );
};

/** 图层图标（窗口与应用堆叠） */
export const DshIconLayersOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M8.481371 2.304371a1.159971 1.159971 0 0 0-.962742 0L2.547971 4.566371a.580029 .580029 0 0 0 0 1.0614l4.9764 2.267829a1.159971 1.159971 0 0 0 .962829 0l4.9764-2.262a.580029 .580029 0 0 0 0-1.0614Z"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M2.199971 8a.580029 .580029 0 0 0 .336429.527829l4.987971 2.267742a1.159971 1.159971 0 0 0 .957 0l4.9764-2.262A.580029 .580029 0 0 0 13.800029 8"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M2.199971 10.899971a.580029 .580029 0 0 0 .336429.527829l4.987971 2.267829a1.159971 1.159971 0 0 0 .957 0l4.9764-2.262A.580029 .580029 0 0 0 13.800029 10.899971"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 设置图标（桌面控制设置入口） */
export const DshIconSettingsOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '.5 .5 15 15')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M8 9.75012C8.9665 9.75012 9.75 8.96662 9.75 8.00012C9.75 7.03362 8.9665 6.25012 8 6.25012C7.0335 6.25012 6.25 7.03362 6.25 8.00012C6.25 8.96662 7.0335 9.75012 8 9.75012Z"
        stroke="currentColor"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M13.0107 7.79377C12.9505 7.89401 12.9205 7.94413 12.9205 7.99951C12.9205 8.0549 12.9505 8.10502 13.0106 8.20528L13.9849 9.83006C14.045 9.93029 14.0751 9.9804 14.0751 10.0358C14.0751 10.0911 14.045 10.1413 13.9849 10.2415L13.0037 11.8777C12.9468 11.9726 12.9184 12.0201 12.8725 12.0461C12.8267 12.072 12.7713 12.072 12.6607 12.072H10.6704C10.5598 12.072 10.5045 12.072 10.4586 12.098C10.4128 12.1239 10.3843 12.1714 10.3274 12.2662L9.33825 13.9142C9.28133 14.009 9.25287 14.0564 9.20703 14.0823C9.16118 14.1083 9.10588 14.1083 8.99529 14.1083H7.00486C6.89426 14.1083 6.83896 14.1083 6.79312 14.0823C6.74727 14.0564 6.71881 14.009 6.6619 13.9142L5.67273 12.2662C5.61581 12.1714 5.58735 12.1239 5.54151 12.098C5.49566 12.072 5.44036 12.072 5.32977 12.072H3.33945C3.2288 12.072 3.17347 12.072 3.12761 12.0461C3.08176 12.0201 3.0533 11.9726 2.9964 11.8777L2.0152 10.2415C1.9551 10.1413 1.92505 10.0911 1.92505 10.0358C1.92505 9.9804 1.9551 9.93029 2.0152 9.83006L2.98951 8.20528C3.04963 8.10502 3.07969 8.0549 3.07969 7.99951C3.07968 7.94413 3.04961 7.89401 2.98946 7.79377L2.01529 6.17011C1.95514 6.06987 1.92507 6.01975 1.92507 5.96437C1.92506 5.90899 1.95512 5.85886 2.01524 5.7586L2.9964 4.1224C3.0533 4.0275 3.08176 3.98005 3.12761 3.95408C3.17347 3.92811 3.2288 3.92811 3.33945 3.92811H5.32977C5.44036 3.92811 5.49566 3.92811 5.54151 3.90216C5.58735 3.87621 5.61581 3.82879 5.67273 3.73397L6.6619 2.08599C6.71881 1.99116 6.74727 1.94375 6.79312 1.9178C6.83896 1.89185 6.89426 1.89185 7.00486 1.89185H8.99529C9.10588 1.89185 9.16118 1.89185 9.20703 1.9178C9.25287 1.94375 9.28133 1.99116 9.33825 2.08599L10.3274 3.73397C10.3843 3.82879 10.4128 3.87621 10.4586 3.90216C10.5045 3.92811 10.5598 3.92811 10.6704 3.92811H12.6607C12.7713 3.92811 12.8267 3.92811 12.8725 3.95408C12.9184 3.98005 12.9468 4.0275 13.0037 4.1224L13.9849 5.7586C14.045 5.85886 14.0751 5.90899 14.0751 5.96437C14.0751 6.01975 14.045 6.06987 13.9849 6.17011L13.0107 7.79377Z"
        strokeMiterlimit={10}
        stroke="currentColor"
      />
    </svg>
  );
};

/** 向下箭头（披露行折叠态，默认 14px） */
export const DshIconChevronDownOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 14;
  return (
    <svg {...iconShellProps(size, '1 1 14 14')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 向上箭头（披露行展开态，默认 14px） */
export const DshIconChevronUpOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 14;
  return (
    <svg {...iconShellProps(size, '1 1 14 14')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M12 10L8.70711 6.70711C8.31658 6.31658 7.68342 6.31658 7.29289 6.70711L4 10"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 加载图标（预览流进行中） */
export const DshIconLoadingOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path
        vectorEffect="non-scaling-stroke"
        d="M12.596 12.596C11.687 13.5049 10.5288 14.1239 9.26798 14.3747C8.00716 14.6255 6.70028 14.4968 5.51261 14.0048C4.32494 13.5129 3.30981 12.6798 2.59557 11.611C1.88134 10.5421 1.50008 9.2855 1.5 7.99998C1.50008 6.71446 1.88134 5.45783 2.59557 4.38898C3.30981 3.32013 4.32494 2.48707 5.51261 1.99513C6.70028 1.50319 8.00716 1.37447 9.26798 1.62524C10.5288 1.87602 11.687 2.49502 12.596 3.40398"
        stroke="currentColor"
      />
    </svg>
  );
};

/** 关闭图标（预览流结束） */
export const DshIconCloseOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <path vectorEffect="non-scaling-stroke" d="M2.5 2.5L13.5 13.5" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M13.5 2.5L2.5 13.5" stroke="currentColor" />
    </svg>
  );
};

/** 对勾圆图标（提示条成功态） */
export const DshIconCheckCircleOutline = (props: DshIconProps): ReactElement => {
  const size = props.size ?? 16;
  return (
    <svg {...iconShellProps(size, '0 0 16 16')} className={props.className} style={props.style}>
      <circle vectorEffect="non-scaling-stroke" cx="8" cy="8" r="6.5" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M4.5 8L7 10.5L11.5 6" strokeLinejoin="round" stroke="currentColor" />
    </svg>
  );
};
