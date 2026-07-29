// info ResourceList 类型定义 - 资源列表框架的核心类型契约
import type { ReactNode } from 'react';

// info 列表项基础契约 - 所有资源项必须满足的最小字段
export type ResourceListItemBase = {
  id: string;
  name: string;
  description?: string;
};

// info 列表整体状态
export type ResourceListStatus = 'idle' | 'loading' | 'error' | 'empty';

// info 定位请求 - 滚动并高亮目标项
export type ResourceListRevealRequest = {
  itemId: string;
  requestId: number;
  clearQuery?: boolean;
  clearFilters?: boolean;
};

// info 分组定义
export type ResourceListGroup = {
  id: string;
  label: string;
  count?: number;
};

// info 分区定义（比分组更高一层）
export type ResourceListSection = {
  id: string;
  label: string;
  count?: number;
};

// info 分组种子 - 预置空分组以保证顺序
export type ResourceListGroupSeed = ResourceListGroup & {
  section?: ResourceListSection | null;
};

// info 分组头部图标上下文
export type ResourceListGroupHeaderIconContext = {
  collapsed: boolean;
};

// info 分组头部点击行为
export type ResourceListGroupHeaderClickBehavior =
  | 'toggle'
  | 'select-first-then-toggle'
  | 'none';

// info 排序选项
export type ResourceListSortOption<T extends ResourceListItemBase> = {
  id: string;
  label: string;
  comparator: (a: T, b: T) => number;
};

// info 过滤选项
export type ResourceListFilterOption<T extends ResourceListItemBase> = {
  id: string;
  label: string;
  predicate: (item: T) => boolean;
};

// info 拖拽能力开关
export type ResourceListDragCapabilities = {
  groups?: boolean;
  items?: boolean;
  itemSameGroup?: boolean;
  itemCrossGroup?: boolean;
};

// info 列表项拖拽排序载荷
export type ResourceListItemReorderPayload = {
  type: 'item';
  activeId: string;
  overId: string;
  position: 'before' | 'after';
  overType: 'group' | 'item';
  sourceGroupId: string;
  targetGroupId: string;
  sourceIndex: number;
  targetIndex: number;
};

// info 分组拖拽排序载荷
export type ResourceListGroupReorderPayload = {
  type: 'group';
  activeGroupId: string;
  overGroupId: string;
  overType: 'group' | 'item';
  sourceIndex: number;
  targetIndex: number;
};

// info 排序载荷联合类型
export type ResourceListReorderPayload =
  | ResourceListItemReorderPayload
  | ResourceListGroupReorderPayload;

// info 变体类型
export type ResourceListVariant =
  | 'session'
  | 'topic'
  | 'agent'
  | 'assistant'
  | 'history'
  | 'resource';

// info Provider 内部状态
export type ResourceListState = {
  activeId: string | null;
  query: string;
  filters: string[];
  sort: string | null;
  selectedId: string | null;
  revealFocus: { itemId: string; requestId: number } | null;
  renamingId: string | null;
  collapsedGroups: string[];
  groupVisibleCounts: Record<string, number>;
};

// info Action 映射类型
export type ResourceListActionMap = {
  setQuery: (query: string) => void;
  setFilters: (filters: string[]) => void;
  toggleFilter: (filterId: string) => void;
  setSort: (sortId: string | null) => void;
  setActiveItem: (id: string | null) => void;
  selectItem: (id: string) => void;
  selectGroupHeaderItem: (id: string) => void;
  startRename: (id: string) => void;
  commitRename: (id: string, name: string) => void;
  cancelRename: () => void;
  showMoreInGroup: (groupId: string) => void;
  collapseGroupItems: (groupId: string) => void;
  expandGroups: (groupIds: readonly string[]) => void;
  collapseGroups: (groupIds: readonly string[]) => void;
  toggleGroup: (groupId: string) => void;
  reorder: (payload: ResourceListReorderPayload) => void;
};

