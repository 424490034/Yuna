// info ResourceList Provider - 资源列表框架的状态中枢与 Context 提供者
import { useEffect, useMemo, useReducer, useRef } from 'react';
import type { ReactNode } from 'react';
import type {
  ResourceListItemBase,
  ResourceListStatus,
  ResourceListRevealRequest,
  ResourceListGroup,
  ResourceListSection,
  ResourceListGroupSeed,
  ResourceListSortOption,
  ResourceListFilterOption,
  ResourceListDragCapabilities,
  ResourceListReorderPayload,
  ResourceListVariant,
  ResourceListState,
  ResourceListActionMap,
  ResourceListMeta,
  ResourceListViewGroup,
  ResourceListViewSection,
  ResourceListView,
  ResourceListContextValue,
  ResourceListControlsState,
  ResourceListItemAccessors,
} from './types';
import {
  ResourceListContext,
  ResourceListActionsContext,
  ResourceListControlsContext,
  ResourceListItemAccessorsContext,
  ResourceListMetaContext,
  ResourceListSourceItemsContext,
  ResourceListUiStoreContext,
  ResourceListViewContext,
} from './ResourceListContext';
import { ResourceListUiService } from './ResourceListUiService';

// info Provider Props 定义 - 资源列表的配置入口
export interface ResourceListProviderProps<T extends ResourceListItemBase> {
  // info 原始数据源
  items: readonly T[];
  // info 子组件树
  children: ReactNode;
  // info 列表变体 - 决定样式与行为
  variant?: ResourceListVariant;
  // info 列表状态 - idle/loading/error/empty
  status?: ResourceListStatus;
  // info 受控选中项 ID
  selectedId?: string | null;
  // info 默认排序选项 ID
  defaultSortId?: string;
  // info 排序选项列表
  sortOptions?: ResourceListSortOption<T>[];
  // info 过滤选项列表
  filterOptions?: ResourceListFilterOption<T>[];
  // info 分组函数 - 返回 null 表示不分组
  groupBy?: (item: T) => ResourceListGroup | null;
  // info 分组种子 - 预置空分组保证顺序
  groupSeeds?: readonly ResourceListGroupSeed[];
  // info 分区函数 - 返回 null 表示不分区
  sectionBy?: (item: T) => ResourceListSection | null;
  // info 获取项 ID 的自定义函数
  getItemId?: (item: T) => string;
  // info 获取项标签的自定义函数
  getItemLabel?: (item: T) => string;
  // info 分区头部右侧动作节点
  getSectionHeaderAction?: (section: ResourceListSection) => ReactNode;
  // info 分组头部右侧动作节点
  getGroupHeaderAction?: (group: ResourceListGroup) => ReactNode;
  // info 分组头部前置动作节点
  getGroupHeaderLeadingAction?: (
    group: ResourceListGroup,
    context: { collapsed: boolean },
  ) => ReactNode;
  // info 分组头部图标节点
  getGroupHeaderIcon?: (
    group: ResourceListGroup,
    context: { collapsed: boolean },
  ) => ReactNode;
  // info 分组头部图标是否可见
  isGroupHeaderIconVisible?: (
    group: ResourceListGroup,
    context: { collapsed: boolean },
  ) => boolean;
  // info 分组头部自定义类名
  getGroupHeaderClassName?: (group: ResourceListGroup) => string | undefined;
  // info 分组头部提示文案
  getGroupHeaderTooltip?: (group: ResourceListGroup) => string | undefined;
  // info 分组头部点击行为
  getGroupHeaderClickBehavior?: (
    group: ResourceListGroup,
  ) => 'toggle' | 'select-first-then-toggle' | 'none';
  // info 空分组头部点击回调 - 返回 false 阻止默认行为
  onEmptyGroupHeaderClick?: (group: ResourceListGroup) => boolean | void;
  // info 受控折叠分组 ID 列表
  collapsedState?: readonly string[];
  // info 每组默认可见项数
  defaultGroupVisibleCount?: number;
  // info 每组加载更多时的步长
  groupLoadStep?: number;
  // info 加载更多按钮文案
  groupShowMoreLabel?: string;
  // info 折叠到默认按钮文案
  groupCollapseLabel?: string;
  // info 定位请求 - 滚动并高亮目标项
  revealRequest?: ResourceListRevealRequest;
  // info 拖拽能力开关
  dragCapabilities?: ResourceListDragCapabilities;
  // info 分组是否可拖拽
  canDragGroup?: (group: ResourceListGroup, groupIndex: number) => boolean;
  // info 列表项是否可拖拽
  canDragItem?: (args: {
    item: T;
    itemIndex: number;
    group: ResourceListGroup;
    groupIndex: number;
    itemIndexInGroup: number;
  }) => boolean;
  // info 分组是否可放置
  canDropGroup?: (args: {
    activeGroupId: string;
    overGroupId: string;
    overType: 'group' | 'item';
    sourceIndex: number;
    targetIndex: number;
  }) => boolean;
  // info 列表项是否可放置
  canDropItem?: (args: {
    activeId: string;
    activeItem: T;
    overId: string;
    overItem?: T;
    overType: 'group' | 'item';
    sourceGroup: ResourceListGroup;
    sourceGroupId: string;
    sourceIndex: number;
    targetGroup: ResourceListGroup;
    targetGroupId: string;
    targetIndex: number;
  }) => boolean;
  // info 虚拟列表单项尺寸估算
  estimateItemSize?: (index: number) => number;
  // info 选中项变化回调
  onSelectItem?: (id: string) => void;
  // info 重命名提交回调
  onRenameItem?: (id: string, name: string) => void;
  // info 拖拽排序回调
  onReorder?: (payload: ResourceListReorderPayload) => void;
  // info 折叠状态变化回调
  onCollapsedStateChange?: (collapsedIds: string[]) => void;
}

