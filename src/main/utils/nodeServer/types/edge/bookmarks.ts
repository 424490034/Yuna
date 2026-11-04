import type { BookmarkNode, BookmarkStore } from '../../../../../renderer/src/features/edgeElectron/types';

// info Edge书签节点类型
export type EdgeBookmarkNodeType = 'bookmark' | 'folder';

// info Edge书签节点数据库模型
export interface EdgeBookmarkNodeModel {
  // info 节点唯一标识
  id: string;
  // info 节点类型
  type: EdgeBookmarkNodeType;
  // info 显示标题
  title: string;
  // info 书签链接
  url?: string;
  // info 站点图标
  icon?: string;
  // info 父级节点ID
  parentId: string | null;
  // info 同级排序
  order: number;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info Edge书签树响应模型
export type EdgeBookmarkTreeResponse = BookmarkStore;

// info Edge书签导入链接节点
export interface EdgeBookmarkImportLinkNode {
  // info 节点唯一标识
  id: string;
  // info 节点类型
  type: 'bookmark';
  // info 显示标题
  title: string;
  // info 书签链接
  url: string;
  // info 站点图标
  icon?: string;
  // info 创建时间
  addDate?: number;
  // info 修改时间
  lastModified?: number;
}

// info Edge书签导入文件夹节点
export interface EdgeBookmarkImportFolderNode {
  // info 节点唯一标识
  id: string;
  // info 节点类型
  type: 'folder';
  // info 显示标题
  title: string;
  // info 创建时间
  addDate?: number;
  // info 修改时间
  lastModified?: number;
  // info 子节点列表
  children: EdgeBookmarkImportNode[];
}

// info Edge书签导入节点
export type EdgeBookmarkImportNode =
  | EdgeBookmarkImportLinkNode
  | EdgeBookmarkImportFolderNode;

// info Edge书签导入结果
export interface EdgeBookmarkImportResult {
  // info 导入书签数量
  importedBookmarks: number;
  // info 导入文件夹数量
  importedFolders: number;
  // info 跳过书签数量
  skippedBookmarks: number;
  // info 失败书签数量
  failedBookmarks: number;
  // info 目标文件夹ID
  targetFolderId: string;
}

// info Edge书签查询请求
export type EdgeBookmarksQueryRequest = Record<string, never>;

// info Edge书签保存请求
export interface EdgeBookmarksSaveRequest {
  // info 书签ID
  id?: string;
  // info 书签标题
  title: string;
  // info 书签链接
  url: string;
  // info 父级节点ID
  parentId: string;
  // info 站点图标
  icon?: string;
}

// info Edge文件夹创建请求
export interface EdgeBookmarksFolderCreateRequest {
  // info 文件夹标题
  title: string;
  // info 父级节点ID
  parentId: string;
}

// info Edge文件夹更新请求
export interface EdgeBookmarksFolderUpdateRequest {
  // info 文件夹ID
  folderId: string;
  // info 文件夹标题
  title: string;
}

// info Edge书签删除请求
export interface EdgeBookmarksDeleteRequest {
  // info 节点ID
  nodeId: string;
}

// info Edge书签排序请求
export interface EdgeBookmarksReorderRequest {
  // info 父级节点ID
  parentId: string;
  // info 排序后节点ID列表
  orderedIds: string[];
}

// info Edge书签导入请求
export interface EdgeBookmarksImportRequest {
  // info 目标父级节点ID
  targetParentId?: string;
  // info 批次文件夹标题
  batchTitle: string;
  // info 导入节点列表
  nodes: EdgeBookmarkImportNode[];
}

// info Edge书签导入响应
export interface EdgeBookmarksImportResponse {
  // info 导入结果
  result: EdgeBookmarkImportResult;
  // info 最新书签树
  store: EdgeBookmarkTreeResponse;
}

// info Edge书签节点转换结果
export interface EdgeBookmarkBuildResult {
  // info 书签树
  store: EdgeBookmarkTreeResponse;
  // info 节点列表
  nodes: BookmarkNode[];
}
