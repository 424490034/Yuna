// info ResourceList 外部 UI Store - 通过 useSyncExternalStore 实现细粒度订阅
import type {
  ResourceListRowStateSnapshot,
  ResourceListGroupStateSnapshot,
} from './types';

// info 行级状态记录 - 内部存储结构
type RowRecord = {
  active: boolean;
  selected: boolean;
  renaming: boolean;
  dragging: boolean;
  revealFocused: boolean;
};

// info 分组状态记录 - 内部存储结构
type GroupRecord = {
  collapsed: boolean;
  selected: boolean;
  hasMore: boolean;
  canCollapseToDefault: boolean;
  visibleCount: number;
  totalCount: number;
};

// info 默认行级状态
const DEFAULT_ROW_RECORD: RowRecord = {
  active: false,
  selected: false,
  renaming: false,
  dragging: false,
  revealFocused: false,
};

// info 默认分组状态
const DEFAULT_GROUP_RECORD: GroupRecord = {
  collapsed: false,
  selected: false,
  hasMore: false,
  canCollapseToDefault: false,
  visibleCount: 0,
  totalCount: 0,
};

// info 默认行级快照 - 状态缺失时返回该常量保证引用稳定
const DEFAULT_ROW_SNAPSHOT: ResourceListRowStateSnapshot = {
  active: false,
  selected: false,
  renaming: false,
  dragging: false,
  revealFocused: false,
};

// info 默认分组快照 - 状态缺失时返回该常量保证引用稳定
const DEFAULT_GROUP_SNAPSHOT: ResourceListGroupStateSnapshot = {
  collapsed: false,
  selected: false,
  hasMore: false,
  canCollapseToDefault: false,
  visibleCount: 0,
  totalCount: 0,
};

/**
 * info 命令式外部 Store
 * 通过 useSyncExternalStore 实现按 row/group/listbox 三级细粒度订阅
 * 避免单一 Context 导致全树重渲染
 */
export class ResourceListUiService {
  // info 行级监听器映射 - itemId -> 监听器集合
  private rowListeners: Map<string, Set<() => void>> = new Map();

  // info 分组级监听器映射 - groupId -> 监听器集合
  private groupListeners: Map<string, Set<() => void>> = new Map();

  // info 行级状态记录映射 - itemId -> 状态记录
  private rowRecords: Map<string, RowRecord> = new Map();

  // info 分组状态记录映射 - groupId -> 状态记录
  private groupRecords: Map<string, GroupRecord> = new Map();

  // info item -> groupId 反向映射 - 用于定位所属分组
  private itemGroupIds: Map<string, string> = new Map();

  // info 行级快照缓存 - 状态未变时返回同一对象保证引用稳定
  private rowCache: Map<string, ResourceListRowStateSnapshot> = new Map();

  // info 分组快照缓存 - 状态未变时返回同一对象保证引用稳定
  private groupCache: Map<string, ResourceListGroupStateSnapshot> = new Map();

  /**
   * info 行级订阅 - 仅在指定 item 状态变化时触发
   * @param itemId 目标项 ID
   * @param listener 监听回调函数
   * @returns 取消订阅函数
   */
  subscribeRow(itemId: string, listener: () => void): () => void {
    // info 获取或创建该 item 的监听器集合
    let listeners = this.rowListeners.get(itemId);

    if (!listeners) {
      listeners = new Set();
      this.rowListeners.set(itemId, listeners);
    }

    // info 注册行级监听器
    listeners.add(listener);

    // info 返回取消订阅函数
    return () => {
      const current = this.rowListeners.get(itemId);

      if (current) {
        current.delete(listener);

        // info 监听器清空后移除空集合避免内存泄漏
        if (current.size === 0) {
          this.rowListeners.delete(itemId);
        }
      }
    };
  }

  /**
   * info 获取行级快照 - 状态未变时返回同一对象
   * @param itemId 目标项 ID
   * @returns 行级状态快照
   */
  getRowSnapshot(itemId: string): ResourceListRowStateSnapshot {
    // info 优先返回缓存快照保证引用稳定
    const cached = this.rowCache.get(itemId);

    if (cached) {
      return cached;
    }

    // info 缓存未命中时从记录派生快照
    const record = this.rowRecords.get(itemId);

    const snapshot: ResourceListRowStateSnapshot = record
      ? {
          active: record.active,
          selected: record.selected,
          renaming: record.renaming,
          dragging: record.dragging,
          revealFocused: record.revealFocused,
        }
      : DEFAULT_ROW_SNAPSHOT;

    // info 写入缓存供下次读取
    this.rowCache.set(itemId, snapshot);

    return snapshot;
  }