// info reducer Action 联合类型 - 涵盖所有状态变更
type ResourceListAction =
  // info 设置搜索查询
  | { type: 'setQuery'; query: string }
  // info 设置过滤选项集合
  | { type: 'setFilters'; filters: string[] }
  // info 切换某个过滤选项
  | { type: 'toggleFilter'; filterId: string }
  // info 设置排序选项
  | { type: 'setSort'; sortId: string | null }
  // info 设置激活项（键盘焦点）
  | { type: 'setActiveItem'; id: string | null }
  // info 选中某项
  | { type: 'selectItem'; id: string }
  // info 通过分组头部选中首项
  | { type: 'selectGroupHeaderItem'; id: string }
  // info 进入重命名态
  | { type: 'startRename'; id: string }
  // info 提交重命名
  | { type: 'commitRename'; id: string; name: string }
  // info 取消重命名
  | { type: 'cancelRename' }
  // info 展开某组加载更多 - 携带默认数量与步长以保持 reducer 纯净
  | {
      type: 'showMoreInGroup';
      groupId: string;
      defaultVisibleCount: number;
      loadStep: number;
    }
  // info 折叠某组到默认数量
  | { type: 'collapseGroupItems'; groupId: string }
  // info 展开多个分组
  | { type: 'expandGroups'; groupIds: readonly string[] }
  // info 折叠多个分组
  | { type: 'collapseGroups'; groupIds: readonly string[] }
  // info 切换某个分组的折叠态
  | { type: 'toggleGroup'; groupId: string }
  // info 定位高亮某项
  | { type: 'revealItem'; itemId: string; requestId: number }
  // info 清除定位高亮
  | { type: 'clearRevealFocus' };

// info 初始状态 - 所有字段的安全默认值
const initialState: ResourceListState = {
  activeId: null,
  query: '',
  filters: [],
  sort: null,
  selectedId: null,
  revealFocus: null,
  renamingId: null,
  collapsedGroups: [],
  groupVisibleCounts: {},
};

/**
 * info reducer - 纯函数处理所有状态变更
 * @param state 当前状态
 * @param action 派发的动作
 * @returns 新状态
 */
