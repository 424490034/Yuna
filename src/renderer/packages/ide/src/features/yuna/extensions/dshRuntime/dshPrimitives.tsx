/**
 * dshPrimitives — @deepseek-ai/dsh-client-ui-primitives 的宿主等价实现（渲染层）。
 *
 * dsh 插件客户端经 require('@deepseek-ai/dsh-client-ui-primitives') 取用的
 * UI 原语，此处用宿主组件与 --void-* 主题令牌等价实现，明暗主题自动跟随。
 *
 * 口径：
 *   - Modal：全屏遮罩 + 居中卡片，Esc/遮罩点击关闭（沿用宿主弹窗交互惯例）
 *   - Button：primary/secondary 两档 + 禁用态
 *   - ImageLightbox：全屏看图，Esc/遮罩点击关闭
 */
import {
  AppstoreOutlined,
  CodeOutlined,
  FolderOpenOutlined,
  FullscreenOutlined,
  LinkOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useEffect, type ComponentType, type CSSProperties, type ReactNode, type ReactElement } from 'react';
import styled from 'styled-components';
// info 设置表单模型：官方 settings 类子包消费（宿主 createSnapshotStore 等价实现）
import {
  SettingsFormModel,
  settingsNumberField,
  settingsTextField,
} from './dshSettingsFormModel';

import {
  DshIconQueueOutlineRegular,
  DshIconUsersOutlineRegular,
  DshIconGaugeOutlineRegular,
  DshIconSlidersTwoOutlineMedium,
  type DshIconProps,
} from './dshPrimitivesIcons';
import {
  DshIconCheckCircleOutline,
  DshIconChevronDownOutline,
  DshIconChevronUpOutline,
  DshIconCloseOutline,
  DshIconCursorOutline,
  DshIconInspectOutline,
  DshIconKeyboardOutline,
  DshIconLayersOutline,
  DshIconLoadingOutline,
  DshIconScreenshotOutline,
  DshIconSettingsOutline,
  DshIconSparkle,
  DshIconWarningOutline,
  DshIconWindowOutline,
} from './dshPrimitivesIconsCua';
import {
  DshIconCheckCircleFillRegular,
  DshIconCheckOutlineRegular,
  DshIconChevronLeftOutlineMedium,
  DshIconChevronLeftOutlineRegular,
  DshIconChevronRightOutlineRegular,
  DshIconChevronsUpDownOutlineRegular,
  DshIconClockOutlineRegular,
  DshIconCloseOutlineMedium,
  DshIconCopyOutlineRegular,
  DshIconDownloadOutlineRegular,
  DshIconEllipsisOutlineRegular,
  DshIconFlatListOutlineRegular,
  DshIconFolderCloseRegular,
  DshIconGlobeOutlineRegular,
  DshIconInfoOutlineRegular,
  DshIconListPenOutlineRegular,
  DshIconPaperPlaneOutlineRegular,
  DshIconPauseOutlineRegular,
  DshIconPlayOutlineRegular,
  DshIconPluginPinwheelOutlineRegular,
  DshIconPlusOutlineRegular,
  DshIconQuestionOutlineRegular,
  DshIconRefreshOutlineRegular,
  DshIconRemoteConnectionOutlineRegular,
  DshIconRightUpOutlineRegular,
  DshIconTrashOutlineRegular,
  DshIconUploadOutlineMedium,
  DshIconUserOutlineRegular,
  DshIconWarningOutlineMedium,
  DshIconWarningTriangleOutlineRegular,
} from './dshPrimitivesIconsArtwork';
import { DshDisclosureRow, DshTextShimmer } from './dshPrimitivesDisclosure';
import { DshMenu } from './dshPrimitivesMenu';
import { DshSwitch } from './dshPrimitivesSwitch';
import { DshToast } from './dshPrimitivesToast';
import { DshTooltip } from './dshPrimitivesTooltip';
import {
  closeTopModal,
  detailDocumentState,
  DshCheckbox,
  DshDetailDocument,
  DshMarkdownText,
  DshInput,
  DshMenuItemButton,
  DshMenuSurface,
  DshPill,
  DshPluginArtworkDefault,
  DshPluginArtworkLoop,
  DshPluginArtworkSearch,
  DshPluginArtworkSubagent,
  DshPluginArtworkTerminal,
  DshQuotePreview,
  DshSegmentedTabs,
  DshStateDot,
  DshTag,
  DshDropZone,
  useDetailDocumentLabels,
  useDismissOnOutsidePointer,
  useModalLayer,
} from './dshPrimitivesExtra';
import {
  classifyFileType,
  DOCUMENT_ZOOM,
  DshFileTypeIcon,
  DshTerminalBlock,
  DshZoomControls,
  fileExtension,
} from './dshPrimitivesDoc';

