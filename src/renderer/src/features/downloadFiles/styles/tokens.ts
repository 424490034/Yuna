import { createGlobalStyle } from 'styled-components';

/**
 * 下载中心主题令牌
 * 采用 Motrix 的 oklch 色彩体系，作用域限定在下载窗口内
 */
export const DownloaderTheme = {
  /** 圆角 */
  radius: '10px',
  /** 磁贴圆角 */
  tileRadius: '18px',
  /** 侧栏展开宽度 */
  sidebarWidth: '200px',
  /** 侧栏折叠宽度 */
  sidebarCollapsedWidth: '48px',
  /** 标题栏高度 */
  headerHeight: '56px',
  /** 列表行高 */
  rowHeight: '42px',
  /** 列表表头高度 */
  tableHeaderHeight: '42px',
  /** 字号 */
  fontSize: {
    micro: '10px',
    tiny: '11px',
    small: '12px',
    form: '13px',
    body: '14px',
    large: '16px',
    title: '18px',
    panel: '24px',
    metric: '32px',
  },
  /** 字重 */
  fontWeight: {
    regular: 400,
    medium: 500,
    semibold: 600,
  },
  /** 颜色（供 JS 内联图表等非 CSS 场景使用） */
  color: {
    chartDown: 'hsl(193 83% 50%)',
    chartUp: 'hsl(243 96% 66%)',
    selection: '#e4ebf3',
    focusRing: '#7388a3',
    downloadFill: '#e6f8fc',
    uploadFill: '#f1f0ff',
  },
} as const;

/**
 * 下载中心全局样式
 * 只在下载窗口根节点内注入令牌，避免污染其他窗口
 */