function reducer(state: ResourceListState, action: ResourceListAction): ResourceListState {
  switch (action.type) {
    // info 设置搜索查询
    case 'setQuery': {
      return { ...state, query: action.query };
    }

    // info 设置过滤选项集合
    case 'setFilters': {
      return { ...state, filters: action.filters };
    }

    // info 切换某个过滤选项 - 已存在则移除，不存在则添加
    case 'toggleFilter': {
      // info 判断是否已包含该过滤器
      const exists = state.filters.includes(action.filterId);
      // info 计算新过滤器集合
      const nextFilters = exists
        ? state.filters.filter((id) => id !== action.filterId)
        : [...state.filters, action.filterId];

      return { ...state, filters: nextFilters };
    }

    // info 设置排序选项
    case 'setSort': {
      return { ...state, sort: action.sortId };
    }

    // info 设置激活项
    case 'setActiveItem': {
      return { ...state, activeId: action.id };
    }

    // info 选中某项 - 同步更新选中态与激活态
    case 'selectItem': {
      return { ...state, selectedId: action.id, activeId: action.id };
    }

    // info 通过分组头部选中首项 - 同步更新选中态与激活态
    case 'selectGroupHeaderItem': {
      return { ...state, selectedId: action.id, activeId: action.id };
    }

    // info 进入重命名态
    case 'startRename': {
      return { ...state, renamingId: action.id };
    }

    // info 提交重命名 - 清空重命名态
    case 'commitRename': {
      return { ...state, renamingId: null };
    }

    // info 取消重命名 - 清空重命名态
    case 'cancelRename': {
      return { ...state, renamingId: null };
    }

    // info 展开某组加载更多 - 按步长递增
    case 'showMoreInGroup': {
      // info 取当前可见数量或 0
      const currentCount = state.groupVisibleCounts[action.groupId] ?? 0;
      // info 计算加载步长（未配置过则按默认值展开，后续按步长递增）
      const baseCount = currentCount === 0 ? action.defaultVisibleCount : currentCount;
      // info 合并新的可见数量映射
      const nextCounts = {
        ...state.groupVisibleCounts,
        [action.groupId]: baseCount + action.loadStep,
      };

      return { ...state, groupVisibleCounts: nextCounts };
    }

    // info 折叠某组到默认数量 - 删除自定义数量恢复默认
    case 'collapseGroupItems': {
      // info 复制映射并删除该组的自定义数量
      const nextCounts = { ...state.groupVisibleCounts };

      delete nextCounts[action.groupId];

      return { ...state, groupVisibleCounts: nextCounts };
    }

    // info 切换某个分组的折叠态
    case 'toggleGroup': {
      // info 判断当前是否已折叠
      const exists = state.collapsedGroups.includes(action.groupId);
      // info 计算新折叠集合
      const nextCollapsed = exists
        ? state.collapsedGroups.filter((id) => id !== action.groupId)
        : [...state.collapsedGroups, action.groupId];

      return { ...state, collapsedGroups: nextCollapsed };
    }

    // info 展开多个分组 - 从折叠集合中移除
    case 'expandGroups': {
      // info 将传入的 groupIds 转为集合加速查找
      const expandSet = new Set(action.groupIds);
      // info 过滤掉需要展开的分组
      const nextCollapsed = state.collapsedGroups.filter((id) => !expandSet.has(id));

      return { ...state, collapsedGroups: nextCollapsed };
    }

    // info 折叠多个分组 - 去重后添加
    case 'collapseGroups': {
      // info 合并现有折叠集合与新增项
      const merged = [...state.collapsedGroups, ...action.groupIds];
      // info 去重
      const nextCollapsed = Array.from(new Set(merged));

      return { ...state, collapsedGroups: nextCollapsed };
    }

    // info 定位高亮某项
    case 'revealItem': {
      return {
        ...state,
        revealFocus: { itemId: action.itemId, requestId: action.requestId },
      };
    }

    // info 清除定位高亮
    case 'clearRevealFocus': {
      return { ...state, revealFocus: null };
    }

    default: {
      return state;
    }
  }
}

/**
 * info 派生过滤排序后的列表项
 * @param items 原始数据
 * @param query 搜索查询
 * @param filters 过滤器 ID 集合
 * @param sort 排序选项 ID
 * @param sortOptions 排序选项列表
 * @param filterOptions 过滤选项列表
 * @param getItemLabel 获取项标签函数
 * @returns 过滤并排序后的列表项
 */
function deriveResourceListItems<T extends ResourceListItemBase>(
  items: readonly T[],
  query: string,
  filters: string[],
  sort: string | null,
  sortOptions: ResourceListSortOption<T>[],
  filterOptions: ResourceListFilterOption<T>[],
  getItemLabel: (item: T) => string,
): T[] {
  // info 预计算搜索关键字 - trim 后转小写
  const trimmedQuery = query.trim().toLowerCase();

  // info 查找激活的过滤器谓词集合
  const activePredicates = filters
    .map((filterId) => filterOptions.find((option) => option.id === filterId)?.predicate)
    .filter((predicate): predicate is (item: T) => boolean => typeof predicate === 'function');

  // info 查找当前排序比较器
  const activeComparator = sort
    ? sortOptions.find((option) => option.id === sort)?.comparator
    : undefined;

  // info 空查询与空过滤器时直接复制避免无谓迭代
  let result: T[];

  if (trimmedQuery === '' && activePredicates.length === 0) {
    result = items.slice();
  } else {
    result = items.filter((item) => {
      // info 搜索匹配 - 按标签小写包含判断
      if (trimmedQuery !== '') {
        const label = getItemLabel(item).toLowerCase();

        if (!label.includes(trimmedQuery)) {
          return false;
        }
      }

      // info 过滤器匹配 - 全部谓词通过才保留
      for (const predicate of activePredicates) {
        if (!predicate(item)) {
          return false;
        }
      }

      return true;
    });
  }

  // info 应用排序比较器
  if (activeComparator) {
    result.sort(activeComparator);
  }

  return result;
}

/**
 * info 构建视图层分组 - 将列表项按分组规则分桶并计算可见数量
 * @param viewItems 过滤排序后的列表项
 * @param groupBy 分组函数
 * @param groupSeeds 分组种子 - 预置空分组保证顺序
 * @param collapsedGroups 折叠分组集合
 * @param groupVisibleCounts 各组自定义可见数量
 * @param defaultGroupVisibleCount 默认每组可见数量
 * @param groupLoadStep 加载更多步长
 * @returns 视图层分组数组
 */