/** 复用 IDE 已装的 Ant Design 图标，适配为 DSH primitives 的 size 接口。 */
function createDshIconFromIde(
  IconComponent: ComponentType<{ className?: string; style?: CSSProperties }>,
  displayName: string,
  defaultSize: number,
): (props: DshIconProps) => ReactElement {
  const Icon = (props: DshIconProps): ReactElement => (
    <IconComponent
      className={props.className}
      style={{ fontSize: props.size ?? defaultSize, ...props.style }}
    />
  );
  Icon.displayName = displayName;
  return Icon;
}

const DshIconCodeOutline = createDshIconFromIde(CodeOutlined, 'DshIconCodeOutline', 16);
const DshIconCordisPluginOutline = createDshIconFromIde(
  AppstoreOutlined,
  'DshIconCordisPluginOutline',
  14,
);
const DshIconFolderOpen = createDshIconFromIde(FolderOpenOutlined, 'DshIconFolderOpen', 16);
const DshIconFullscreenOutline = createDshIconFromIde(
  FullscreenOutlined,
  'DshIconFullscreenOutline',
  16,
);
const DshIconLinkOutline = createDshIconFromIde(LinkOutlined, 'DshIconLinkOutline', 14);
const DshIconSearchOutline = createDshIconFromIde(SearchOutlined, 'DshIconSearchOutline', 16);

/** 遮罩层（全屏固定，继承 dsw 别名遮罩令牌） */
const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1080;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--void-overlay-scrim);
`;

/** 弹窗卡片 */
const Card = styled.div`
  min-width: 280px;
  max-width: min(560px, 86vw);
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  overflow-y: auto;
  background: var(--void-bg-1);
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-lg);
  box-shadow: var(--void-shadow-card);
  color: var(--void-fg-0);
  font-size: var(--void-font-size-md);
`;

/** 弹窗标题行 */
const CardTitle = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
`;

/** 关闭按钮 */
const CloseButton = styled.button`
  border: none;
  background: transparent;
  color: var(--void-fg-2);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--void-radius-sm);
  &:hover {
    background: var(--void-bg-3);
    color: var(--void-fg-0);
  }
`;

/** 弹窗底部操作区（靠右排列） */
const CardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/** 按钮（outline/secondary 透明底 + 描边；primary 实底强调色；ghost 纯文字） */
const StyledButton = styled.button<{
  $variant: 'primary' | 'secondary' | 'outline' | 'ghost';
  $size: 'sm' | 'md';
  $disabled: boolean;
}>`
  padding: ${(p) => (p.$size === 'sm' ? '3px 10px' : '6px 14px')};
  border-radius: var(--void-radius-sm);
  font-size: ${(p) => (p.$size === 'sm' ? 'var(--void-font-size-sm)' : 'var(--void-font-size-md)')};
  cursor: ${(p) => (p.$disabled ? 'not-allowed' : 'pointer')};
  opacity: ${(p) => (p.$disabled ? 0.55 : 1)};
  ${(p) => {
    if (p.$variant === 'primary') {
      return `background: var(--void-accent); border: 1px solid transparent; color: var(--void-accent-contrast);`;
    }
    if (p.$variant === 'ghost') {
      return `background: transparent; border: 1px solid transparent; color: var(--void-fg-1);`;
    }
    return `background: transparent; border: 1px solid var(--void-border); color: var(--void-fg-1);`;
  }};
  ${(p) => {
    if (p.$disabled) {
      return '';
    }
    if (p.$variant === 'primary') {
      return `&:hover { filter: brightness(1.08); }`;
    }
    if (p.$variant === 'ghost') {
      return `&:hover { background: var(--void-bg-3); color: var(--void-fg-0); }`;
    }
    return `&:hover { background: var(--void-bg-3); border-color: var(--void-accent); color: var(--void-fg-0); }`;
  }};
`;

/** 灯箱图片 */
const LightboxImage = styled.img`
  max-width: 92vw;
  max-height: 88vh;
  object-fit: contain;
  border-radius: var(--void-radius-md);
`;

