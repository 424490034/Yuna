/// <reference types="vite/client" />
import type * as React from 'react';
import type { AutoUpdateStatus } from './ipcTypes';
import type { SettingsChangePayload } from '../hooks/settingsChangePatch';

/** yunaShell 独立窗口 webview 元素扩展 */
export interface YunaShellWebviewElement extends HTMLElement {
  canGoBack(): boolean;
  canGoForward(): boolean;
  capturePage(): Promise<{
    toDataURL(): string;
    getSize(): { width: number; height: number };
  }>;
  executeJavaScript<T = unknown>(code: string, userGesture?: boolean): Promise<T>;
  getWebContentsId(): number;
  goBack(): void;
  goForward(): void;
  getUserAgent(): string;
  reload(): void;
  setUserAgent(userAgent: string): void;
  stop(): void;
  getURL(): string;
  loadURL(url: string, options?: Record<string, unknown>): Promise<void>;
}

/** Git 命令事件载荷（与主进程 gitLogBuffer 条目同构） */
export interface GitCommandEventPayload {
  /** 仓库根标识（main 或参考项目 rootKey） */
  rootKey?: string;
  /** 执行阶段：start 命令开始 / end 命令结束 */
  phase?: 'start' | 'end';
  /** 完整命令回显（形如 `git add -- src/a.ts`） */
  command?: string;
  /** 实际传给 git 的参数数组 */
  args?: string[];
  /** 执行耗时（ms） */
  durationMs?: number;
  /** 标准输出原文 */
  stdout?: string;
  /** 标准错误原文 */
  stderr?: string;
  /** 进程退出码；spawn 失败时为 null */
  exitCode?: number | null;
  /** stderr 归类出的语义错误码 */
  errorCode?: string;
  /** 是否执行成功（start 阶段缺省） */
  ok?: boolean;
  /** 记录时间戳（ms） */
  timestamp?: number;
}

/**
 * yunaShell 渲染进程 API
 * Electron 模式由 preload 注入；浏览器模式由 features/yuna/mock 注入同接口实现
 */