function buildResourceListGroups<T extends ResourceListItemBase>(
  viewItems: readonly T[],
  groupBy: ((item: T) => ResourceListGroup | null) | undefined,
  groupSeeds: readonly ResourceListGroupSeed[] | undefined,
  collapsedGroups: string[],
  groupVisibleCounts: Record<string, number>,
  defaultGroupVisibleCount: number,
  _groupLoadStep: number,
): ResourceListViewGroup<T>[] {
  // info 折叠集合转 Set 加速查找
  const collapsedSet = new Set(collapsedGroups);

  // info 无 groupBy - 所有项归入单个虚拟大组
  if (!groupBy) {
    // info 计算是否折叠
    const collapsed = collapsedSet.has('all');
    // info 计算可见数量 - 折叠时为 0
    const visibleCount = collapsed ? 0 : viewItems.length;
    // info 截取可见项
    const items = collapsed ? [] : viewItems.slice(0, visibleCount);
    // info 是否还有更多 - 折叠时必为 false
    const hasMore = !collapsed && visibleCount < viewItems.length;
    // info 是否可折叠回默认数量 - 当前为无分组大组，永不满足
    const canCollapseToDefault = false;

    return [
      {
        group: { id: 'all', label: '' },
        allItems: viewItems.slice(),
        items,
        totalCount: viewItems.length,
        visibleCount,
        hasMore,
        canCollapseToDefault,
        collapsed,
      },
    ];
  }

  // info 分桶映射 - groupId -> items
  const buckets = new Map<string, { group: ResourceListGroup; items: T[] }>();
  // info 分组顺序记录
  const orderedGroupIds: string[] = [];

  // info 预置种子分组保证空组顺序与占位
  if (groupSeeds) {
    for (const seed of groupSeeds) {
      if (!buckets.has(seed.id)) {
        buckets.set(seed.id, { group: { id: seed.id, label: seed.label, count: seed.count }, items: [] });
        orderedGroupIds.push(seed.id);
      }
    }
  }

  // info 遍历列表项进行分桶
  for (const item of viewItems) {
    // info 获取项所属分组 - 返回 null 时跳过
    const group = groupBy(item);

    if (!group) {
      continue;
    }

    // info 获取或创建桶
    let bucket = buckets.get(group.id);

    if (!bucket) {
      bucket = { group, items: [] };
      buckets.set(group.id, bucket);
      orderedGroupIds.push(group.id);
    }

    bucket.items.push(item);
  }

  // info 按顺序构建视图层分组
  return orderedGroupIds.map((groupId) => {
    // info 获取桶数据
    const bucket = buckets.get(groupId)!;
    // info 完整项列表
    const allItems = bucket.items;
    // info 总数
    const totalCount = allItems.length;
    // info 是否折叠
    const collapsed = collapsedSet.has(groupId);
    // info 折叠时可见数量为 0
    if (collapsed) {
      return {
        group: bucket.group,
        allItems,
        items: [],
        totalCount,
        visibleCount: 0,
        hasMore: false,
        canCollapseToDefault: false,
        collapsed: true,
      };
    }

    // info 自定义可见数量，未配置则取默认值
    const customCount = groupVisibleCounts[groupId];
    // info 最终可见数量 - 取自定义数量与总数的较小值
    const visibleCount = Math.min(customCount ?? defaultGroupVisibleCount, totalCount);
    // info 截取可见项
    const items = allItems.slice(0, visibleCount);
    // info 是否还有更多
    const hasMore = visibleCount < totalCount;
    // info 是否可折叠回默认 - 已展开超过默认且大于默认值时才允许
    const canCollapseToDefault =
      !collapsed &&
      visibleCount >= totalCount &&
      visibleCount > defaultGroupVisibleCount &&
      customCount !== undefined;

    return {
      group: bucket.group,
      allItems,
      items,
      totalCount,
      visibleCount,
      hasMore,
      canCollapseToDefault,
      collapsed,
    };
  });
}

/**
 * info 构建视图层分区 - 先按 section 分区，每个 section 内再按 group 分组
 * @param viewItems 过滤排序后的列表项
 * @param sectionBy 分区函数
 * @param groupBy 分组函数
 * @param groupSeeds 分组种子
 * @param collapsedGroups 折叠分组集合
 * @param groupVisibleCounts 各组自定义可见数量
 * @param defaultGroupVisibleCount 默认每组可见数量
 * @param groupLoadStep 加载更多步长
 * @returns 视图层分区数组
 */