/** 弹窗 props（DSH 原语口径的最小公共集） */
export interface DshModalProps {
  /** 是否打开 */
  open?: boolean;
  /** 标题 */
  title?: string;
  /** 关闭按钮可访问名 */
  closeLabel?: string;
  /** 关闭回调（Esc/遮罩/关闭按钮） */
  onClose?: () => void;
  /** 底部操作区 */
  footer?: ReactNode;
  /** 内容 */
  children?: ReactNode;
  /** 附加类名 */
  className?: string;
}

/** 全屏遮罩弹窗 */
export const DshModal = (props: DshModalProps): ReactElement | null => {
  const { open, onClose } = props;
  useEffect(() => {
    if (!open) {
      return;
    }
    // info Esc 关闭沿用宿主弹窗交互惯例
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);
  if (!open) {
    return null;
  }
  return (
    <Overlay
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose?.();
        }
      }}
    >
      <Card className={props.className}>
        {props.title ? (
          <CardTitle>
            <span>{props.title}</span>
            <CloseButton aria-label={props.closeLabel ?? '关闭'} onClick={() => onClose?.()}>
              ✕
            </CloseButton>
          </CardTitle>
        ) : null}
        <div>{props.children}</div>
        {props.footer ? <CardFooter>{props.footer}</CardFooter> : null}
      </Card>
    </Overlay>
  );
};

/** 按钮 props（官方属性面） */
export interface DshButtonProps {
  /** 视觉档位（缺省 secondary；outline 与 secondary 同视觉） */
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  /** 尺寸档位（缺省 md） */
  size?: 'sm' | 'md';
  /** 禁用 */
  disabled?: boolean;
  /** 点击回调 */
  onClick?: () => void;
  /** 悬停文案 */
  title?: string;
  /** 附加类名 */
  className?: string;
  /** 内容 */
  children?: ReactNode;
}

/** 主题化按钮 */
export const DshButton = (props: DshButtonProps): ReactElement => (
  <StyledButton
    type="button"
    $variant={props.variant ?? 'secondary'}
    $size={props.size ?? 'md'}
    $disabled={Boolean(props.disabled)}
    disabled={props.disabled}
    title={props.title}
    className={props.className}
    onClick={() => props.onClick?.()}
  >
    {props.children}
  </StyledButton>
);

/** 看图灯箱 props（PET chat 口径：src/alt/labels/onClose） */
export interface DshImageLightboxProps {
  /** 图片地址 */
  src?: string;
  /** 替代文本 */
  alt?: string;
  /** 无障碍标签 */
  labels?: { dialog?: string; close?: string };
  /** 关闭回调 */
  onClose?: () => void;
}

/** 全屏看图灯箱（Esc/遮罩点击关闭） */
export const DshImageLightbox = (props: DshImageLightboxProps): ReactElement | null => {
  const { src, onClose } = props;
  useEffect(() => {
    if (!src) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [src, onClose]);
  if (!src) {
    return null;
  }
  return (
    <Overlay
      role="dialog"
      aria-label={props.labels?.dialog}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose?.();
        }
      }}
    >
      <LightboxImage src={props.src} alt={props.alt} />
    </Overlay>
  );
};

/** 弹窗/菜单选择器（官方同值：modal 与 menu popup 命中判定共用） */
export const modalSelector = '[role="dialog"][aria-modal="true"], [data-menu-popup], [role="menu"]';

/** 组合输入观察结果（官方 observeComposition 契约面） */
export interface DshCompositionObservation {
  /** 判断键盘事件是否处于输入法组合/刚结束/IME 键码（调用后清除刚结束标记） */
  guards: (event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>) => boolean;
  /** 移除全部文档/窗口监听 */
  dispose: () => void;
}

/**
 * 观察输入法组合态（官方 observeComposition 等价：compositionstart/end、keyup 与窗口 blur）
 *
 * @param doc 所属文档（缺省取全局 document）
 * @returns 守卫函数与释放函数
 */
