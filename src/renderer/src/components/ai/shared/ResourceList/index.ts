// info ResourceList 框架统一导出 - barrel 文件

// info Provider
export { ResourceListProvider } from './base/ResourceListProvider';
export type { ResourceListProviderProps } from './base/ResourceListProvider';

// info 复合组件
export { ResourceList } from './base/ResourceList';

// info 类型定义
export type {
  ResourceListItemBase,
  ResourceListStatus,
  ResourceListRevealRequest,
  ResourceListGroup,
  ResourceListSection,
  ResourceListGroupSeed,
  ResourceListGroupHeaderIconContext,
  ResourceListGroupHeaderClickBehavior,
  ResourceListSortOption,
  ResourceListFilterOption,
  ResourceListDragCapabilities,
  ResourceListItemReorderPayload,
  ResourceListGroupReorderPayload,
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
  ResourceListRowStateSnapshot,
  ResourceListGroupStateSnapshot,
} from './base/types';

// info Context Hook
export {
  useResourceList,
  useResourceListActions,
  useResourceListControlsState,
  useResourceListItemAccessors,
  useResourceListMeta,
  useResourceListSourceItems,
  useResourceListUiStore,
  useResourceListView,
  useResourceListRowState,
  useResourceListGroupState,
} from './base/ResourceListContext';

// info 分组工具
export {
  getResourceTimeBucket,
  composeResourceListGroupResolvers,
  createPinnedGroupResolver,
  createTimeGroupResolver,
  createPinnedFirstSorter,
  sortByResourceGroupRank,
  sortRankedResourceItems,
  compareResourceRecency,
} from './base/resourceListGrouping';

// info 拖拽排序工具
export {
  compareResourceOrderKey,
  buildResourceListItemDropAnchor,
  buildResourceListGroupDropAnchor,
  moveResourceListStringGroupAfterDrop,
  withResourceListGroupIdPrefix,
} from './base/resourceListReorder';

// info UI Service
export { ResourceListUiService } from './base/ResourceListUiService';

// info 虚拟列表组件
export {
  DynamicVirtualList,
  GroupedVirtualList,
  GroupedSortableVirtualList,
} from './base/VirtualList';
export type {
  DynamicVirtualListRef,
  GroupedVirtualListGroup,
} from './base/VirtualList';