function buildResourceListSections<T extends ResourceListItemBase>(
  viewItems: readonly T[],
  sectionBy: ((item: T) => ResourceListSection | null) | undefined,
  groupBy: ((item: T) => ResourceListGroup | null) | undefined,
  groupSeeds: readonly ResourceListGroupSeed[] | undefined,
  collapsedGroups: string[],
  groupVisibleCounts: Record<string, number>,
  defaultGroupVisibleCount: number,
  groupLoadStep: number,
): ResourceListViewSection<T>[] {
  // info 无 sectionBy - 退化为单分区结构，复用 buildResourceListGroups
  if (!sectionBy) {
    // info 构建全局分组
    const groups = buildResourceListGroups(
      viewItems,
      groupBy,
      groupSeeds,
      collapsedGroups,
      groupVisibleCounts,
      defaultGroupVisibleCount,
      groupLoadStep,
    );

    // info 计算全部项与总数
    const allItems = groups.flatMap((g) => g.allItems);
    const totalCount = allItems.length;

    return [
      {
        section: { id: 'all', label: '' },
        groups,
        allItems,
        totalCount,
        collapsed: false,
      },
    ];
  }

  // info 分区桶映射 - sectionId -> { section, items }
  const sectionBuckets = new Map<string, { section: ResourceListSection; items: T[] }>();
  // info 分区顺序记录
  const orderedSectionIds: string[] = [];

  // info 遍历列表项按 section 分桶
  for (const item of viewItems) {
    // info 获取项所属分区 - 返回 null 时跳过
    const section = sectionBy(item);

    if (!section) {
      continue;
    }

    // info 获取或创建桶
    let bucket = sectionBuckets.get(section.id);

    if (!bucket) {
      bucket = { section, items: [] };
      sectionBuckets.set(section.id, bucket);
      orderedSectionIds.push(section.id);
    }

    bucket.items.push(item);
  }

  // info 折叠集合转 Set 加速查找
  const collapsedSet = new Set(collapsedGroups);

  // info 按顺序构建视图层分区
  return orderedSectionIds.map((sectionId) => {
    // info 获取桶数据
    const bucket = sectionBuckets.get(sectionId)!;
    // info 完整项列表
    const allItems = bucket.items;
    // info 总数
    const totalCount = allItems.length;

    // info 过滤出属于该分区的种子分组
    const sectionGroupSeeds = groupSeeds?.filter((seed) => seed.section?.id === sectionId);

    // info 构建该分区内的分组
    const groups = buildResourceListGroups(
      allItems,
      groupBy,
      sectionGroupSeeds,
      collapsedGroups,
      groupVisibleCounts,
      defaultGroupVisibleCount,
      groupLoadStep,
    );

    // info 判断该分区是否折叠 - 分区内任一非空分组在折叠集合中视为折叠
    const collapsed = groups.some((g) => collapsedSet.has(g.group.id) && g.totalCount > 0);
    // info 分区折叠时清空所有分组的可见项
    if (collapsed) {
      // info 清空每个分组的可见项与派生标记
      const clearedGroups = groups.map((g) => ({
        ...g,
        items: [],
        visibleCount: 0,
        hasMore: false,
        canCollapseToDefault: false,
        collapsed: true,
      }));

      return {
        section: bucket.section,
        groups: clearedGroups,
        allItems,
        totalCount,
        collapsed: true,
      };
    }

    return {
      section: bucket.section,
      groups,
      allItems,
      totalCount,
      collapsed: false,
    };
  });
}

/**
 * info ResourceList Provider 组件 - 状态中枢与 Context 提供者
 * 管理 useReducer 状态、派生数据管线、UI Store 同步、受控/非受控模式
 */