export interface YunaShellAPI {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  setUnreadBadgeCount?(count: number): Promise<unknown>;
  getPathForFile?(file: File): string | null;
  subscribeChat(callback: (payload: unknown) => void): () => void;
  /** 布局窗口尺寸 / 折叠状态变更通知（fixed 元素场景） */
  subscribeLayout?(callback: () => void): () => void;
  subscribeThemeMode?(callback: (payload: unknown) => void): () => void;
  /** 主进程设置变更广播（携带域集合/版本/补丁，接收端本地合并回显） */
  subscribeSettingsChanged?(callback: (payload: SettingsChangePayload) => void): () => void;
  /** IDE 窗口打开参数推送（Dock 拖放项目路径，单例复用窗口时联动切换工作区） */
  subscribeIdeOpenParams?(
    callback: (payload: { projectPath?: string; filePath?: string }) => void,
  ): () => void;
  /** 工作区文件索引就绪通知（带规范化 workspace root） */
  subscribeWorkspaceFileIndexReady?(callback: (workspaceRootNorm: string) => void): () => void;
  /** 工作区文件系统变更推送（rootKey 标识变更根，paths 为相对变更路径；资源管理器自动刷新与打开 tab 精确对账用） */
  subscribeWorkspaceFsChanged?(
    callback: (payload: { rootKey?: string; paths?: string[] }) => void,
  ): () => void;
  /** 工作区参考项目增删推送（跨窗口同步根清单；资源管理器自动刷新用） */
  subscribeWorkspaceRefsChanged?(callback: () => void): () => void;
  /** 用量统计版本变更推送（用量数据写入后版本递增；用量面板据此重取） */
  subscribeUsageStatsChanged?(callback: (payload: { version?: number }) => void): () => void;
  /** 会话变更推送（删除/新建/重命名/置顶/模型覆盖写后广播；侧栏分组与其它窗口据此刷新列表） */
  subscribeThreadsChanged?(
    callback: (payload: {
      /** 变更原因 */
      reason?: 'created' | 'renamed' | 'deleted' | 'pinned' | 'model';
      /** 受影响线程 id */
      threadId?: string;
      /** 归属工作区身份键（缺省表示不限定） */
      workspaceRoot?: string | null;
      /** 发起窗口 id（同口径广播可忽略，发起窗口已有本地刷新链） */
      sourceWinId?: string;
    }) => void,
  ): () => void;
  /** 工作区大文件导入进度推送（分片复制/校验阶段） */
  subscribeWorkspaceTransferProgress?(
    callback: (payload: {
      id?: string;
      name?: string;
      copiedBytes?: number;
      totalBytes?: number;
      percent?: number;
      phase?: 'copy' | 'verify' | 'done';
    }) => void,
  ): () => void;
  /** LSP 诊断推送（语言服务器 publishDiagnostics 实时广播；uri 为 file 协议，诊断 1 起始坐标） */
  subscribeLspDiagnostics?(
    callback: (payload: {
      uri?: string;
      diagnostics?: Array<{
        line?: number;
        character?: number;
        endLine?: number;
        endCharacter?: number;
        message?: string;
        severity?: string;
      }>;
    }) => void,
  ): () => void;
  /** Git 命令开始/结束推送（SCM 进度条与 Git 日志实时流数据源） */
  subscribeGitCommand?(callback: (payload: GitCommandEventPayload) => void): () => void;
  /** 插件运行时状态变更通知 */
  subscribePluginsChanged?(callback: () => void): () => void;
  /** 插件运行态失效广播（LLM 适配器/模型目录变化时由主进程推送，仅作刷新信号） */
  subscribePluginRuntimeChanged?(callback: () => void): () => void;
  /** 扩展列表/状态变更推送（安装、卸载、启停后刷新面板） */
  subscribeExtensionsChanged?(callback: (payload: unknown) => void): () => void;
  /** 扩展安装进度推送（下载字节数，驱动行内进度条） */
  subscribeExtensionsInstallProgress?(callback: (payload: unknown) => void): () => void;
  /** 扩展设置变更推送（宿主开关 / 扩展配置写入后跨窗口刷新） */
  subscribeExtensionsSettingsChanged?(callback: (payload: unknown) => void): () => void;
  subscribeBrowserNewWindow?(callback: (payload: { url: string; disposition?: string }) => void): () => void;
  /** 主进程 Google 登录强拦截通知（外开成功/失败） */
  subscribeGoogleLoginExternal?(
    callback: (payload: { url?: string; error?: string | null }) => void,
  ): () => void;
  /** 浏览器控制事件推送 */
  subscribeBrowserControl?(callback: (payload: unknown) => void): () => void;
  /** 终端会话数据推送 */
  subscribeTerminalSessionData?(callback: (id: string, data: string, seq: number) => void): () => void;
  /** 终端会话认证提示（password/passphrase） */
  subscribeTerminalSessionAuthPrompt?(
    callback: (
      id: string,
      prompt: { prompt: string; kind: 'password' | 'passphrase'; seq: number } | null,
    ) => void,
  ): () => void;
  subscribeTerminalSessionExit?(callback: (id: string, code: unknown) => void): () => void;
  subscribeTerminalSessionListChanged?(callback: () => void): () => void;
  /** 打开设置页导航请求（Shell / 快捷键） */
  subscribeOpenSettingsNav?(callback: (nav: string) => void): () => void;
  subscribeComposerAppendDraft?(callback: (payload: { text?: string } | string) => void): () => void;
  subscribeCaptureAnalysisDispatch?(
    callback: (payload: {
      prompt?: string;
      mode?: string;
      sourceUrl?: string;
      scope?: string;
    }) => void,
  ): () => void;
  subscribeTrayCommand?(callback: (payload: { command?: string }) => void): () => void;
  /** 自动更新状态推送（AutoUpdateStatus 联合类型，见 ipcTypes） */
  subscribeAutoUpdateStatus?(callback: (payload: AutoUpdateStatus) => void): () => void;
}

declare global {
  interface Window {
    yunaShell?: YunaShellAPI;
    /** 独立 tab 关闭调试日志 */
    __voidShellTabCloseLog?: Array<{ iso: string; tag: string; detail: Record<string, unknown> }>;
  }
}

/** JSX webview 声明（浏览器 mock 模式下不渲染真实 webview） */
declare global {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.WebViewHTMLAttributes<YunaShellWebviewElement>, YunaShellWebviewElement>;
    }
  }
}

export {};