export const DownloaderGlobalStyle = createGlobalStyle`
  .download-center-root {
    --dl-background: oklch(1 0 0);
    --dl-foreground: oklch(0.145 0 0);
    --dl-card: oklch(1 0 0);
    --dl-card-foreground: oklch(0.145 0 0);
    --dl-popover: oklch(1 0 0);
    --dl-popover-foreground: oklch(0.145 0 0);
    --dl-primary: oklch(0.205 0 0);
    --dl-primary-foreground: oklch(0.985 0 0);
    --dl-secondary: oklch(0.97 0 0);
    --dl-secondary-foreground: oklch(0.205 0 0);
    --dl-muted: oklch(0.97 0 0);
    --dl-muted-foreground: oklch(0.556 0 0);
    --dl-accent: oklch(0.97 0 0);
    --dl-accent-foreground: oklch(0.205 0 0);
    --dl-destructive: oklch(0.577 0.245 27.325);
    --dl-border: oklch(0.922 0 0);
    --dl-input: oklch(0.922 0 0);
    --dl-ring: oklch(0.708 0 0);
    --dl-sidebar: oklch(0.985 0 0);
    --dl-sidebar-foreground: oklch(0.145 0 0);
    --dl-sidebar-accent: rgb(0 0 0 / 4%);
    --dl-sidebar-active: rgb(0 0 0 / 9%);
    --dl-tab-background: oklch(0.95 0 0);
    --dl-chart-1: 193 83% 50%;
    --dl-chart-2: 243 96% 66%;
    --dl-download-fill: #e6f8fc;
    --dl-upload-fill: #f1f0ff;
    --dl-selection: #e4ebf3;
    --dl-focus-ring: #7388a3;
    --dl-accent-strong: oklch(0.55 0.18 255);
    --dl-accent-contrast: oklch(1 0 0);
    --dl-radius: 10px;
    --dl-tile-radius: 18px;

    color: var(--dl-foreground);
    background: var(--dl-background);
  }

  body[data-theme='dark'] .download-center-root:not([data-theme]),
  .download-center-root[data-theme='dark'] {
    --dl-background: oklch(0.145 0 0);
    --dl-foreground: oklch(0.985 0 0);
    --dl-card: oklch(0.205 0 0);
    --dl-card-foreground: oklch(0.985 0 0);
    --dl-popover: oklch(0.205 0 0);
    --dl-popover-foreground: oklch(0.985 0 0);
    --dl-primary: oklch(0.922 0 0);
    --dl-primary-foreground: oklch(0.205 0 0);
    --dl-secondary: oklch(0.269 0 0);
    --dl-secondary-foreground: oklch(0.985 0 0);
    --dl-muted: oklch(0.269 0 0);
    --dl-muted-foreground: oklch(0.708 0 0);
    --dl-accent: oklch(0.269 0 0);
    --dl-accent-foreground: oklch(0.985 0 0);
    --dl-destructive: oklch(0.704 0.191 22.216);
    --dl-border: oklch(1 0 0 / 10%);
    --dl-input: oklch(1 0 0 / 15%);
    --dl-ring: oklch(0.556 0 0);
    --dl-sidebar: oklch(0.205 0 0);
    --dl-sidebar-foreground: oklch(0.985 0 0);
    --dl-sidebar-accent: rgb(255 255 255 / 6%);
    --dl-sidebar-active: rgb(255 255 255 / 14%);
    --dl-tab-background: oklch(0.269 0 0);
    --dl-chart-1: 193 83% 55%;
    --dl-chart-2: 243 92% 72%;
    --dl-download-fill: oklch(0.62 0.13 218 / 18%);
    --dl-upload-fill: oklch(0.62 0.2 285 / 18%);
    --dl-selection: #303d50;
    --dl-focus-ring: #97aac4;
    --dl-accent-strong: oklch(0.66 0.17 255);
    --dl-accent-contrast: oklch(0.145 0 0);
  }

  .download-center-root[data-accent='blue'] {
    --dl-accent-strong: oklch(0.55 0.18 255);
    --dl-accent-contrast: oklch(1 0 0);
  }

  .download-center-root[data-accent='teal'] {
    --dl-accent-strong: oklch(0.6 0.13 190);
    --dl-accent-contrast: oklch(1 0 0);
  }

  .download-center-root[data-accent='violet'] {
    --dl-accent-strong: oklch(0.58 0.2 295);
    --dl-accent-contrast: oklch(1 0 0);
  }

  .download-center-root[data-accent='amber'] {
    --dl-accent-strong: oklch(0.72 0.16 70);
    --dl-accent-contrast: oklch(0.2 0 0);
  }

  .download-center-root[data-accent='rose'] {
    --dl-accent-strong: oklch(0.6 0.2 15);
    --dl-accent-contrast: oklch(1 0 0);
  }

  @keyframes dl-speed-shimmer {
    0% {
      background-position: 0% 50%;
    }

    100% {
      background-position: 200% 50%;
    }
  }

  .download-center-root[data-speed-effect='true'] .dl-speed-value {
    background-image: linear-gradient(
      90deg,
      var(--dl-muted-foreground),
      var(--dl-accent-strong),
      var(--dl-muted-foreground)
    );
    background-size: 200% 100%;
    background-clip: text;
    color: transparent;
    -webkit-background-clip: text;
    animation: dl-speed-shimmer 2.4s linear infinite;
  }

  .download-center-root[data-speed-effect='true'][data-reduce-motion='true']
    .dl-speed-value {
    animation: none;
    background: none;
    color: inherit;
    -webkit-text-fill-color: currentcolor;
  }

  .download-center-root[data-reduce-motion='true'] *,
  .download-center-root[data-reduce-motion='true'] *::before,
  .download-center-root[data-reduce-motion='true'] *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }

  @media (prefers-reduced-motion: reduce) {
    .download-center-root *,
    .download-center-root *::before,
    .download-center-root *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }

    .download-center-root[data-speed-effect='true'] .dl-speed-value {
      animation: none;
      background: none;
      color: inherit;
      -webkit-text-fill-color: currentcolor;
    }
  }

  .download-center-root * {
    box-sizing: border-box;
  }

  .download-center-root ::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }

  .download-center-root ::-webkit-scrollbar-track {
    background: transparent;
  }

  .download-center-root ::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--dl-foreground) 30%, transparent);
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: padding-box;
  }

  .download-center-root ::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--dl-foreground) 50%, transparent);
    background-clip: padding-box;
  }

  .download-center-root button,
  .download-center-root input,
  .download-center-root textarea,
  .download-center-root select {
    font-family: inherit;
  }

  .download-center-root .dl-drag-region {
    -webkit-app-region: drag;
  }

  .download-center-root .dl-no-drag {
    -webkit-app-region: no-drag;
  }

  .dl-dropdown .ant-dropdown-menu {
    padding: 4px;
    border-radius: 8px;
    border: 1px solid var(--dl-border);
    background: var(--dl-popover);
    box-shadow: 0 8px 24px rgb(15 23 42 / 12%);
  }

  .dl-dropdown .ant-dropdown-menu-item {
    min-height: 30px;
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--dl-foreground);
  }

  .dl-dropdown .ant-dropdown-menu-item:hover {
    background: var(--dl-accent) !important;
  }

  .dl-dropdown .ant-dropdown-menu-item-disabled {
    color: var(--dl-muted-foreground);
  }

  .dl-dropdown .ant-dropdown-menu-item-divider {
    background: var(--dl-border);
  }

  .dl-dropdown .ant-dropdown-menu-submenu-title {
    min-height: 30px;
    padding: 5px 8px;
    border-radius: 6px;
    font-size: 12px;
  }

  .dl-tooltip .ant-tooltip-inner {
    min-height: 0;
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 11px;
    color: var(--dl-background);
    background: var(--dl-foreground);
  }

  .dl-tooltip .ant-tooltip-arrow::before {
    background: var(--dl-foreground);
  }

  .dl-popover .ant-popover-inner {
    padding: 12px;
    border-radius: 10px;
    border: 1px solid var(--dl-border);
    background: var(--dl-popover);
  }

  .dl-add-task-modal .ant-modal-content,
  .dl-add-task-modal .ant-modal-container,
  .dl-confirm-modal .ant-modal-content,
  .dl-confirm-modal .ant-modal-container,
  .dl-bt-storage-modal .ant-modal-content,
  .dl-bt-storage-modal .ant-modal-container {
    border-radius: 12px;
    border: 1px solid var(--dl-border);
    background: var(--dl-popover);
    color: var(--dl-foreground);
    box-shadow: 0 18px 48px rgb(0 0 0 / 22%);
  }

  .dl-add-task-modal .ant-modal-content,
  .dl-add-task-modal .ant-modal-container {
    padding: 0;
    overflow: hidden;
  }

  .dl-add-task-modal .ant-modal-header,
  .dl-confirm-modal .ant-modal-header {
    padding: 0;
    border: none;
    background: transparent;
  }

  .dl-add-task-modal .ant-modal-header {
    padding: 16px 16px 0;
  }

  .dl-add-task-modal .ant-modal-title {
    color: var(--dl-foreground);
  }

  .dl-add-task-modal .ant-modal-body {
    padding: 0;
    user-select: text;
  }

  .dl-confirm-modal .ant-modal-title,
  .dl-confirm-modal .ant-modal-body,
  .dl-bt-storage-modal .ant-modal-title,
  .dl-bt-storage-modal .ant-modal-body {
    color: var(--dl-foreground);
  }

  .dl-confirm-modal .ant-modal-close,
  .dl-add-task-modal .ant-modal-close,
  .dl-bt-storage-modal .ant-modal-close {
    color: var(--dl-muted-foreground);
  }

  .dl-confirm-modal .ant-modal-footer .ant-btn-default {
    border-color: var(--dl-border);
    background: var(--dl-secondary);
    color: var(--dl-secondary-foreground);
  }

  .dl-confirm-modal .ant-modal-footer .ant-btn-primary {
    border-color: transparent;
    background: var(--dl-primary);
    color: var(--dl-primary-foreground);
  }

  .dl-add-task-modal .ant-form-item {
    margin-bottom: 12px;
  }

  .dl-add-task-modal .ant-form-item-label > label {
    height: auto;
    font-size: 12px;
    color: var(--dl-muted-foreground);
  }

  .dl-add-task-modal .ant-input,
  .dl-add-task-modal .ant-input-affix-wrapper,
  .dl-add-task-modal .ant-select-selector {
    border-radius: 6px;
    border-color: var(--dl-input);
    background: transparent;
    color: var(--dl-foreground);
    font-size: 13px;
    box-shadow: none;
  }

  .dl-add-task-modal .ant-input::placeholder {
    color: var(--dl-muted-foreground);
  }

  .dl-add-task-modal textarea.ant-input {
    min-height: 92px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    line-height: 1.6;
  }

  .dl-add-task-modal .ant-input-number {
    width: 100%;
  }

  /* 弹窗滚动修复：遮罩层内容靠上排列并由 wrap 承担纵向滚动，避免居中弹窗内容超高时顶部被裁切且无法滚动 */
  .download-center-root .ant-modal-wrap {
    display: flex;
    align-items: center;
    align-items: safe center;
    justify-content: center;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 24px 0;
  }

  /* 关闭居中伪元素，避免与 flex 顶部靠上布局冲突 */
  .download-center-root .ant-modal-wrap.ant-modal-centered::before {
    display: none;
  }

  /* 弹窗卡片按内容高度排布，超出窗口时交由 wrap 滚动 */
  .download-center-root .ant-modal {
    top: 0;
    margin: 0 auto;
    flex: 0 0 auto;
  }

  /* 弹窗正文区作为补充滚动容器，内容超高时支持独立滚动 */
  .download-center-root .ant-modal-body {
    min-height: 0;
    overflow-y: auto;
  }
`;
