/**
 * Artifact 面板状态管理
 * 管理右侧文件预览面板的展开/关闭、标签页切换和聚焦文件
 */
import { create } from 'zustand';
import type { FileContentType, GeneratedFile, GeneratedFileBaseline } from '../lib/generated-files';

/* 文件预览目标（面板聚焦的文件信息） */
export interface FilePreviewTarget {
  filePath: string;
  fileName: string;
  ext: string;
  mimeType: string;
  contentType: FileContentType;
  action?: 'created' | 'modified';
  fullContent?: string;
  edits?: Array<{ old: string; new: string }>;
  baseline?: GeneratedFileBaseline;
}

/* 面板标签页类型 */
export type ArtifactTab = 'preview' | 'source' | 'changes' | 'browser';

/* 变更焦点（用于 Changes 标签页滚动到指定文件） */
export interface ChangeFocus {
  relativePath: string;
  turnId?: string;
}

/* WebBrowser 导航请求 */
export interface WebBrowserNavigation {
  id: number;
  url: string;
}

/* Artifact 面板状态接口 */
interface ArtifactPanelState {
  /* 面板是否打开 */
  open: boolean;
  /* 当前激活的标签页 */
  tab: ArtifactTab;
  /* 当前聚焦的文件 */
  focusedFile: FilePreviewTarget | null;
  /* 当前聚焦的变更（Changes 标签页） */
  focusedChange: ChangeFocus | null;
  /* 面板宽度百分比 */
  widthPct: number;
  /* 所有生成文件列表（当前会话） */
  files: GeneratedFile[];
  /* WebBrowser 覆盖层是否打开 */
  webBrowserOpen: boolean;
  /* WebBrowser 当前 URL */
  webBrowserUrl: string | null;
  /* WebBrowser 导航请求（用于导航到新 URL） */
  webBrowserNavigation: WebBrowserNavigation | null;
  /* WebBrowser 导航请求 ID 计数器 */
  webBrowserNavigationId: number;
  /* WebBrowser 锚点 DOM 元素 */
  webBrowserAnchor: HTMLElement | null;
  /* 打开面板并聚焦指定文件，或通过变更焦点（v0.5.3 兼容）聚焦 Changes 标签页 */
  openChanges: (fileOrFocus: FilePreviewTarget | ChangeFocus) => void;
  /* 打开面板并预览指定文件 */
  openPreview: (file: FilePreviewTarget) => void;
  /* 打开面板并聚焦到浏览器标签 */
  openBrowser: () => void;
  /* 设置变更焦点 */
  setFocusedChange: (focus: ChangeFocus | null) => void;
  /* 关闭面板 */
  closePanel: () => void;
  /* 切换标签页 */
  setTab: (tab: ArtifactTab) => void;
  /* 设置面板宽度 */
  setWidthPct: (pct: number) => void;
  /* 设置当前会话的所有生成文件 */
  setFiles: (files: GeneratedFile[]) => void;
  /* 清空所有状态 */
  reset: () => void;
  /* 打开内置浏览器覆盖层并导航到指定 URL */
  openWebBrowser: (url: string) => void;
  /* 关闭内置浏览器覆盖层 */
  closeWebBrowser: () => void;
  /* 注册 WebBrowser 锚点 DOM 元素 */
  setWebBrowserAnchor: (anchor: HTMLElement | null) => void;
}

/* 面板宽度限制范围 */
const MIN_WIDTH_PCT = 28;
const MAX_WIDTH_PCT = 70;
const DEFAULT_WIDTH_PCT = 45;

/* 从 localStorage 恢复面板宽度 */
function loadWidthPct(): number {
  try {
    const stored = window.localStorage.getItem('yuanx:artifact-panel-width');
    if (stored) {
      const pct = Number(stored);
      if (!isNaN(pct) && pct >= MIN_WIDTH_PCT && pct <= MAX_WIDTH_PCT) return pct;
    }
  } catch { /* 忽略 */ }
  return DEFAULT_WIDTH_PCT;
}

/* 持久化面板宽度到 localStorage */
function saveWidthPct(pct: number): void {
  try {
    window.localStorage.setItem('yuanx:artifact-panel-width', String(pct));
  } catch { /* 忽略 */ }
}

/* 将 GeneratedFile 转为 FilePreviewTarget */
export function generatedFileToTarget(file: GeneratedFile): FilePreviewTarget {
  return {
    filePath: file.filePath,
    fileName: file.fileName,
    ext: file.ext,
    mimeType: file.mimeType,
    contentType: file.contentType,
    action: file.action,
    fullContent: file.fullContent,
    edits: file.edits,
    baseline: file.baseline,
  };
}

/* Artifact 面板 Store */
export const useArtifactPanelStore = create<ArtifactPanelState>((set) => ({
  open: false,
  tab: 'preview',
  focusedFile: null,
  focusedChange: null,
  widthPct: loadWidthPct(),
  files: [],
  webBrowserOpen: false,
  webBrowserUrl: null,
  webBrowserNavigation: null,
  webBrowserNavigationId: 0,
  webBrowserAnchor: null,
  openChanges: (fileOrFocus: FilePreviewTarget | ChangeFocus) => {
    const isFocus = typeof fileOrFocus === 'object' && fileOrFocus !== null && 'relativePath' in fileOrFocus && !('filePath' in fileOrFocus);
    if (isFocus) {
      set({ open: true, focusedChange: fileOrFocus as ChangeFocus, tab: 'changes' });
    } else {
      set({ open: true, focusedFile: fileOrFocus as FilePreviewTarget, tab: 'changes' });
    }
  },
  openPreview: (file: FilePreviewTarget) => set({ open: true, focusedFile: file, tab: 'preview' }),
  openBrowser: () => set({ open: true, tab: 'browser' }),
  setFocusedChange: (focus: ChangeFocus | null) => set({ focusedChange: focus }),
  closePanel: () => set({ open: false, focusedFile: null, focusedChange: null }),
  setTab: (tab: ArtifactTab) => set({ tab }),
  setWidthPct: (pct: number) => {
    const clamped = Math.min(MAX_WIDTH_PCT, Math.max(MIN_WIDTH_PCT, pct));
    saveWidthPct(clamped);
    set({ widthPct: clamped });
  },
  setFiles: (files: GeneratedFile[]) => set({ files }),
  reset: () => set({ open: false, tab: 'preview', focusedFile: null, focusedChange: null, files: [] }),
  openWebBrowser: (url: string) => set((state) => {
    const navigationId = state.webBrowserNavigationId + 1;
    return {
      webBrowserOpen: true,
      webBrowserUrl: url,
      webBrowserNavigation: { id: navigationId, url },
      webBrowserNavigationId: navigationId,
    };
  }),
  closeWebBrowser: () => set({
    webBrowserOpen: false,
    webBrowserUrl: null,
    webBrowserNavigation: null,
  }),
  setWebBrowserAnchor: (anchor: HTMLElement | null) => set({ webBrowserAnchor: anchor }),
}));
