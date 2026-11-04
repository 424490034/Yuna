/**
 * Edge 浏览器标签页数据结构
 */
export interface BrowserTab {
  /** 标签页唯一标识 */
  id: string;

  /** 页面标题 */
  title: string;

  /** 当前 URL */
  url: string;

  /** 网站图标 */
  favicon?: string;

  /** 是否正在加载 */
  isLoading: boolean;

  /** 是否可后退 */
  canGoBack: boolean;

  /** 是否可前进 */
  canGoForward: boolean;

  /** 创建时间 */
  createdAt: number;

  /** 是否激活 */
  isActive: boolean;
}

/**
 * 标签页管理状态
 */
export interface TabManagerState {
  /** 所有标签页 */
  tabs: BrowserTab[];

  /** 当前激活的标签页 ID */
  activeTabId: string | null;

  /** 浏览历史 */
  history: Record<string, string[]>;
}

/**
 * 标签页创建参数
 */
export interface CreateTabParams {
  /** URL 地址 */
  url?: string;

  /** 是否在后台打开 */
  background?: boolean;

  /** 外部传入的预分配 tabId（来自主进程 edge:create-tab IPC，跳过 edge:reserve-tab-key） */
  tabId?: string;
}

/**
 * 地址栏候选设置
 */
export interface EdgeOmniboxSettings {
  /** 书签候选开关 */
  enableBookmarkSuggestions: boolean;

  /** 历史候选开关 */
  enableHistorySuggestions: boolean;

  /** 标签页候选开关 */
  enableTabSuggestions: boolean;

  /** 地址补全开关 */
  enableUrlCompletion: boolean;

  /** 搜索建议开关 */
  enableSearchSuggestions: boolean;

  /** 候选展示数量 */
  suggestionLimit: number;

  /** 搜索服务商（决定地址栏搜索词跳转目标） */
  searchProvider?: 'bing' | 'google';
}

/**
 * 新窗口打开方式
 */
export type WindowOpenDisposition =
  | 'default'
  | 'foreground'
  | 'background'
  | 'foreground-tab'
  | 'background-tab'
  | 'new-window'
  | 'save-to-disk'
  | 'other'
  | string;

/**
 * 新标签页请求数据
 */
export interface NewTabRequestData {
  /** 要打开的 URL */
  url: string;

  /** 打开方式 */
  disposition: WindowOpenDisposition;

  /** 时间戳 */
  timestamp?: number;

  /** 来源 WebContents ID */
  sourceWebContentsId?: number;
}

/**
 * 标签页更新参数
 */
export interface UpdateTabParams {
  /** 标签页 ID */
  id: string;

  /** 更新的字段 */
  updates: Partial<BrowserTab>;
}

/**
 * 书签节点类型
 */
export type BookmarkNodeType = 'bookmark' | 'folder';

/**
 * 书签打开方式
 */
export type BookmarkOpenDisposition = 'current' | 'new-tab' | 'background';

/**
 * 书签种子项
 */
export interface BookmarkSeedItem {
  /** 显示名称 */
  title: string;

  /** URL 地址 */
  url: string;

  /** 图标 URL */
  icon?: string;
}

/**
 * 书签节点基础信息
 */
export interface BookmarkNodeBase {
  /** 节点唯一标识 */
  id: string;

  /** 节点类型 */
  type: BookmarkNodeType;

  /** 显示名称 */
  title: string;

  /** 父级文件夹 ID */
  parentId: string | null;

  /** 同级排序 */
  order: number;

  /** 创建时间 */
  createdAt: number;

  /** 更新时间 */
  updatedAt: number;
}

/**
 * 书签链接节点
 */
export interface BookmarkLinkNode extends BookmarkNodeBase {
  /** 节点类型 */
  type: 'bookmark';

  /** 书签地址 */
  url: string;

  /** 网站图标 */
  icon?: string;
}

/**
 * 书签文件夹节点
 */
export interface BookmarkFolderNode extends BookmarkNodeBase {
  /** 节点类型 */
  type: 'folder';

  /** 子节点 ID 列表 */
  childrenIds: string[];
}

/**
 * 书签节点联合类型
 */
export type BookmarkNode = BookmarkLinkNode | BookmarkFolderNode;

/**
 * 书签存储结构
 */
export interface BookmarkStore {
  /** 存储版本 */
  version: number;

  /** 书签栏根目录 ID */
  bookmarkBarId: string;

  /** 其他书签根目录 ID */
  otherBookmarksId: string;

  /** 所有节点 */
  nodes: Record<string, BookmarkNode>;
}

/**
 * 书签文件夹选项
 */
export interface BookmarkFolderOption {
  /** 选项标题 */
  label: string;

  /** 选项值 */
  value: string;
}

/**
 * 导入书签节点类型
 */
export type ImportedBookmarkNodeType = 'bookmark' | 'folder';

/**
 * 导入书签基础节点
 */
export interface ImportedBookmarkBaseNode {
  /** 节点唯一标识 */
  id: string;

  /** 节点类型 */
  type: ImportedBookmarkNodeType;

  /** 显示标题 */
  title: string;

  /** 创建时间 */
  addDate?: number;

  /** 修改时间 */
  lastModified?: number;
}

/**
 * 导入书签链接节点
 */
export interface ImportedBookmarkLinkNode extends ImportedBookmarkBaseNode {
  /** 节点类型 */
  type: 'bookmark';

  /** 书签地址 */
  url: string;

  /** 站点图标 */
  icon?: string;
}

/**
 * 导入书签文件夹节点
 */
export interface ImportedBookmarkFolderNode extends ImportedBookmarkBaseNode {
  /** 节点类型 */
  type: 'folder';

  /** 子节点列表 */
  children: ImportedBookmarkNode[];
}

/**
 * 导入书签节点
 */
export type ImportedBookmarkNode = ImportedBookmarkLinkNode | ImportedBookmarkFolderNode;

/**
 * 书签导入结果
 */
export interface BookmarkImportResult {
  /** 导入书签数量 */
  importedBookmarks: number;

  /** 导入文件夹数量 */
  importedFolders: number;

  /** 跳过书签数量 */
  skippedBookmarks: number;

  /** 失败书签数量 */
  failedBookmarks: number;

  /** 目标文件夹ID */
  targetFolderId: string;
}

/**
 * 历史记录日期分组
 */
export interface EdgeHistoryGroup<TItem = unknown> {
  /** 分组标题 */
  title: string;

  /** 日期键 */
  dateKey: string;

  /** 分组记录 */
  items: TItem[];
}

/** Edge Electron 页面键 */
export enum EdgeElectronPageKey {
  Browser = 'browser',
  Settings = 'settings',
}
