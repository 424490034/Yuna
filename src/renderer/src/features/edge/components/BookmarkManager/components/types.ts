import {
  BookmarkImportResult,
  BookmarkLinkNode,
  BookmarkNode,
  BookmarkOpenDisposition,
} from '../../../types';

/**
 * 书签排序节点
 */
export type SortableManagerNode = BookmarkNode;

/**
 * 书签管理组件属性
 */
export interface BookmarkManagerProps {
  /** 是否显示 */
  open: boolean;

  /** 书签栏根目录 ID */
  bookmarkBarId: string;

  /** 草稿父级目录 ID */
  draftParentId: string;

  /** 所有书签节点 */
  bookmarkItems: BookmarkLinkNode[];

  /** 获取子节点 */
  getChildren: (parentId: string) => BookmarkNode[];

  /** 删除节点 */
  onDeleteNode: (nodeId: string) => Promise<void>;

  /** 打开书签 */
  onOpenBookmark: (bookmark: BookmarkLinkNode, disposition: BookmarkOpenDisposition) => void;

  /** 重排节点 */
  onReorder: (parentId: string, orderedIds: string[]) => Promise<void>;

  /** 导入书签 */
  onImportBookmarks: (htmlText: string) => Promise<BookmarkImportResult>;

  /** 导出书签 */
  onExportBookmarks: () => Promise<string>;

  /** 添加当前标签页 */
  onAddCurrentTab: () => void;

  /** 关闭管理面板 */
  onClose: () => void;
}