  /**
   * info 分组级订阅 - 仅在指定分组状态变化时触发
   * @param groupId 目标分组 ID
   * @param listener 监听回调函数
   * @returns 取消订阅函数
   */
  subscribeGroup(groupId: string, listener: () => void): () => void {
    // info 获取或创建该分组的监听器集合
    let listeners = this.groupListeners.get(groupId);

    if (!listeners) {
      listeners = new Set();
      this.groupListeners.set(groupId, listeners);
    }

    // info 注册分组级监听器
    listeners.add(listener);

    // info 返回取消订阅函数
    return () => {
      const current = this.groupListeners.get(groupId);

      if (current) {
        current.delete(listener);

        // info 监听器清空后移除空集合避免内存泄漏
        if (current.size === 0) {
          this.groupListeners.delete(groupId);
        }
      }
    };
  }

  /**
   * info 获取分组快照 - 状态未变时返回同一对象
   * @param groupId 目标分组 ID
   * @returns 分组状态快照
   */
  getGroupSnapshot(groupId: string): ResourceListGroupStateSnapshot {
    // info 优先返回缓存快照保证引用稳定
    const cached = this.groupCache.get(groupId);

    if (cached) {
      return cached;
    }

    // info 缓存未命中时从记录派生快照
    const record = this.groupRecords.get(groupId);

    const snapshot: ResourceListGroupStateSnapshot = record
      ? {
          collapsed: record.collapsed,
          selected: record.selected,
          hasMore: record.hasMore,
          canCollapseToDefault: record.canCollapseToDefault,
          visibleCount: record.visibleCount,
          totalCount: record.totalCount,
        }
      : DEFAULT_GROUP_SNAPSHOT;

    // info 写入缓存供下次读取
    this.groupCache.set(groupId, snapshot);

    return snapshot;
  }

  /**
   * info 设置激活项 - 通知前后两个 item 的行级监听器
   * @param id 新激活项 ID，null 表示取消激活
   */
  setActiveId(id: string | null): void {
    // info 查找当前激活项以通知旧值
    let previousActiveId: string | null = null;

    for (const [itemId, record] of this.rowRecords) {
      if (record.active) {
        previousActiveId = itemId;
        break;
      }
    }

    // info 无变化时直接返回
    if (previousActiveId === id) {
      return;
    }

    // info 更新旧激活项状态
    if (previousActiveId !== null) {
      this.updateRowField(previousActiveId, { active: false });
    }

    // info 更新新激活项状态
    if (id !== null) {
      this.updateRowField(id, { active: true });
    }
  }

  /**
   * info 设置选中项 - 通知前后两个 item 的行级监听器
   * @param id 新选中项 ID，null 表示取消选中
   */
  setSelectedId(id: string | null): void {
    // info 查找当前选中项以通知旧值
    let previousSelectedId: string | null = null;

    for (const [itemId, record] of this.rowRecords) {
      if (record.selected) {
        previousSelectedId = itemId;
        break;
      }
    }

    // info 无变化时直接返回
    if (previousSelectedId === id) {
      return;
    }

    // info 更新旧选中项状态
    if (previousSelectedId !== null) {
      this.updateRowField(previousSelectedId, { selected: false });
    }

    // info 更新新选中项状态
    if (id !== null) {
      this.updateRowField(id, { selected: true });
    }
  }

  /**
   * info 设置重命名项 - 通知前后两个 item 的行级监听器
   * @param id 重命名项 ID，null 表示取消重命名
   */
  setRenamingId(id: string | null): void {
    // info 查找当前重命名项以通知旧值
    let previousRenamingId: string | null = null;

    for (const [itemId, record] of this.rowRecords) {
      if (record.renaming) {
        previousRenamingId = itemId;
        break;
      }
    }

    // info 无变化时直接返回
    if (previousRenamingId === id) {
      return;
    }

    // info 更新旧重命名项状态
    if (previousRenamingId !== null) {
      this.updateRowField(previousRenamingId, { renaming: false });
    }

    // info 更新新重命名项状态
    if (id !== null) {
      this.updateRowField(id, { renaming: true });
    }
  }

  /**
   * info 设置拖拽项 - 通知前后两个 item 的行级监听器
   * @param id 拖拽项 ID，null 表示取消拖拽
   */
  setDraggingId(id: string | null): void {
    // info 查找当前拖拽项以通知旧值
    let previousDraggingId: string | null = null;

    for (const [itemId, record] of this.rowRecords) {
      if (record.dragging) {
        previousDraggingId = itemId;
        break;
      }
    }

    // info 无变化时直接返回
    if (previousDraggingId === id) {
      return;
    }

    // info 更新旧拖拽项状态
    if (previousDraggingId !== null) {
      this.updateRowField(previousDraggingId, { dragging: false });
    }

    // info 更新新拖拽项状态
    if (id !== null) {
      this.updateRowField(id, { dragging: true });
    }
  }

