import type { DocumentType } from '../types/document';

/**
 * 菜单标识类型
 */
export type MenuKey = 'file' | 'edit' | 'view';

/**
 * 顶部菜单项配置
 */
export interface NotepadMenuItem {
  /** 菜单标识 */
  key: MenuKey;

  /** 菜单名称 */
  label: string;
}

/**
 * 顶部菜单列表
 */
export const NOTEPAD_MENUS: NotepadMenuItem[] = [
  { key: 'file', label: '文件' },
  { key: 'edit', label: '编辑' },
  { key: 'view', label: '视窗' },
];

/**
 * 视窗菜单项标识
 */
export type ViewMenuKey = 'theme-light-card' | 'theme-dark' | 'theme-warm';

/**
 * 文件菜单项标识
 */
export type FileMenuKey =
  | 'new'
  | 'new-txt'
  | 'new-markdown'
  | 'new-work'
  | 'open'
  | 'save'
  | 'save-as'
  | 'save-all'
  | 'close-tab'
  | 'exit';

/**
 * 编辑菜单项标识
 */
export type EditMenuKey =
  'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'select-all' | 'find';

/**
 * 文件菜单项配置
 */
export interface FileMenuItemConfig {
  /** 菜单项标识（分隔符使用 separator-x） */
  key: string;

  /** 显示文本 */
  label: string;

  /** 是否为分隔符 */
  isSeparator?: boolean;

  /** 是否禁用 */
  disabled?: boolean;

  /** 子菜单项 */
  children?: FileMenuItemConfig[];
}

/**
 * 新建子菜单项
 */
const NEW_SUBMENU_ITEMS: FileMenuItemConfig[] = [
  { key: 'new-txt', label: '文本文件' },
  { key: 'new-markdown', label: 'Markdown' },
  { key: 'new-work', label: 'Work（预留）', disabled: true },
];

/**
 * 文件菜单项列表
 */
export const FILE_MENU_ITEMS: FileMenuItemConfig[] = [
  { key: 'new', label: '新建', children: NEW_SUBMENU_ITEMS },
  { key: 'separator-1', label: '', isSeparator: true },
  { key: 'open', label: '打开...' },
  { key: 'save', label: '保存' },
  { key: 'save-as', label: '另存为...' },
  { key: 'save-all', label: '全部保存' },
  { key: 'separator-2', label: '', isSeparator: true },
  { key: 'close-tab', label: '关闭选项卡' },
  { key: 'exit', label: '退出' },
];

/**
 * 编辑菜单项列表
 */
export const EDIT_MENU_ITEMS: FileMenuItemConfig[] = [
  { key: 'undo', label: '撤销' },
  { key: 'redo', label: '重做' },
  { key: 'separator-1', label: '', isSeparator: true },
  { key: 'cut', label: '剪切' },
  { key: 'copy', label: '复制' },
  { key: 'paste', label: '粘贴' },
  { key: 'separator-2', label: '', isSeparator: true },
  { key: 'select-all', label: '全选' },
  { key: 'separator-3', label: '', isSeparator: true },
  { key: 'find', label: '查找...' },
];

/**
 * 新建菜单项标识到文档类型的映射
 */
export const NEW_MENU_TO_DOC_TYPE: Record<string, DocumentType> = {
  'new-txt': 'txt',
  'new-markdown': 'markdown',
  'new-work': 'work',
};

/**
 * 文件后缀到文档类型的映射
 */
export const FILE_EXT_TO_DOC_TYPE: Record<string, DocumentType> = {
  txt: 'txt',
  md: 'markdown',
  markdown: 'markdown',
  work: 'work',
};

/**
 * 根据文件后缀推断文档类型
 */
export const inferDocTypeFromExt = (filePath: string): DocumentType => {
  /** 提取文件后缀（小写） */
  const ext = filePath.toLowerCase().split('.').pop() || '';

  return FILE_EXT_TO_DOC_TYPE[ext] || 'txt';
};

/**
 * 文档类型对应的默认文件标题
 */
export const DOC_TYPE_DEFAULT_TITLE: Record<DocumentType, string> = {
  txt: '无标题',
  markdown: '未命名.md',
  work: '未命名.work',
};
