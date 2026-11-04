import type { Knex } from 'knex';
import { StoreStorageKey } from '../../../../consts';
import type {
  BookmarkFolderNode,
  BookmarkLinkNode,
  BookmarkNode,
  BookmarkStore,
} from '../../../../../renderer/src/features/edgeElectron/types';
import type {
  EdgeBookmarkImportNode,
  EdgeBookmarkImportResult,
  EdgeBookmarkNodeModel,
} from '../../types/edge/bookmarks';
import { ListModel } from '../listModel';

const BOOKMARK_STORE_VERSION = 1;
const BOOKMARK_BAR_ID = 'edge-bookmarks-bar';
const OTHER_BOOKMARKS_ID = 'edge-other-bookmarks';

const getFaviconUrl = (url: string): string => {
  try {
    const urlObj = new URL(url);

    return `${urlObj.origin}/favicon.ico`;
  } catch {
    return '';
  }
};

const createBookmarkId = (): string => {
  return `bookmark-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
};

const createFolderNode = (
  id: string,
  title: string,
  parentId: string | null,
  order: number,
  now: number,
): EdgeBookmarkNodeModel => {
  return {
    id,
    type: 'folder',
    title,
    parentId,
    order,
    createTime: now,
    updateTime: now,
  };
};

const isValidBookmarkUrl = (url: string): boolean => {
  try {
    const urlObj = new URL(url);

    return ['http:', 'https:'].includes(urlObj.protocol);
  } catch {
    return false;
  }
};

class EdgeBookmarkStoreClass extends ListModel {
  // info Edge书签节点表名
  modelKey = StoreStorageKey.EdgeBookmarkNodeStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      await this.ensureRootFolders();
      await this.moveOtherBookmarksToBookmarkBar();
      await this.clearDefaultBookmarks();
    });
  }

  // info 初始化Edge书签节点表
  async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('type').notNullable();
        table.string('title').notNullable();
        table.text('url').nullable();
        table.text('icon').nullable();
        table.string('parentId').nullable();
        table.integer('order').notNullable();
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['parentId', 'order'], 'idx_edge_bookmark_parent_order');
        table.index(['type'], 'idx_edge_bookmark_type');
        table.index(['url'], 'idx_edge_bookmark_url');
      },
    });
  }

  // info 查询所有书签节点模型
  private async queryAllNodes(): Promise<EdgeBookmarkNodeModel[]> {
    const result = await this.querySql<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 100000,
      orderBy: ['order', 'asc'],
    });

    return result.list;
  }

  // info 确保两个固定根目录存在
  private async ensureRootFolders() {
    const now = Date.now();
    const nodes = await this.queryAllNodes();
    const nodeIds = new Set(nodes.map((node) => node.id));
    const rootNodes: EdgeBookmarkNodeModel[] = [];

    if (!nodeIds.has(BOOKMARK_BAR_ID)) {
      rootNodes.push(createFolderNode(BOOKMARK_BAR_ID, '书签栏', null, 0, now));
    }

    if (!nodeIds.has(OTHER_BOOKMARKS_ID)) {
      rootNodes.push(createFolderNode(OTHER_BOOKMARKS_ID, '其他书签', null, 1, now));
    }

    if (rootNodes.length > 0) {
      await this.insertSql<EdgeBookmarkNodeModel>({
        name: this.modelKey,
        data: rootNodes,
      });
    }
  }

  // info 将其他书签内容迁移到书签栏
  private async moveOtherBookmarksToBookmarkBar() {
    const nodes = await this.queryAllNodes();
    const otherChildren = nodes.filter((node) => node.parentId === OTHER_BOOKMARKS_ID);

    if (otherChildren.length === 0) {
      return;
    }

    let nextOrder = await this.queryNextOrder(BOOKMARK_BAR_ID);

    for (const node of otherChildren) {
      await this.updateSql<Partial<EdgeBookmarkNodeModel>>({
        name: this.modelKey,
        id: node.id,
        data: {
          parentId: BOOKMARK_BAR_ID,
          order: nextOrder,
          updateTime: Date.now(),
        },
      });
      nextOrder += 1;
    }

    await this.normalizeParentOrder(BOOKMARK_BAR_ID);
    await this.normalizeParentOrder(OTHER_BOOKMARKS_ID);
  }

  // info 清理旧版内置默认书签
  private async clearDefaultBookmarks() {
    const nodes = await this.queryAllNodes();
    const defaultBookmarks = nodes.filter(
      (node) => node.type === 'bookmark' && node.id.startsWith('default-bookmark-'),
    );
    const parentIds = Array.from(
      new Set(defaultBookmarks.map((node) => node.parentId).filter((parentId): parentId is string => Boolean(parentId))),
    );

    for (const node of defaultBookmarks) {
      await this.deleteSql({
        name: this.modelKey,
        where: ['id', '=', node.id],
      });
    }

    for (const parentId of parentIds) {
      await this.normalizeParentOrder(parentId);
    }
  }

  // info 将数据库节点组装为前端书签树
  private buildStore(nodes: EdgeBookmarkNodeModel[]): BookmarkStore {
    const storeNodes: Record<string, BookmarkNode> = {};
    const childrenMap = new Map<string, EdgeBookmarkNodeModel[]>();

    nodes.forEach((node) => {
      if (node.parentId) {
        const children = childrenMap.get(node.parentId) || [];
        children.push(node);
        childrenMap.set(node.parentId, children);
      }
    });

    nodes.forEach((node) => {
      if (node.type === 'folder') {
        const children = (childrenMap.get(node.id) || [])
          .sort((prev, next) => prev.order - next.order)
          .map((child) => child.id);
        const folderNode: BookmarkFolderNode = {
          id: node.id,
          type: 'folder',
          title: node.title,
          parentId: node.parentId,
          order: node.order,
          createdAt: node.createTime,
          updatedAt: node.updateTime,
          childrenIds: children,
        };
        storeNodes[node.id] = folderNode;
        return;
      }

      const bookmarkNode: BookmarkLinkNode = {
        id: node.id,
        type: 'bookmark',
        title: node.title,
        url: node.url || '',
        icon: node.icon || undefined,
        parentId: node.parentId,
        order: node.order,
        createdAt: node.createTime,
        updatedAt: node.updateTime,
      };
      storeNodes[node.id] = bookmarkNode;
    });

    return {
      version: BOOKMARK_STORE_VERSION,
      bookmarkBarId: BOOKMARK_BAR_ID,
      otherBookmarksId: OTHER_BOOKMARKS_ID,
      nodes: storeNodes,
    };
  }

  // info 查询数据库书签树
  async queryTree(): Promise<BookmarkStore> {
    await this.ensureRootFolders();
    await this.moveOtherBookmarksToBookmarkBar();
    await this.clearDefaultBookmarks();
    const nodes = await this.queryAllNodes();

    return this.buildStore(nodes);
  }

  // info 查询父级下一个排序值
  private async queryNextOrder(parentId: string): Promise<number> {
    const result = await this.querySql<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 100000,
      where: ['parentId', '=', parentId],
    });

    return result.total;
  }

  // info 保存书签
  async saveBookmark(params: {
    id?: string;
    title: string;
    url: string;
    parentId: string;
    icon?: string;
  }): Promise<BookmarkStore> {
    const now = Date.now();
    const parent = await this.getSqlById<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      id: params.parentId,
    });

    if (parent?.type !== 'folder') {
      throw new Error('父级文件夹不存在');
    }

    if (!isValidBookmarkUrl(params.url)) {
      throw new Error('书签URL无效');
    }

    if (params.id) {
      const current = await this.getSqlById<EdgeBookmarkNodeModel>({
        name: this.modelKey,
        id: params.id,
      });

      if (!current || current.type !== 'bookmark') {
        throw new Error('书签不存在');
      }

      await this.updateSql<Partial<EdgeBookmarkNodeModel>>({
        name: this.modelKey,
        id: params.id,
        data: {
          title: params.title,
          url: params.url,
          icon: params.icon || getFaviconUrl(params.url),
          parentId: params.parentId,
          updateTime: now,
        },
      });
    } else {
      const order = await this.queryNextOrder(params.parentId);
      await this.insertSql<EdgeBookmarkNodeModel>({
        name: this.modelKey,
        data: {
          id: createBookmarkId(),
          type: 'bookmark',
          title: params.title,
          url: params.url,
          icon: params.icon || getFaviconUrl(params.url),
          parentId: params.parentId,
          order,
          createTime: now,
          updateTime: now,
        },
      });
    }

    return await this.queryTree();
  }

  // info 创建文件夹
  async createFolder(params: { title: string; parentId: string }): Promise<BookmarkStore> {
    const now = Date.now();
    const parent = await this.getSqlById<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      id: params.parentId,
    });

    if (parent?.type !== 'folder') {
      throw new Error('父级文件夹不存在');
    }

    await this.insertSql<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      data: {
        id: createBookmarkId(),
        type: 'folder',
        title: params.title,
        parentId: params.parentId,
        order: await this.queryNextOrder(params.parentId),
        createTime: now,
        updateTime: now,
      },
    });

    return await this.queryTree();
  }

  // info 更新文件夹标题
  async updateFolder(params: { folderId: string; title: string }): Promise<BookmarkStore> {
    const current = await this.getSqlById<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      id: params.folderId,
    });

    if (!current || current.type !== 'folder') {
      throw new Error('文件夹不存在');
    }

    await this.updateSql<Partial<EdgeBookmarkNodeModel>>({
      name: this.modelKey,
      id: params.folderId,
      data: {
        title: params.title,
        updateTime: Date.now(),
      },
    });

    return await this.queryTree();
  }

  // info 递归收集待删除节点ID
  private collectDeleteIds(nodes: EdgeBookmarkNodeModel[], nodeId: string): string[] {
    const childIds = nodes
      .filter((node) => node.parentId === nodeId)
      .flatMap((node) => this.collectDeleteIds(nodes, node.id));

    return [nodeId].concat(childIds);
  }

  // info 删除书签或文件夹节点
  async deleteNode(nodeId: string): Promise<BookmarkStore> {
    if ([BOOKMARK_BAR_ID, OTHER_BOOKMARKS_ID].includes(nodeId)) {
      throw new Error('根目录不能删除');
    }

    const nodes = await this.queryAllNodes();
    const deleteIds = this.collectDeleteIds(nodes, nodeId);

    for (const id of deleteIds) {
      await this.deleteSql({
        name: this.modelKey,
        where: ['id', '=', id],
      });
    }

    const target = nodes.find((node) => node.id === nodeId);

    if (target?.parentId) {
      await this.normalizeParentOrder(target.parentId);
    }

    return await this.queryTree();
  }

  // info 归一化父级排序
  private async normalizeParentOrder(parentId: string) {
    const result = await this.querySql<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 100000,
      where: ['parentId', '=', parentId],
      orderBy: ['order', 'asc'],
    });

    for (const [index, node] of result.list.entries()) {
      await this.updateSql<Partial<EdgeBookmarkNodeModel>>({
        name: this.modelKey,
        id: node.id,
        data: {
          order: index,
          updateTime: Date.now(),
        },
      });
    }
  }

  // info 重排父级子节点
  async reorderNodes(parentId: string, orderedIds: string[]): Promise<BookmarkStore> {
    const result = await this.querySql<EdgeBookmarkNodeModel>({
      name: this.modelKey,
      page: 1,
      pageSize: 100000,
      where: ['parentId', '=', parentId],
    });
    const childIds = new Set(result.list.map((node) => node.id));
    const isSameParent = orderedIds.every((id) => childIds.has(id));

    if (!isSameParent || orderedIds.length !== result.total) {
      throw new Error('排序节点不属于同一父级');
    }

    for (const [index, id] of orderedIds.entries()) {
      await this.updateSql<Partial<EdgeBookmarkNodeModel>>({
        name: this.modelKey,
        id,
        data: {
          order: index,
          updateTime: Date.now(),
        },
      });
    }

    return await this.queryTree();
  }

  // info 批量导入书签节点
  async importBookmarks(params: {
    targetParentId?: string;
    batchTitle: string;
    nodes: EdgeBookmarkImportNode[];
  }): Promise<{ result: EdgeBookmarkImportResult; store: BookmarkStore }> {
    const targetParentId = params.targetParentId || BOOKMARK_BAR_ID;
    const now = Date.now();
    const result: EdgeBookmarkImportResult = {
      importedBookmarks: 0,
      importedFolders: 0,
      skippedBookmarks: 0,
      failedBookmarks: 0,
      targetFolderId: targetParentId,
    };

    await this.transaction(async (trx) => {
      const targetParent = await trx<EdgeBookmarkNodeModel>(this.modelKey)
        .where({ id: targetParentId })
        .first();

      if (targetParent?.type !== 'folder') {
        throw new Error('导入目标文件夹不存在');
      }

      await this.insertImportedNodes(trx, params.nodes, targetParentId, result, now);
    });

    return {
      result,
      store: await this.queryTree(),
    };
  }

  // info 递归写入导入节点
  private async insertImportedNodes(
    trx: Knex.Transaction,
    nodes: EdgeBookmarkImportNode[],
    parentId: string,
    result: EdgeBookmarkImportResult,
    now: number,
  ) {
    const orderResult = await trx<EdgeBookmarkNodeModel>(this.modelKey)
      .where({ parentId })
      .count({ count: '*' })
      .first();
    let order = Number(orderResult?.count || 0);

    for (const node of nodes) {
      if (node.type === 'bookmark') {
        if (!isValidBookmarkUrl(node.url)) {
          result.failedBookmarks += 1;
          continue;
        }

        const existed = await trx<EdgeBookmarkNodeModel>(this.modelKey)
          .where({ parentId, type: 'bookmark', title: node.title, url: node.url })
          .first();

        if (existed) {
          result.skippedBookmarks += 1;
          continue;
        }

        await trx<EdgeBookmarkNodeModel>(this.modelKey).insert({
          id: createBookmarkId(),
          type: 'bookmark',
          title: node.title,
          url: node.url,
          icon: node.icon || getFaviconUrl(node.url),
          parentId,
          order,
          createTime: node.addDate || now,
          updateTime: node.lastModified || now,
        });
        result.importedBookmarks += 1;
        order += 1;
        continue;
      }

      const folderId = createBookmarkId();
      await trx<EdgeBookmarkNodeModel>(this.modelKey).insert({
        id: folderId,
        type: 'folder',
        title: node.title,
        parentId,
        order,
        createTime: node.addDate || now,
        updateTime: node.lastModified || now,
      });
      result.importedFolders += 1;
      order += 1;
      await this.insertImportedNodes(trx, node.children, folderId, result, now);
    }
  }
}

export const EdgeBookmarkStore = new EdgeBookmarkStoreClass();