export function observeComposition(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): DshCompositionObservation {
  // info 无文档环境（测试/非 DOM）返回永不守卫的空实现
  if (!doc) {
    return { guards: () => false, dispose: () => undefined };
  }
  /** 是否正在组合输入 */
  let composing = false;
  /** 是否刚结束组合输入（下一次守卫消费后清除） */
  let ended = false;
  /** 组合开始 */
  const start = (): void => {
    composing = true;
  };
  /** 组合结束：置刚结束标记供紧随的 keyup 守卫 */
  const end = (): void => {
    composing = false;
    ended = true;
  };
  /** keyup 清除刚结束标记 */
  const release = (): void => {
    ended = false;
  };
  /** 窗口失焦复位全部组合状态 */
  const blur = (): void => {
    composing = false;
    ended = false;
  };
  doc.addEventListener('compositionstart', start, true);
  doc.addEventListener('compositionend', end, true);
  doc.addEventListener('keyup', release, true);
  doc.defaultView?.addEventListener('blur', blur);
  return {
    guards: (event) => {
      const guarded = composing || ended || event.isComposing || event.keyCode === 229;
      ended = false;
      return guarded;
    },
    dispose: () => {
      doc.removeEventListener('compositionstart', start, true);
      doc.removeEventListener('compositionend', end, true);
      doc.removeEventListener('keyup', release, true);
      doc.defaultView?.removeEventListener('blur', blur);
    },
  };
}

/** 文件大小可读文本（官方 fileSizeText 等价：B/KB/MB/GB，10 以下保留一位小数）。 */
export function fileSizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)}KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB`;
  const gb = mb / 1024;
  return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)}GB`;
}

/** 最近一次指针输入的类型（null 表示最近输入来自键盘）。 */
let dshLastPointerType: string | null = null;
if (typeof window !== 'undefined') {
  /** 指针按下：记录来源设备类型。 */
  window.addEventListener('pointerdown', (event: Event) => {
    dshLastPointerType = (event as PointerEvent).pointerType || 'mouse';
  }, true);
  /** 键盘按下：最近输入来自键盘。 */
  window.addEventListener('keydown', () => {
    dshLastPointerType = null;
  }, true);
}

/** 最近一次输入是否来自指针设备（官方 pointerModality 等价）。 */
export function pointerModality(): boolean {
  return dshLastPointerType !== null;
}

/** 写入系统剪贴板（官方 writeClipboard 等价：Clipboard API 优先，execCommand 回落）。 */
export async function writeClipboard(text: string): Promise<boolean> {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // info 权限被拒或非安全上下文：回落 execCommand
    }
  }
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  /** 选中文本的临时文本域（选中会移走焦点，结束后恢复）。 */
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.left = '-9999px';
  /** 写入前的焦点元素（结束后恢复）。 */
  const focused = document.activeElement as HTMLElement | null;
  document.body.appendChild(el);
  el.select();
  /** 复制命令结果。 */
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(el);
  focused?.focus?.();
  return ok;
}

/** 锚点是否位于最上层模态对话框之外（官方 isBehindModal 等价）。 */
export function isBehindModal(anchor: HTMLElement | null): boolean {
  if (anchor === null) return false;
  /** 同文档内全部模态层（文档顺序即层级顺序的近似）。 */
  const layers = anchor.ownerDocument.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  if (layers.length === 0) return false;
  /** 位于最上层的模态层。 */
  const top = layers[layers.length - 1];
  return top !== undefined && !top.contains(anchor);
}

/**
 * 代码预览可识别的高亮扩展名（官方 primitives 的 CODE_HIGHLIGHT_EXTENSIONS 等价面）
 *
 * 官方文档预览插件按该数组匹配代码文件；IDE 代码查看器以文本方式渲染，覆盖常见语言。
 */
export const CODE_HIGHLIGHT_EXTENSIONS: readonly string[] = [
  'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'json', 'jsonc',
  'css', 'scss', 'sass', 'less', 'py', 'pyi', 'rb', 'go', 'rs', 'java',
  'kt', 'kts', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'php',
  'swift', 'm', 'mm', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd',
  'sql', 'yaml', 'yml', 'toml', 'ini', 'conf', 'xml', 'graphql', 'gql',
  'vue', 'svelte', 'astro', 'dart', 'lua', 'pl', 'pm', 'r', 'scala',
  'clj', 'cljs', 'ex', 'exs', 'erl', 'hrl', 'hs', 'lhs', 'zig', 'nim', 'v', 'sol', 'proto',
];