  /**
   * info 设置聚焦高亮 - 通知前后两个 item 的行级监听器
   * @param focus 聚焦请求，null 表示取消聚焦
   */
  setRevealFocus(focus: { itemId: string; requestId: number } | null): void {
    // info 查找当前聚焦项以通知旧值
    let previousFocusId: string | null = null;

    for (const [itemId, record] of this.rowRecords) {
      if (record.revealFocused) {
        previousFocusId = itemId;
        break;
      }
    }

    // info 计算新聚焦项 ID
    const newFocusId = focus?.itemId ?? null;

    // info 无变化时直接返回
    if (previousFocusId === newFocusId) {
      return;
    }

    // info 更新旧聚焦项状态
    if (previousFocusId !== null) {
      this.updateRowField(previousFocusId, { revealFocused: false });
    }

    // info 更新新聚焦项状态
    if (newFocusId !== null) {
      this.updateRowField(newFocusId, { revealFocused: true });
    }
  }

  /**
   * info 设置选中分组 - 通知前后两个分组的监听器
   * @param groupId 新选中分组 ID，null 表示取消选中
   */
  setSelectedGroupId(groupId: string | null): void {
    // info 查找当前选中分组以通知旧值
    let previousSelectedId: string | null = null;

    for (const [id, record] of this.groupRecords) {
      if (record.selected) {
        previousSelectedId = id;
        break;
      }
    }

    // info 无变化时直接返回
    if (previousSelectedId === groupId) {
      return;
    }

    // info 更新旧选中分组状态
    if (previousSelectedId !== null) {
      this.setGroupRecord(previousSelectedId, { selected: false });
    }

    // info 更新新选中分组状态
    if (groupId !== null) {
      this.setGroupRecord(groupId, { selected: true });
    }
  }

  /**
   * info 设置分组状态 - 合并更新并通知该分组监听器
   * @param groupId 目标分组 ID
   * @param record 待合并的状态片段
   */
  setGroupRecord(groupId: string, record: Partial<GroupRecord>): void {
    // info 获取现有记录或使用默认值
    const current = this.groupRecords.get(groupId) ?? { ...DEFAULT_GROUP_RECORD };

    // info 合并新状态
    const next: GroupRecord = { ...current, ...record };

    // info 无变化时直接返回
    if (
      current.collapsed === next.collapsed &&
      current.selected === next.selected &&
      current.hasMore === next.hasMore &&
      current.canCollapseToDefault === next.canCollapseToDefault &&
      current.visibleCount === next.visibleCount &&
      current.totalCount === next.totalCount
    ) {
      return;
    }

    // info 写入新记录
    this.groupRecords.set(groupId, next);

    // info 失效缓存以使下次读取派生新快照
    this.groupCache.delete(groupId);

    // info 通知该分组监听器
    this.notifyGroup(groupId);
  }

  /**
   * info 设置 item 所属分组 - 维护反向映射
   * @param itemId 目标项 ID
   * @param groupId 所属分组 ID
   */
  setItemGroupId(itemId: string, groupId: string): void {
    // info 无变化时直接返回
    if (this.itemGroupIds.get(itemId) === groupId) {
      return;
    }

    // info 写入反向映射
    this.itemGroupIds.set(itemId, groupId);
  }

  /**
   * info 更新行级字段 - 内部方法，合并后失效缓存并通知
   * @param itemId 目标项 ID
   * @param patch 待合并的字段片段
   */
  private updateRowField(itemId: string, patch: Partial<RowRecord>): void {
    // info 获取现有记录或使用默认值
    const current = this.rowRecords.get(itemId) ?? { ...DEFAULT_ROW_RECORD };

    // info 合并新字段
    const next: RowRecord = { ...current, ...patch };

    // info 写入新记录
    this.rowRecords.set(itemId, next);

    // info 失效缓存以使下次读取派生新快照
    this.rowCache.delete(itemId);

    // info 通知该行监听器
    this.notifyRow(itemId);
  }

  /**
   * info 通知单个 item 的行级监听器
   * @param itemId 目标项 ID
   */
  private notifyRow(itemId: string): void {
    // info 获取该 item 的监听器集合
    const listeners = this.rowListeners.get(itemId);

    if (listeners) {
      // info 复制集合避免回调中增删导致迭代异常
      const snapshot = Array.from(listeners);

      for (const listener of snapshot) {
        listener();
      }
    }

    // info 同步通知所属分组的监听器（行状态可能影响分组派生数据）
    const groupId = this.itemGroupIds.get(itemId);

    if (groupId) {
      this.notifyGroup(groupId);
    }
  }

  /**
   * info 通知单个分组的监听器
   * @param groupId 目标分组 ID
   */
  private notifyGroup(groupId: string): void {
    // info 获取该分组的监听器集合
    const listeners = this.groupListeners.get(groupId);

    if (listeners) {
      // info 复制集合避免回调中增删导致迭代异常
      const snapshot = Array.from(listeners);

      for (const listener of snapshot) {
        listener();
      }
    }
  }
}