export function ResourceListProvider<T extends ResourceListItemBase>(
  props: ResourceListProviderProps<T>,
): ReactNode {
  // info 解构 props 并设置默认值
  const {
    items,
    children,
    variant: variantProp,
    status: statusProp,
    selectedId: selectedIdProp,
    defaultSortId,
    sortOptions: sortOptionsProp,
    filterOptions: filterOptionsProp,
    groupBy,
    groupSeeds,
    sectionBy,
    getItemId: getItemIdProp,
    getItemLabel: getItemLabelProp,
    getSectionHeaderAction,
    getGroupHeaderAction,
    getGroupHeaderLeadingAction,
    getGroupHeaderIcon,
    isGroupHeaderIconVisible,
    getGroupHeaderClassName,
    getGroupHeaderTooltip,
    getGroupHeaderClickBehavior: getGroupHeaderClickBehaviorProp,
    onEmptyGroupHeaderClick,
    collapsedState,
    defaultGroupVisibleCount: defaultGroupVisibleCountProp,
    groupLoadStep: groupLoadStepProp,
    groupShowMoreLabel,
    groupCollapseLabel,
    revealRequest,
    dragCapabilities: dragCapabilitiesProp,
    canDragGroup,
    canDragItem,
    canDropGroup,
    canDropItem,
    estimateItemSize: estimateItemSizeProp,
    onSelectItem,
    onRenameItem,
    onReorder,
    onCollapsedStateChange,
  } = props;

  // info 变体默认值
  const variant = variantProp ?? 'resource';
  // info 状态默认值
  const status = statusProp ?? 'idle';
  // info 默认每组可见数量
  const defaultGroupVisibleCount = defaultGroupVisibleCountProp ?? 5;
  // info 加载更多步长
  const groupLoadStep = groupLoadStepProp ?? 5;
  // info 虚拟列表单项尺寸估算
  const estimateItemSize = useMemo(() => estimateItemSizeProp ?? (() => 40), [estimateItemSizeProp]);
  // info 获取项 ID 的默认实现
  const getItemId = useMemo(() => getItemIdProp ?? ((item: T) => item.id), [getItemIdProp]);
  // info 获取项标签的默认实现
  const getItemLabel = useMemo(() => getItemLabelProp ?? ((item: T) => item.name), [getItemLabelProp]);
  // info 拖拽能力默认值
  const dragCapabilities = useMemo(() => dragCapabilitiesProp ?? { items: true, itemSameGroup: true }, [dragCapabilitiesProp]);
  // info 排序选项默认值
  const sortOptions = useMemo(() => sortOptionsProp ?? [], [sortOptionsProp]);
  // info 过滤选项默认值
  const filterOptions = useMemo(() => filterOptionsProp ?? [], [filterOptionsProp]);
  // info 分组头部点击行为默认值
  const getGroupHeaderClickBehavior = useMemo(
    () => getGroupHeaderClickBehaviorProp ?? (() => 'toggle' as const),
    [getGroupHeaderClickBehaviorProp],
  );

  // info useReducer 管理状态 - 初始状态注入默认排序
  const [state, dispatch] = useReducer(reducer, {
    ...initialState,
    sort: defaultSortId ?? null,
  });

  // info 受控折叠模式判断
  const isCollapsedControlled = collapsedState !== undefined;
  // info 实际生效的折叠集合 - 受控时取 props，非受控时取内部 state
  const effectiveCollapsedGroups = useMemo(
    () => isCollapsedControlled ? [...(collapsedState ?? [])] : state.collapsedGroups,
    [isCollapsedControlled, collapsedState, state.collapsedGroups],
  );

  // info 受控选中模式判断
  const isSelectedControlled = selectedIdProp !== undefined;
  // info 实际生效的选中 ID - 受控时取 props，非受控时取内部 state
  const effectiveSelectedId = isSelectedControlled ? selectedIdProp ?? null : state.selectedId;

  // info 派生过滤排序后的列表项
  const viewItems = useMemo(
    () =>
      deriveResourceListItems(
        items,
        state.query,
        state.filters,
        state.sort,
        sortOptions,
        filterOptions,
        getItemLabel,
      ),
    [items, state.query, state.filters, state.sort, sortOptions, filterOptions, getItemLabel],
  );

  // info 派生视图层分组
  const viewGroups = useMemo(
    () =>
      buildResourceListGroups(
        viewItems,
        groupBy,
        groupSeeds,
        effectiveCollapsedGroups,
        state.groupVisibleCounts,
        defaultGroupVisibleCount,
        groupLoadStep,
      ),
    [
      viewItems,
      groupBy,
      groupSeeds,
      effectiveCollapsedGroups,
      state.groupVisibleCounts,
      defaultGroupVisibleCount,
      groupLoadStep,
    ],
  );

  // info 派生视图层分区
  const viewSections = useMemo(
    () =>
      buildResourceListSections(
        viewItems,
        sectionBy,
        groupBy,
        groupSeeds,
        effectiveCollapsedGroups,
        state.groupVisibleCounts,
        defaultGroupVisibleCount,
        groupLoadStep,
      ),
    [
      viewItems,
      sectionBy,
      groupBy,
      groupSeeds,
      effectiveCollapsedGroups,
      state.groupVisibleCounts,
      defaultGroupVisibleCount,
      groupLoadStep,
    ],
  );

  // info 派生可见项扁平数组 - 从分组中提取
  const visibleItems = useMemo(() => viewGroups.flatMap((g) => g.items), [viewGroups]);

  // info 派生完整视图对象
  const view = useMemo<ResourceListView<T>>(
    () => ({ items: viewItems, visibleItems, groups: viewGroups, sections: viewSections }),
    [viewItems, visibleItems, viewGroups, viewSections],
  );

  // info 从视图层分组提取分组元信息数组
  const metaGroups = useMemo(() => viewGroups.map((g) => g.group), [viewGroups]);

  // info 从视图层分区提取分区元信息数组
  const metaSections = useMemo(() => viewSections.map((s) => s.section), [viewSections]);

  // info 派生元信息对象 - 传递给子组件的配置
  const meta = useMemo<ResourceListMeta<T>>(
    () => ({
      variant,
      getItemId,
      getItemLabel,
      groups: metaGroups,
      sections: metaSections,
      getSectionHeaderAction,
      getGroupHeaderAction,
      getGroupHeaderLeadingAction,
      getGroupHeaderIcon,
      isGroupHeaderIconVisible,
      getGroupHeaderClassName,
      getGroupHeaderTooltip,
      getGroupHeaderClickBehavior,
      onEmptyGroupHeaderClick,
      sortOptions,
      filterOptions,
      estimateItemSize,
      defaultGroupVisibleCount,
      groupLoadStep,
      groupShowMoreLabel,
      groupCollapseLabel,
      revealRequest,
      dragCapabilities,
      canDragGroup,
      canDragItem,
      canDropGroup,
      canDropItem,
    }),
    [
      variant,
      getItemId,
      getItemLabel,
      metaGroups,
      metaSections,
      getSectionHeaderAction,
      getGroupHeaderAction,
      getGroupHeaderLeadingAction,
      getGroupHeaderIcon,
      isGroupHeaderIconVisible,
      getGroupHeaderClassName,
      getGroupHeaderTooltip,
      getGroupHeaderClickBehavior,
      onEmptyGroupHeaderClick,
      sortOptions,
      filterOptions,
      estimateItemSize,
      defaultGroupVisibleCount,
      groupLoadStep,
      groupShowMoreLabel,
      groupCollapseLabel,
      revealRequest,
      dragCapabilities,
      canDragGroup,
      canDragItem,
      canDropGroup,
      canDropItem,
    ],
  );

  // info 派生操作方法集合 - 受控/非受控分流
  const actions = useMemo<ResourceListActionMap>(
    () => ({
      // info 设置搜索查询
      setQuery: (query) => dispatch({ type: 'setQuery', query }),
      // info 设置过滤器集合
      setFilters: (filters) => dispatch({ type: 'setFilters', filters }),
      // info 切换某个过滤器
      toggleFilter: (filterId) => dispatch({ type: 'toggleFilter', filterId }),
      // info 设置排序
      setSort: (sortId) => dispatch({ type: 'setSort', sortId }),
      // info 设置激活项
      setActiveItem: (id) => dispatch({ type: 'setActiveItem', id }),
      // info 选中项 - 总是 dispatch 内部状态并回调外部
      selectItem: (id) => {
        dispatch({ type: 'selectItem', id });
        onSelectItem?.(id);
      },
      // info 通过分组头部选中首项 - 同步更新状态并回调外部
      selectGroupHeaderItem: (id) => {
        dispatch({ type: 'selectGroupHeaderItem', id });
        onSelectItem?.(id);
      },
      // info 进入重命名态
      startRename: (id) => dispatch({ type: 'startRename', id }),
      // info 提交重命名 - 总是 dispatch 并回调外部
      commitRename: (id, name) => {
        dispatch({ type: 'commitRename', id, name });
        onRenameItem?.(id, name);
      },
      // info 取消重命名
      cancelRename: () => dispatch({ type: 'cancelRename' }),
      // info 展开某组加载更多 - 携带默认数量与步长
      showMoreInGroup: (groupId) =>
        dispatch({
          type: 'showMoreInGroup',
          groupId,
          defaultVisibleCount: defaultGroupVisibleCount,
          loadStep: groupLoadStep,
        }),
      // info 折叠某组到默认数量
      collapseGroupItems: (groupId) => dispatch({ type: 'collapseGroupItems', groupId }),
      // info 展开多个分组
      expandGroups: (groupIds) => dispatch({ type: 'expandGroups', groupIds }),
      // info 折叠多个分组
      collapseGroups: (groupIds) => dispatch({ type: 'collapseGroups', groupIds }),
      // info 切换分组折叠态 - 受控时不 dispatch 仅回调，非受控时 dispatch
      toggleGroup: (groupId) => {
        if (isCollapsedControlled) {
          // info 计算新折叠集合
          const current = effectiveCollapsedGroups;
          const next = current.includes(groupId)
            ? current.filter((id) => id !== groupId)
            : [...current, groupId];
          onCollapsedStateChange?.(next);
        } else {
          dispatch({ type: 'toggleGroup', groupId });
        }
      },
      // info 拖拽排序 - 转发外部回调
      reorder: (payload) => onReorder?.(payload),
    }),
    [
      isCollapsedControlled,
      effectiveCollapsedGroups,
      onSelectItem,
      onRenameItem,
      onCollapsedStateChange,
      onReorder,
      defaultGroupVisibleCount,
      groupLoadStep,
    ],
  );

  // info 创建 UI Store 实例 - 整个生命周期保持单例
  const uiStoreRef = useRef<ResourceListUiService | null>(null);

  if (uiStoreRef.current === null) {
    uiStoreRef.current = new ResourceListUiService();
  }

  // info UI Store 单例引用
  const uiStore = uiStoreRef.current;

  // info 同步选中项到 UI Store
  useEffect(() => {
    uiStore.setSelectedId(effectiveSelectedId);
  }, [effectiveSelectedId, uiStore]);

  // info 同步激活项到 UI Store
  useEffect(() => {
    uiStore.setActiveId(state.activeId);
  }, [state.activeId, uiStore]);

  // info 同步重命名项到 UI Store
  useEffect(() => {
    uiStore.setRenamingId(state.renamingId);
  }, [state.renamingId, uiStore]);

  // info 同步定位高亮到 UI Store
  useEffect(() => {
    uiStore.setRevealFocus(state.revealFocus);
  }, [state.revealFocus, uiStore]);

  // info 同步分组状态记录到 UI Store
  useEffect(() => {
    viewGroups.forEach((vg) => {
      uiStore.setGroupRecord(vg.group.id, {
        collapsed: vg.collapsed,
        hasMore: vg.hasMore,
        canCollapseToDefault: vg.canCollapseToDefault,
        visibleCount: vg.visibleCount,
        totalCount: vg.totalCount,
      });
    });
  }, [viewGroups, uiStore]);

  // info 同步选中分组到 UI Store
  // 当 select-first-then-toggle 分组的首项被选中时，标记该分组为选中态
  useEffect(() => {
    if (effectiveSelectedId === null) {
      uiStore.setSelectedGroupId(null);
      return;
    }

    const selectedGroup = viewGroups.find((vg) =>
      vg.allItems.some((item) => getItemId(item) === effectiveSelectedId),
    );

    if (!selectedGroup) {
      uiStore.setSelectedGroupId(null);
      return;
    }

    const behavior = getGroupHeaderClickBehavior?.(selectedGroup.group) ?? 'toggle';

    if (behavior === 'select-first-then-toggle') {
      const firstItem = selectedGroup.allItems[0];
      if (firstItem && getItemId(firstItem) === effectiveSelectedId) {
        uiStore.setSelectedGroupId(selectedGroup.group.id);
        return;
      }
    }

    uiStore.setSelectedGroupId(null);
  }, [effectiveSelectedId, viewGroups, getItemId, getGroupHeaderClickBehavior, uiStore]);

  // info 同步项所属分组反向映射到 UI Store
  useEffect(() => {
    viewGroups.forEach((vg) => {
      vg.allItems.forEach((item) => {
        uiStore.setItemGroupId(getItemId(item), vg.group.id);
      });
    });
  }, [viewGroups, uiStore, getItemId]);

  // info 处理定位请求 - 清空过滤后定位并延时清除高亮
  useEffect(() => {
    // info 无请求时直接返回
    if (!revealRequest) {
      return;
    }

    // info 解构定位请求参数
    const { itemId, requestId, clearQuery, clearFilters } = revealRequest;

    // info 按需清空搜索查询
    if (clearQuery) {
      dispatch({ type: 'setQuery', query: '' });
    }

    // info 按需清空过滤器
    if (clearFilters) {
      dispatch({ type: 'setFilters', filters: [] });
    }

    // info 派发定位高亮动作
    dispatch({ type: 'revealItem', itemId, requestId });

    // info 1 秒后自动清除高亮
    const timer = setTimeout(() => dispatch({ type: 'clearRevealFocus' }), 1000);

    // info 清理定时器避免内存泄漏
    return () => clearTimeout(timer);
  }, [revealRequest]);

  // info 派生 Context 完整值 - 合并内部 state 与受控值
  const contextValue = useMemo<ResourceListContextValue<T>>(
    () => ({
      state: {
        ...state,
        selectedId: effectiveSelectedId,
        collapsedGroups: effectiveCollapsedGroups,
      },
      actions,
      meta,
      sourceItems: items,
      view,
    }),
    [state, effectiveSelectedId, effectiveCollapsedGroups, actions, meta, items, view],
  );

  // info 派生控制状态子集 - 用于搜索/过滤/排序栏
  const controlsState = useMemo<ResourceListControlsState>(
    () => ({
      filters: state.filters,
      query: state.query,
      sort: state.sort,
      status,
    }),
    [state.filters, state.query, state.sort, status],
  );

  // info 派生访问器子集 - 用于子组件获取项 ID 与标签
  const accessors = useMemo<ResourceListItemAccessors<T>>(
    () => ({ getItemId, getItemLabel }),
    [getItemId, getItemLabel],
  );

  // info 嵌套 8 个 Context.Provider - 按消费场景拆分避免全树重渲染
  return (
    <ResourceListContext.Provider
      value={contextValue as unknown as ResourceListContextValue<ResourceListItemBase>}
    >
      <ResourceListActionsContext.Provider value={actions}>
        <ResourceListControlsContext.Provider value={controlsState}>
          <ResourceListItemAccessorsContext.Provider
            value={accessors as unknown as ResourceListItemAccessors<ResourceListItemBase>}
          >
            <ResourceListMetaContext.Provider
              value={meta as unknown as ResourceListMeta<ResourceListItemBase>}
            >
              <ResourceListSourceItemsContext.Provider
                value={items as readonly ResourceListItemBase[]}
              >
                <ResourceListUiStoreContext.Provider value={uiStore}>
                  <ResourceListViewContext.Provider
                    value={view as unknown as ResourceListView<ResourceListItemBase>}
                  >
                    {children}
                  </ResourceListViewContext.Provider>
                </ResourceListUiStoreContext.Provider>
              </ResourceListSourceItemsContext.Provider>
            </ResourceListMetaContext.Provider>
          </ResourceListItemAccessorsContext.Provider>
        </ResourceListControlsContext.Provider>
      </ResourceListActionsContext.Provider>
    </ResourceListContext.Provider>
  );
}