/** primitives 模块基础导出（已实现的等价组件与图标） */
const dshPrimitivesBase: Record<string, unknown> = {
  Modal: DshModal,
  Button: DshButton,
  Pill: DshPill,
  ImageLightbox: DshImageLightbox,
  Switch: DshSwitch,
  Checkbox: DshCheckbox,
  Input: DshInput,
  Tag: DshTag,
  StateDot: DshStateDot,
  MenuItemButton: DshMenuItemButton,
  MenuSurface: DshMenuSurface,
  DropZone: DshDropZone,
  SegmentedTabs: DshSegmentedTabs,
  PluginArtworkDefault: DshPluginArtworkDefault,
  PluginArtworkLoop: DshPluginArtworkLoop,
  PluginArtworkSearch: DshPluginArtworkSearch,
  PluginArtworkSubagent: DshPluginArtworkSubagent,
  PluginArtworkTerminal: DshPluginArtworkTerminal,
  QuotePreview: DshQuotePreview,
  MarkdownText: DshMarkdownText,
  DetailDocument: DshDetailDocument,
  detailDocumentState,
  useDetailDocumentLabels,
  useDismissOnOutsidePointer,
  useModalLayer,
  closeTopModal,
  ZoomControls: DshZoomControls,
  FileTypeIcon: DshFileTypeIcon,
  TerminalBlock: DshTerminalBlock,
  classifyFileType,
  fileExtension,
  DOCUMENT_ZOOM,
  Toast: DshToast,
  DisclosureRow: DshDisclosureRow,
  TextShimmer: DshTextShimmer,
  Menu: DshMenu,
  Tooltip: DshTooltip,
  modalSelector,
  observeComposition,
  fileSizeText,
  writeClipboard,
  pointerModality,
  isBehindModal,
  IconQueueOutlineRegular: DshIconQueueOutlineRegular,
  IconUsersOutlineRegular: DshIconUsersOutlineRegular,
  IconAgentsOutlineRegular: DshIconUsersOutlineRegular,
  IconPanelLeftOutlineRegular: DshIconWindowOutline,
  IconGaugeOutlineRegular: DshIconGaugeOutlineRegular,
  IconSlidersTwoOutlineMedium: DshIconSlidersTwoOutlineMedium,
  // info 桌面控制 / 预览流消费的线性图标（官方 sprite 的宿主等价实现）
  IconCursorOutlineRegular: DshIconCursorOutline,
  IconKeyboardOutlineRegular: DshIconKeyboardOutline,
  IconScreenshotOutlineRegular: DshIconScreenshotOutline,
  IconWindowOutlineRegular: DshIconWindowOutline,
  IconSparkleRegular: DshIconSparkle,
  IconInspectOutlineRegular: DshIconInspectOutline,
  IconWarningOutlineRegular: DshIconWarningOutline,
  IconLayersOutlineRegular: DshIconLayersOutline,
  IconSettingsOutlineRegular: DshIconSettingsOutline,
  IconChevronDownOutlineRegular: DshIconChevronDownOutline,
  IconChevronUpOutlineRegular: DshIconChevronUpOutline,
  IconLoadingOutlineRegular: DshIconLoadingOutline,
  IconCloseOutlineRegular: DshIconCloseOutline,
  IconCheckCircleOutlineRegular: DshIconCheckCircleOutline,
  IconCheckCircleFillRegular: DshIconCheckCircleFillRegular,
  // info dshmarket 等官方客户端同时兼容新版 Regular 与旧版尺寸后缀导出；
  //      统一复用 IDE 已有 Ant Design 图标，避免缺失时整颗图标被静默跳过。
  IconCodeOutlineRegular: DshIconCodeOutline,
  IconCodeOutline16: DshIconCodeOutline,
  IconCordisPluginOutlineRegular: DshIconCordisPluginOutline,
  IconCordisPluginOutline14: DshIconCordisPluginOutline,
  IconFolderOpenRegular: DshIconFolderOpen,
  IconFolderOpen16: DshIconFolderOpen,
  IconFullscreenOutlineRegular: DshIconFullscreenOutline,
  IconFullscreenOutline16: DshIconFullscreenOutline,
  IconLinkOutlineRegular: DshIconLinkOutline,
  IconLinkOutline14: DshIconLinkOutline,
  IconSearchOutlineRegular: DshIconSearchOutline,
  IconSearchOutline16: DshIconSearchOutline,
  IconCheckOutlineRegular: DshIconCheckOutlineRegular,
  IconChevronLeftOutlineMedium: DshIconChevronLeftOutlineMedium,
  IconChevronLeftOutlineRegular: DshIconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular: DshIconChevronRightOutlineRegular,
  IconChevronsUpDownOutlineRegular: DshIconChevronsUpDownOutlineRegular,
  IconClockOutlineRegular: DshIconClockOutlineRegular,
  IconCloseOutlineMedium: DshIconCloseOutlineMedium,
  IconCopyOutlineRegular: DshIconCopyOutlineRegular,
  IconDownloadOutlineRegular: DshIconDownloadOutlineRegular,
  IconEllipsisOutlineRegular: DshIconEllipsisOutlineRegular,
  IconFlatListOutlineRegular: DshIconFlatListOutlineRegular,
  IconFolderCloseRegular: DshIconFolderCloseRegular,
  IconGlobeOutlineRegular: DshIconGlobeOutlineRegular,
  IconInfoOutlineRegular: DshIconInfoOutlineRegular,
  IconListPenOutlineRegular: DshIconListPenOutlineRegular,
  IconPaperPlaneOutlineRegular: DshIconPaperPlaneOutlineRegular,
  IconPauseOutlineRegular: DshIconPauseOutlineRegular,
  IconPlayOutlineRegular: DshIconPlayOutlineRegular,
  IconPluginPinwheelOutlineRegular: DshIconPluginPinwheelOutlineRegular,
  IconPlusOutlineRegular: DshIconPlusOutlineRegular,
  IconQuestionOutlineRegular: DshIconQuestionOutlineRegular,
  IconRefreshOutlineRegular: DshIconRefreshOutlineRegular,
  IconRemoteConnectionOutlineRegular: DshIconRemoteConnectionOutlineRegular,
  IconRightUpOutlineRegular: DshIconRightUpOutlineRegular,
  IconTrashOutlineRegular: DshIconTrashOutlineRegular,
  IconUploadOutlineMedium: DshIconUploadOutlineMedium,
  IconUserOutlineRegular: DshIconUserOutlineRegular,
  IconWarningOutlineMedium: DshIconWarningOutlineMedium,
  IconWarningTriangleOutlineRegular: DshIconWarningTriangleOutlineRegular,
  CODE_HIGHLIGHT_EXTENSIONS,
  SettingsFormModel,
  settingsNumberField,
  settingsTextField,
};

