/**
 * 文档类型枚举
 */
export type DocumentType = 'txt' | 'markdown' | 'work';

/**
 * 记事本文档标签页
 */
export interface NotepadTab {
  /** 标签页唯一标识 */
  id: string;

  /** 文档标题 */
  title: string;

  /** 文档类型 */
  type: DocumentType;

  /** 文档内容 */
  content: string;

  /** 已保存的文件路径 */
  filePath?: string;

  /** 是否有未保存修改 */
  isDirty: boolean;

  /** 是否激活 */
  isActive: boolean;

  /** 创建时间戳 */
  createdAt: number;
}

/**
 * 创建标签页参数
 */
export interface CreateTabParams {
  /** 文档类型 */
  type?: DocumentType;

  /** 文档标题 */
  title?: string;

  /** 初始内容 */
  content?: string;

  /** 文件路径 */
  filePath?: string;
}

/**
 * 查找选项
 */
export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

/**
 * 编辑器命令接口
 * 用于 NotepadContent 通过 ref 调用页面组件的编辑器命令
 */
export interface EditorCommands {
  /** 撤销 */
  undo: () => void;
  /** 重做 */
  redo: () => void;
  /** 查找下一个匹配项 */
  findNext: (query: string) => void;
  /** 查找上一个匹配项 */
  findPrev: (query: string) => void;
  /** 关闭查找 */
  findClose: () => void;
  /** 设置查找选项 */
  setSearchOptions: (options: SearchOptions) => void;
}