// info 元信息 - Provider 传递给子组件的配置
export type ResourceListMeta<T extends ResourceListItemBase> = {
  variant: ResourceListVariant;
  getItemId: (item: T) => string;
  getItemLabel: (item: T) => string;
  groups: ResourceListGroup[];
  sections: ResourceListSection[];
  getSectionHeaderAction?: (section: ResourceListSection) => ReactNode;
  getGroupHeaderAction?: (group: ResourceListGroup) => ReactNode;
  getGroupHeaderLeadingAction?: (
    group: ResourceListGroup,
    context: ResourceListGroupHeaderIconContext,
  ) => ReactNode;
  getGroupHeaderIcon?: (
    group: ResourceListGroup,
    context: ResourceListGroupHeaderIconContext,
  ) => ReactNode;
  isGroupHeaderIconVisible?: (
    group: ResourceListGroup,
    context: ResourceListGroupHeaderIconContext,
  ) => boolean;
  getGroupHeaderClassName?: (group: ResourceListGroup) => string | undefined;
  getGroupHeaderTooltip?: (group: ResourceListGroup) => string | undefined;
  getGroupHeaderClickBehavior: (
    group: ResourceListGroup,
  ) => ResourceListGroupHeaderClickBehavior;
  onEmptyGroupHeaderClick?: (group: ResourceListGroup) => boolean | void;
  sortOptions: ResourceListSortOption<T>[];
  filterOptions: ResourceListFilterOption<T>[];
  estimateItemSize: (index: number) => number;
  defaultGroupVisibleCount: number;
  groupLoadStep: number;
  groupShowMoreLabel?: string;
  groupCollapseLabel?: string;
  revealRequest?: ResourceListRevealRequest;
  dragCapabilities: ResourceListDragCapabilities;
  canDragGroup?: (group: ResourceListGroup, groupIndex: number) => boolean;
  canDragItem?: (args: {
    item: T;
    itemIndex: number;
    group: ResourceListGroup;
    groupIndex: number;
    itemIndexInGroup: number;
  }) => boolean;
  canDropGroup?: (args: {
    activeGroupId: string;
    overGroupId: string;
    overType: 'group' | 'item';
    sourceIndex: number;
    targetIndex: number;
  }) => boolean;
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
};

// info 视图层分组 - 派生后的分组数据
export type ResourceListViewGroup<T extends ResourceListItemBase> = {
  group: ResourceListGroup;
  allItems: T[];
  items: T[];
  totalCount: number;
  visibleCount: number;
  hasMore: boolean;
  canCollapseToDefault: boolean;
  collapsed: boolean;
};

// info 视图层分区
export type ResourceListViewSection<T extends ResourceListItemBase> = {
  section: ResourceListSection;
  groups: ResourceListViewGroup<T>[];
  allItems: T[];
  totalCount: number;
  collapsed: boolean;
};

// info 完整视图
export type ResourceListView<T extends ResourceListItemBase> = {
  items: T[];
  visibleItems: T[];
  groups: ResourceListViewGroup<T>[];
  sections: ResourceListViewSection<T>[];
};

// info Context 完整值
export type ResourceListContextValue<T extends ResourceListItemBase> = {
  state: ResourceListState;
  actions: ResourceListActionMap;
  meta: ResourceListMeta<T>;
  sourceItems: readonly T[];
  view: ResourceListView<T>;
};

// info 控制状态子集
export type ResourceListControlsState = Pick<
  ResourceListState,
  'filters' | 'query' | 'sort'
> & {
  status: ResourceListStatus;
};

// info 访问器子集
export type ResourceListItemAccessors<T extends ResourceListItemBase> = Pick<
  ResourceListMeta<T>,
  'getItemId' | 'getItemLabel'
>;

// info 行级状态快照 - 用于细粒度订阅
export type ResourceListRowStateSnapshot = {
  active: boolean;
  selected: boolean;
  renaming: boolean;
  dragging: boolean;
  revealFocused: boolean;
};

// info 分组级状态快照
export type ResourceListGroupStateSnapshot = {
  collapsed: boolean;
  selected: boolean;
  hasMore: boolean;
  canCollapseToDefault: boolean;
  visibleCount: number;
  totalCount: number;
};

// info 生成 DOM id
export function getResourceListOptionDomId(itemId: string): string {
  return `resource-list-option-${encodeURIComponent(itemId)}`;
}