/** 诊断占位组件的 props 形状（React 元素节点，渲染 null） */
type UnknownPrimitiveProps = Record<string, unknown>;

/**
 * 创建未实现原语的诊断占位组件（渲染 null + 一次性控制台警告）
 *
 * 官方 primitives 组件面体量大（30+），宿主等价层只覆盖实测消费子集；
 * 新插件用到未实现原语时从「渲染崩溃（undefined 组件）」降级为
 * 「可见可查的空渲染」——插件其余部分继续工作，零宿主代码改动。
 *
 * @param name 原语组件名（require 取用的键）
 * @returns 渲染 null 的占位组件
 */
function createUnknownPrimitive(name: string): (props: UnknownPrimitiveProps) => null {
  const warned = { done: false };
  const Placeholder = (_props: UnknownPrimitiveProps): null => {
    if (!warned.done) {
      warned.done = true;
      // info 诊断经 console.warn（插件面板控制台可见），不抛错不阻断渲染
      console.warn(
        `[dsh-primitives] 原语 "${name}" 未在宿主等价层实现，已降级渲染为空（插件其余部分不受影响）`,
      );
    }
    return null;
  };
  Placeholder.displayName = `dsh-primitive-placeholder(${name})`;
  return Placeholder;
}

/**
 * primitives 模块导出（require 表注册用）
 *
 * 已实现的键直取等价组件；未知键经 Proxy 回落诊断占位组件（键缺失不再崩溃）。
 */
export const dshPrimitivesModule: Record<string, unknown> = new Proxy(dshPrimitivesBase, {
  get(target, prop: string | symbol): unknown {
    if (typeof prop === 'symbol' || prop in target) {
      return target[prop as string];
    }
    return createUnknownPrimitive(prop);
  },
  has(target, prop: string | symbol): boolean {
    // info in 检查对任意字符串键返回 true：插件的条件渲染（键存在性判断）保持原语义
    return typeof prop !== 'symbol' || prop in target;
  },
});

/** 图标 props 类型再导出（类型面完整性） */
export type { DshIconProps };
