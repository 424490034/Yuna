// info ResourceList - 资源列表框架复合组件入口
// info 由 Frame/Header/Search/Body/Item 等 22 个子组件组成
// info 子组件之间通过 ResourceListContext 协作，由 Provider 统一注入状态
import { useCallback, useMemo, useState } from 'react';
import type {
  CSSProperties,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from 'react';
import styled from 'styled-components';
import { Dropdown, Input, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import {
  DownOutlined,
  FilterOutlined,
  RightOutlined,
  SearchOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';

// info 项目样式 token
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 资源列表类型定义
import type {
  ResourceListItemBase,
  ResourceListGroup,
  ResourceListReorderPayload,
} from './types';
import { getResourceListOptionDomId } from './types';

// info ResourceList Context 钩子
import {
  useResourceList,
  useResourceListActions,
  useResourceListControlsState,
  useResourceListItemAccessors,
  useResourceListMeta,
  useResourceListView,
  useResourceListRowState,
  useResourceListGroupState,
} from './ResourceListContext';

// info 虚拟列表组件
import {
  GroupedVirtualList,
  GroupedSortableVirtualList,
  type GroupedVirtualListGroup,
} from './VirtualList';

// ============================================================
// info 样式组件
// ============================================================

// info 最外层容器 - 列表框架本体
const FrameContainer = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--sidebar);
  padding: 6px;
  border-right: 0.5px solid var(--border);
  color: var(--sidebar-foreground);
`;

// info 顶部标题栏容器
const HeaderContainer = styled.div`
  flex-shrink: 0;
  padding: 6px 4px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// info 顶部操作行容器（新建按钮 + 搜索框）
const HeaderActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
`;

// info 头部图标按钮 - cherry-studio 风格 28x28
const HeaderActionButtonElement = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: color-mix(in srgb, var(--sidebar-foreground) 55%, transparent);
  cursor: pointer;
  font-size: ${FontSize.Medium};
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
    color: var(--sidebar-foreground);
  }
`;

// info 头部"新建 XXX"条目容器 - cherry-studio 风格
const HeaderItemElement = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
  color: color-mix(in srgb, var(--sidebar-foreground) 70%, transparent);
  font-size: 13px;
  font-weight: ${FontWeight.Medium};
  line-height: 20px;
  flex: 1;
  min-width: 0;
  min-height: 32px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
    color: var(--sidebar-foreground);
  }

  & svg {
    width: 16px;
    height: 16px;
  }
`;

// info 头部条目标签文本
const HeaderItemLabel = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 头部条目快捷键提示
const HeaderItemShortcut = styled.span`
  flex-shrink: 0;
  color: color-mix(in srgb, var(--sidebar-foreground) 50%, transparent);
  font-size: ${FontSize.XSmall};
`;

// info 搜索输入框容器
const SearchWrapper = styled.div`
  flex: 1;
  min-width: 0;
`;

// info 搜索输入框内部布局
const SearchInner = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
`;

// info 搜索输入框左侧图标
const SearchIconElement = styled.span`
  position: absolute;
  left: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: color-mix(in srgb, var(--muted-foreground) 60%, transparent);
  font-size: 12px;
  pointer-events: none;
`;

// info 搜索输入框 - cherry-studio 风格圆角搜索
const SearchInput = styled.input`
  width: 100%;
  height: 28px;
  padding: 0 10px 0 26px;
  border-radius: 9999px;
  border: 1px solid var(--sidebar-border);
  background: var(--sidebar);
  color: var(--sidebar-foreground);
  font-size: 10px;
  outline: none;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;

  &::placeholder {
    color: color-mix(in srgb, var(--muted-foreground) 60%, transparent);
    font-size: 10px;
  }

  &:hover {
    background: color-mix(in srgb, var(--sidebar-accent) 50%, transparent);
  }

  &:focus {
    border-color: var(--sidebar-ring);
    background: var(--sidebar-accent);
  }
`;

// info 过滤栏容器
const FilterBarContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  flex-shrink: 0;
`;

// info 过滤栏触发按钮 - 通用图标按钮
const FilterBarTrigger = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 4px;
  border: none;
  background-color: ${({ $active }) =>
    $active ? 'var(--sidebar-accent)' : 'transparent'};
  color: ${({ $active }) =>
    $active
      ? 'var(--sidebar-foreground)'
      : 'color-mix(in srgb, var(--sidebar-foreground) 60%, transparent)'};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
    color: var(--sidebar-foreground);
  }
`;

// info 过滤栏触发按钮文字
const FilterBarTriggerLabel = styled.span`
  white-space: nowrap;
`;

// info 分组头部外层容器 - 交互行高 38px，内部内容垂直居中
const GroupHeaderContainer = styled.div<{ $selected?: boolean }>`
  height: 38px;
  display: flex;
  align-items: center;
  padding: 0 10px;
  user-select: none;
  cursor: pointer;
  gap: 4px;
  border-radius: 8px;
  background-color: ${({ $selected }) =>
    $selected ? 'var(--sidebar-accent)' : 'transparent'};
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
  }
`;

// info 分组头部折叠箭头图标 - 默认隐藏，hover/focus 时显示
const GroupHeaderArrow = styled.span<{ $collapsed?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  color: color-mix(in srgb, var(--sidebar-foreground) 55%, transparent);
  font-size: 11px;
  opacity: 0;
  transform: ${({ $collapsed }) =>
    $collapsed ? 'rotate(0deg)' : 'rotate(90deg)'};
  transition:
    opacity 0.15s ease,
    transform 0.15s ease;

  ${GroupHeaderContainer}:hover &,
  ${GroupHeaderContainer}:focus-within & {
    opacity: 1;
  }
`;

// info 分组头部标签 + 计数包装器
const GroupHeaderLabelWrap = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
`;

// info 分组头部标签
const GroupHeaderLabel = styled.span`
  font-size: 13px;
  font-weight: ${FontWeight.Medium};
  line-height: 20px;
  color: var(--sidebar-foreground);
`;

// info 分组头部计数 - 紧跟在 label 之后
const GroupHeaderCount = styled.span`
  font-size: 12px;
  font-weight: ${FontWeight.Medium};
  color: color-mix(in srgb, var(--muted-foreground) 40%, transparent);
  line-height: 16px;
`;

// info 分组头部右侧动作容器
const GroupHeaderTrailing = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
`;

// info 分组头部专用图标按钮 - 比 HeaderActionButton 更小
const GroupHeaderActionButtonElement = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: none;
  background-color: transparent;
  color: color-mix(in srgb, var(--sidebar-foreground) 55%, transparent);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
    color: var(--sidebar-foreground);
  }
`;

// info 分组"显示更多/收起"按钮
const GroupShowMoreElement = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background-color: transparent;
  color: color-mix(in srgb, var(--muted-foreground) 55%, transparent);
  cursor: pointer;
  font-size: 11px;
  font-weight: ${FontWeight.Medium};
  line-height: 16px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: color-mix(in srgb, var(--sidebar-accent) 60%, transparent);
    color: var(--sidebar-foreground);
  }
`;

// info section 一键折叠按钮
const SectionCollapseActionButtonElement = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: none;
  background-color: transparent;
  color: color-mix(in srgb, var(--sidebar-foreground) 55%, transparent);
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  &:hover {
    background-color: var(--sidebar-accent);
    color: var(--sidebar-foreground);
  }
`;

// info 列表主体容器
const BodyContainer = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

// info 列表项容器 - cherry-studio 风格：32px 视觉高度、8px 圆角、精确过渡
const ItemElement = styled.div<{
  $active?: boolean;
  $selected?: boolean;
  $revealFocused?: boolean;
}>`
  position: relative;
  display: flex;
  align-items: center;
  padding: 0 10px;
  height: 32px;
  border-radius: 8px;
  cursor: pointer;
  gap: 6px;
  background-color: ${({ $active, $selected }) =>
    $active
      ? 'var(--sidebar-accent)'
      : $selected
        ? 'var(--sidebar-accent)'
        : 'transparent'};
  color: color-mix(in srgb, var(--sidebar-foreground) 80%, transparent);
  transition:
    background-color 0.15s ease,
    color 0.15s ease,
    outline 0.15s ease;
  overflow: hidden;
  contain: layout paint;
  outline: ${({ $revealFocused }) =>
    $revealFocused ? '1px solid var(--sidebar-ring)' : 'none'};
  outline-offset: -1px;

  &:hover {
    background-color: ${({ $active }) =>
      $active
        ? 'var(--sidebar-accent)'
        : 'color-mix(in srgb, var(--sidebar-accent) 60%, transparent)'};
  }
`;

// info 列表项前缀槽
const ItemLeadingSlotElement = styled.div`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
`;

// info 列表项标题 - cherry-studio 风格：常态 16px fade mask，hover 时让出操作按钮区域
const ItemTitleElement = styled.div`
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: ${FontWeight.Regular};
  line-height: 20px;
  color: color-mix(in srgb, var(--sidebar-foreground) 70%, transparent);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: margin 0.15s ease;
  mask-image: linear-gradient(to right, #000 calc(100% - 16px), transparent);
  -webkit-mask-image: linear-gradient(
    to right,
    #000 calc(100% - 16px),
    transparent
  );

  [aria-selected='true'] & {
    font-weight: ${FontWeight.Medium};
    color: var(--sidebar-foreground);
  }

  ${ItemElement}:hover &,
  ${ItemElement}:focus-within &,
  ${ItemElement}[aria-selected='true'] & {
    margin-right: 48px;
  }
`;

// info 列表项操作容器 - cherry-studio 风格：绝对定位 + hover 显示
const ItemActionsElement = styled.div`
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s ease;

  ${ItemElement}:hover &,
  ${ItemElement}:focus-within &,
  ${ItemElement}[data-active='true'] & {
    opacity: 1;
    pointer-events: auto;
  }
`;

// info 列表项操作图标按钮
const ItemActionElement = styled.button<{ $danger?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: none;
  background-color: transparent;
  color: ${({ $danger }) =>
    $danger ? 'var(--text-red)' : 'color-mix(in srgb, var(--sidebar-foreground) 70%, transparent)'};
  cursor: pointer;
  font-size: ${FontSize.XSmall};
  flex-shrink: 0;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;

  & svg {
    width: 14px;
    height: 14px;
  }

  &:hover {
    background-color: var(--sidebar-accent);
    color: ${({ $danger }) =>
      $danger ? 'var(--text-red)' : 'var(--sidebar-foreground)'};
  }
`;

// info 内联重命名输入框样式包装
const RenameFieldWrapper = styled.div`
  width: 100%;
`;

// info 空态容器
const EmptyStateElement = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  text-align: center;
  color: color-mix(in srgb, var(--sidebar-foreground) 55%, transparent);
  font-size: ${FontSize.Small};
`;

// info 加载态容器
const LoadingStateElement = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
`;

// info 错误态容器
const ErrorStateElement = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  color: var(--destructive);
  font-size: ${FontSize.Small};
  text-align: center;
`;

// ============================================================
// info 1. Frame - 最外层容器
// ============================================================

// info Frame Props
interface ResourceListFrameProps {
  // info 子节点
  children: ReactNode;
  // info 附加类名
  className?: string;
}

/**
 * ResourceListFrame - 资源列表最外层容器。
 * 读取 meta.variant 设置 data-resource-list-variant 属性，便于外部样式定制。
 */
export function ResourceListFrame({
  children,
  className,
}: ResourceListFrameProps) {
  // info 读取元信息中的变体标识
  const { meta } = useResourceList();

  return (
    <FrameContainer
      className={className}
      data-resource-list-variant={meta.variant}
    >
      {children}
    </FrameContainer>
  );
}

// ============================================================
// info 2. Header - 顶部标题栏容器
// ============================================================

// info Header Props
interface ResourceListHeaderProps {
  // info 子节点
  children: ReactNode;
  // info 附加类名
  className?: string;
}

/**
 * ResourceListHeader - 顶部标题栏容器。
 * 默认将子元素（新建按钮、搜索框等）放入操作行，保持水平排列。
 */
export function ResourceListHeader({
  children,
  className,
}: ResourceListHeaderProps) {
  return (
    <HeaderContainer className={className}>
      <HeaderActionRow>{children}</HeaderActionRow>
    </HeaderContainer>
  );
}

// ============================================================
// info 3. HeaderActionButton - 头部通用图标按钮
// ============================================================

// info HeaderActionButton Props
interface ResourceListHeaderActionButtonProps {
  // info 按钮图标节点
  icon: ReactNode;
  // info 点击回调
  onClick?: () => void;
  // info 鼠标悬停提示文字
  title?: string;
  // info 附加类名
  className?: string;
}

/**
 * ResourceListHeaderActionButton - 头部通用图标按钮。
 * 28x28 尺寸，hover 时高亮背景。
 */
export function ResourceListHeaderActionButton({
  icon,
  onClick,
  title,
  className,
}: ResourceListHeaderActionButtonProps) {
  // info 渲染图标按钮，有 title 时包裹 Tooltip
  const button = (
    <HeaderActionButtonElement
      type="button"
      className={className}
      onClick={onClick}
      aria-label={title}
    >
      {icon}
    </HeaderActionButtonElement>
  );

  // info 无提示文字直接返回按钮
  if (title === undefined) {
    return button;
  }

  // info 有提示文字时包裹 Tooltip
  return <Tooltip title={title}>{button}</Tooltip>;
}

// ============================================================
// info 4. HeaderItem - 头部"新建 XXX"型条目
// ============================================================

// info HeaderItem Props
interface ResourceListHeaderItemProps {
  // info 前缀图标节点（可选）
  icon?: ReactNode;
  // info 条目标签文本
  label: string;
  // info 点击回调
  onClick?: () => void;
  // info 快捷键提示文本
  shortcut?: string;
}

/**
 * ResourceListHeaderItem - 头部"新建 XXX"型条目。
 * 可点击的整宽条目，右侧可显示快捷键提示。
 */
export function ResourceListHeaderItem({
  icon,
  label,
  onClick,
  shortcut,
}: ResourceListHeaderItemProps) {
  return (
    <HeaderItemElement onClick={onClick} role="button" tabIndex={0}>
      {/* info 前缀图标（可选） */}
      {icon !== undefined && (
        <ItemLeadingSlotElement>{icon}</ItemLeadingSlotElement>
      )}
      {/* info 条目标签 */}
      <HeaderItemLabel>{label}</HeaderItemLabel>
      {/* info 快捷键提示（可选） */}
      {shortcut !== undefined && (
        <HeaderItemShortcut>{shortcut}</HeaderItemShortcut>
      )}
    </HeaderItemElement>
  );
}

// ============================================================
// info 5. Search - 搜索输入框
// ============================================================

// info Search Props
interface ResourceListSearchProps {
  // info 占位提示文本
  placeholder?: string;
}

/**
 * ResourceListSearch - 搜索输入框。
 * 从控制状态读取 query，通过 actions.setQuery 更新。
 */
export function ResourceListSearch({ placeholder }: ResourceListSearchProps) {
  // info 读取控制状态中的查询关键字
  const { query } = useResourceListControlsState();
  // info 获取操作方法
  const actions = useResourceListActions();

  // info 输入变更回调
  const handleChange = useCallback(
    (event: { target: { value: string } }) => {
      // info 同步查询关键字到状态
      actions.setQuery(event.target.value);
    },
    [actions],
  );

  return (
    <SearchWrapper>
      <SearchInner>
        {/* info 搜索图标 */}
        <SearchIconElement>
          <SearchOutlined />
        </SearchIconElement>
        {/* info 受控搜索输入 */}
        <SearchInput
          type="text"
          placeholder={placeholder}
          value={query}
          onChange={handleChange}
        />
      </SearchInner>
    </SearchWrapper>
  );
}

// ============================================================
// info 6. FilterBar - 过滤/排序按钮栏
// ============================================================

/**
 * ResourceListFilterBar - 过滤/排序按钮栏。
 * 从 meta 读取 sortOptions 和 filterOptions，
 * 从 controlsState 读取当前 sort 和 filters，
 * 通过 actions.setSort / toggleFilter 更新。
 */
export function ResourceListFilterBar() {
  // info 读取元信息中的排序与过滤选项
  const { sortOptions, filterOptions } = useResourceListMeta();
  // info 读取控制状态中的当前排序与过滤
  const { sort, filters } = useResourceListControlsState();
  // info 获取排序与过滤操作方法
  const { setSort, toggleFilter } = useResourceListActions();

  // info 排序菜单项
  const sortMenuItems = useMemo<MenuProps['items']>(() => {
    // info 无排序选项返回空数组
    if (sortOptions.length === 0) {
      return [];
    }

    // info 构造排序菜单
    return sortOptions.map((option) => ({
      key: option.id,
      label: option.label,
    }));
  }, [sortOptions]);

  // info 排序菜单点击回调
  const handleSortMenuClick = useCallback(
    (info: { key: string }) => {
      // info 设置当前排序
      setSort(info.key);
    },
    [setSort],
  );

  // info 当前排序选项标签
  const currentSortLabel = useMemo(() => {
    // info 无选中排序返回默认标签
    if (sort === null) {
      return sortOptions.length > 0 ? sortOptions[0].label : '排序';
    }

    // info 查找匹配的排序选项标签
    const matched = sortOptions.find((option) => option.id === sort);
    return matched !== undefined ? matched.label : '排序';
  }, [sort, sortOptions]);

  // info 当前激活的过滤器数量
  const activeFilterCount = filters.length;

  // info 过滤菜单项
  const filterMenuItems = useMemo<MenuProps['items']>(() => {
    // info 无过滤选项返回空数组
    if (filterOptions.length === 0) {
      return [];
    }

    // info 构造过滤菜单（多选）
    return filterOptions.map((option) => ({
      key: option.id,
      label: option.label,
    }));
  }, [filterOptions]);

  // info 过滤菜单点击回调
  const handleFilterMenuClick = useCallback(
    (info: { key: string }) => {
      // info 切换过滤器的选中状态
      toggleFilter(info.key);
    },
    [toggleFilter],
  );

  // info 无排序与过滤选项时不渲染过滤栏
  if (sortOptions.length === 0 && filterOptions.length === 0) {
    return null;
  }

  return (
    <FilterBarContainer>
      {/* info 排序按钮（存在排序选项时渲染） */}
      {sortOptions.length > 0 && (
        <Dropdown
          menu={{ items: sortMenuItems, onClick: handleSortMenuClick }}
          trigger={['click']}
        >
          <FilterBarTrigger type="button">
            <SortAscendingOutlined />
            <FilterBarTriggerLabel>{currentSortLabel}</FilterBarTriggerLabel>
            <DownOutlined style={{ fontSize: FontSize.XXSmall }} />
          </FilterBarTrigger>
        </Dropdown>
      )}

      {/* info 过滤按钮（存在过滤选项时渲染） */}
      {filterOptions.length > 0 && (
        <Dropdown
          menu={{ items: filterMenuItems, onClick: handleFilterMenuClick }}
          trigger={['click']}
        >
          <FilterBarTrigger type="button" $active={activeFilterCount > 0}>
            <FilterOutlined />
            <FilterBarTriggerLabel>
              {activeFilterCount > 0 ? `过滤(${activeFilterCount})` : '过滤'}
            </FilterBarTriggerLabel>
            <DownOutlined style={{ fontSize: FontSize.XXSmall }} />
          </FilterBarTrigger>
        </Dropdown>
      )}
    </FilterBarContainer>
  );
}

// ============================================================
// info 7. GroupHeader - 分组标题
// ============================================================

// info GroupHeader Props
interface ResourceListGroupHeaderProps {
  // info 分组 ID
  groupId: string;
}

/**
 * ResourceListGroupHeader - 分组标题。
 * 从分组状态读取 collapsed，通过 actions.toggleGroup 切换折叠。
 * 点击行为由 meta.getGroupHeaderClickBehavior 决定。
 */
export function ResourceListGroupHeader({
  groupId,
}: ResourceListGroupHeaderProps) {
  // info 读取元信息
  const meta = useResourceListMeta();
  // info 获取操作方法
  const actions = useResourceListActions();
  // info 读取视图分组完整项列表
  const view = useResourceListView();
  // info 读取分组级状态
  const { collapsed, selected, totalCount } =
    useResourceListGroupState(groupId);

  // info 查找当前分组元信息
  const group = useMemo<ResourceListGroup | undefined>(
    () => meta.groups.find((item) => item.id === groupId),
    [meta.groups, groupId],
  );

  // info 查找当前视图分组以获取完整项列表
  const viewGroup = useMemo(
    () => view.groups.find((vg) => vg.group.id === groupId),
    [view.groups, groupId],
  );

  // info 分组头部点击行为（group 可能为 undefined，后续判断）
  const behavior =
    group !== undefined ? meta.getGroupHeaderClickBehavior(group) : 'none';

  // info 是否可折叠
  const isCollapsible = behavior !== 'none';

  // info 头部点击回调（Hooks 必须在条件 return 之前调用）
  const handleClick = useCallback(() => {
    // info 不可折叠时直接返回
    if (!isCollapsible) {
      return;
    }

    // info select-first-then-toggle 行为：未选中首项时先选中首项，再折叠
    if (behavior === 'select-first-then-toggle' && !selected) {
      const firstItem = viewGroup?.allItems[0];
      if (firstItem !== undefined) {
        actions.selectGroupHeaderItem(meta.getItemId(firstItem));
        return;
      }

      // info 空分组时委托给消费方处理
      if (meta.onEmptyGroupHeaderClick) {
        const handled = meta.onEmptyGroupHeaderClick(group!);
        if (handled !== false) {
          return;
        }
      }
    }

    // info 切换分组折叠状态
    actions.toggleGroup(groupId);
  }, [
    actions,
    groupId,
    group,
    behavior,
    selected,
    viewGroup,
    meta,
    isCollapsible,
  ]);

  // info 分组缺失时不渲染（所有 Hooks 已在上文调用完毕）
  if (group === undefined) {
    return null;
  }

  // info 自定义头部类名
  const customClassName = meta.getGroupHeaderClassName?.(group);

  // info 自定义头部 Tooltip
  const tooltip = meta.getGroupHeaderTooltip?.(group);

  // info 自定义头部右侧动作
  const trailingAction = meta.getGroupHeaderAction?.(group);

  // info 头部图标上下文
  const iconContext = { collapsed };

  // info 自定义头部图标
  const customIcon = meta.getGroupHeaderIcon?.(group, iconContext);

  // info 头部图标是否可见
  const iconVisible =
    meta.isGroupHeaderIconVisible?.(group, iconContext) ?? true;

  // info 渲染头部内容
  const headerContent = (
    <GroupHeaderContainer
      className={customClassName}
      onClick={handleClick}
      $selected={selected}
      role="button"
      aria-expanded={!collapsed}
      tabIndex={0}
    >
      {/* info 折叠箭头图标（或自定义图标） */}
      <GroupHeaderArrow $collapsed={collapsed}>
        {customIcon !== undefined && iconVisible ? (
          customIcon
        ) : (
          <RightOutlined />
        )}
      </GroupHeaderArrow>

      {/* info 分组标签与计数 */}
      <GroupHeaderLabelWrap>
        <GroupHeaderLabel>{group.label}</GroupHeaderLabel>
        {totalCount > 0 && <GroupHeaderCount>{totalCount}</GroupHeaderCount>}
      </GroupHeaderLabelWrap>

      {/* info 右侧自定义动作 */}
      {trailingAction !== undefined && (
        <GroupHeaderTrailing onClick={(e) => e.stopPropagation()}>
          {trailingAction}
        </GroupHeaderTrailing>
      )}
    </GroupHeaderContainer>
  );

  // info 有 Tooltip 时包裹
  if (tooltip !== undefined) {
    return <Tooltip title={tooltip}>{headerContent}</Tooltip>;
  }

  return headerContent;
}

// ============================================================
// info 8. GroupShowMore - 分组底部"显示更多/收起"
// ============================================================

// info GroupShowMore Props
interface ResourceListGroupShowMoreProps {
  // info 分组 ID
  groupId: string;
}

/**
 * ResourceListGroupShowMore - 分组底部"显示更多/收起"按钮。
 * hasMore 时显示"显示更多"，canCollapseToDefault 时显示"收起"。
 */
export function ResourceListGroupShowMore({
  groupId,
}: ResourceListGroupShowMoreProps) {
  // info 读取元信息
  const meta = useResourceListMeta();
  // info 获取操作方法
  const actions = useResourceListActions();
  // info 读取分组级状态
  const { hasMore, canCollapseToDefault } = useResourceListGroupState(groupId);

  // info 显示更多回调
  const handleShowMore = useCallback(() => {
    // info 增加分组可见数量
    actions.showMoreInGroup(groupId);
  }, [actions, groupId]);

  // info 收起回调
  const handleCollapse = useCallback(() => {
    // info 收起分组条目到默认数量
    actions.collapseGroupItems(groupId);
  }, [actions, groupId]);

  // info 既无更多可显示也无法收起时不渲染
  if (!hasMore && !canCollapseToDefault) {
    return null;
  }

  return (
    <>
      {/* info 显示更多按钮 */}
      {hasMore && (
        <GroupShowMoreElement type="button" onClick={handleShowMore}>
          {meta.groupShowMoreLabel ?? '显示更多'}
        </GroupShowMoreElement>
      )}

      {/* info 收起按钮 */}
      {canCollapseToDefault && !hasMore && (
        <GroupShowMoreElement type="button" onClick={handleCollapse}>
          {meta.groupCollapseLabel ?? '收起'}
        </GroupShowMoreElement>
      )}
    </>
  );
}

// ============================================================
// info 9. Body - 列表主体
// ============================================================

// info Body Props
interface ResourceListBodyProps<T extends ResourceListItemBase> {
  // info 单条目渲染函数
  renderItem: (item: T, index: number) => ReactNode;
  // info 是否启用拖拽排序
  draggable?: boolean;
  // info 附加类名
  className?: string;
}

/**
 * ResourceListBody - 列表主体。
 * 根据状态决定渲染 LoadingState / ErrorState / EmptyState / 虚拟列表。
 */
export function ResourceListBody<T extends ResourceListItemBase>(
  props: ResourceListBodyProps<T>,
) {
  // info 解构 Props
  const { renderItem, draggable = false, className } = props;

  // info 读取视图
  const view = useResourceListView<T>();
  // info 读取控制状态
  const { status } = useResourceListControlsState();

  // info 加载中时渲染加载态
  if (status === 'loading') {
    return <ResourceListLoadingState />;
  }

  // info 出错时渲染错误态
  if (status === 'error') {
    return <ResourceListErrorState />;
  }

  // info 可见条目为空时渲染空态
  if (view.visibleItems.length === 0) {
    return <ResourceListEmptyState />;
  }

  return (
    <BodyContainer className={className}>
      {/* info 根据 draggable 选择普通或可拖拽虚拟列表 */}
      {draggable ? (
        <ResourceListVirtualDraggableItems<T> renderItem={renderItem} />
      ) : (
        <ResourceListVirtualItems<T> renderItem={renderItem} />
      )}
    </BodyContainer>
  );
}

// ============================================================
// info 10. VirtualItems - 普通虚拟列表
// ============================================================

// info VirtualItems Props
interface ResourceListVirtualItemsProps<T extends ResourceListItemBase> {
  // info 单条目渲染函数
  renderItem: (item: T, index: number) => ReactNode;
}

/**
 * ResourceListVirtualItems - 普通虚拟列表。
 * 从视图读取 groups，构建 GroupedVirtualListGroup[] 后交给 GroupedVirtualList 渲染。
 */
export function ResourceListVirtualItems<T extends ResourceListItemBase>(
  props: ResourceListVirtualItemsProps<T>,
) {
  // info 解构 Props
  const { renderItem } = props;

  // info 读取视图
  const view = useResourceListView<T>();
  // info 读取元信息
  const meta = useResourceListMeta<T>();

  // info 构造分组虚拟列表数据
  const groups = useMemo<GroupedVirtualListGroup<T>[]>(() => {
    // info 逐个视图分组转换为虚拟列表分组
    return view.groups.map((viewGroup) => ({
      group: {
        id: viewGroup.group.id,
        label: viewGroup.group.label,
      },
      header: <ResourceListGroupHeader groupId={viewGroup.group.id} />,
      items: viewGroup.items,
      footer:
        viewGroup.hasMore || viewGroup.canCollapseToDefault ? (
          <ResourceListGroupShowMore groupId={viewGroup.group.id} />
        ) : null,
    }));
  }, [view.groups]);

  return (
    <GroupedVirtualList<T>
      groups={groups}
      estimateItemSize={meta.estimateItemSize}
      renderItem={renderItem}
    />
  );
}

// ============================================================
// info 11. VirtualDraggableItems - 可拖拽虚拟列表
// ============================================================

// info VirtualDraggableItems Props
interface ResourceListVirtualDraggableItemsProps<
  T extends ResourceListItemBase,
> {
  // info 单条目渲染函数
  renderItem: (item: T, index: number) => ReactNode;
}

/**
 * ResourceListVirtualDraggableItems - 可拖拽虚拟列表。
 * 在 VirtualItems 基础上叠加拖拽排序能力。
 */
export function ResourceListVirtualDraggableItems<
  T extends ResourceListItemBase,
>(props: ResourceListVirtualDraggableItemsProps<T>) {
  // info 解构 Props
  const { renderItem } = props;

  // info 读取视图
  const view = useResourceListView<T>();
  // info 读取元信息
  const meta = useResourceListMeta<T>();
  // info 获取操作方法
  const actions = useResourceListActions();

  // info 构造分组虚拟列表数据
  const groups = useMemo<GroupedVirtualListGroup<T>[]>(() => {
    // info 逐个视图分组转换为虚拟列表分组
    return view.groups.map((viewGroup) => ({
      group: {
        id: viewGroup.group.id,
        label: viewGroup.group.label,
      },
      header: <ResourceListGroupHeader groupId={viewGroup.group.id} />,
      items: viewGroup.items,
      footer:
        viewGroup.hasMore || viewGroup.canCollapseToDefault ? (
          <ResourceListGroupShowMore groupId={viewGroup.group.id} />
        ) : null,
    }));
  }, [view.groups]);

  // info 拖拽排序回调 - 将简化签名转换为完整 payload
  const handleReorder = useCallback(
    (activeId: string, overId: string) => {
      // info 遍历所有分组定位 active 与 over 的索引和所属分组
      let activeItem: T | undefined;
      let overItem: T | undefined;
      let activeGroupId = '';
      let overGroupId = '';
      let sourceIndex = -1;
      let targetIndex = -1;

      // info 遍历分组查找 active 与 over 条目位置
      view.groups.forEach((viewGroup) => {
        // info 遍历分组内条目
        viewGroup.items.forEach((item, indexInGroup) => {
          // info 匹配 active id
          if (meta.getItemId(item) === activeId) {
            activeItem = item;
            activeGroupId = viewGroup.group.id;
            sourceIndex = indexInGroup;
          }

          // info 匹配 over id
          if (meta.getItemId(item) === overId) {
            overItem = item;
            overGroupId = viewGroup.group.id;
            targetIndex = indexInGroup;
          }
        });
      });

      // info 未找到 active 或 over 时终止
      if (
        activeItem === undefined ||
        overItem === undefined ||
        sourceIndex < 0 ||
        targetIndex < 0
      ) {
        return;
      }

      // info 计算放置位置（before/after）
      const position: 'before' | 'after' =
        targetIndex > sourceIndex || activeGroupId !== overGroupId
          ? 'after'
          : 'before';

      // info 构造 item 排序 payload
      const payload: ResourceListReorderPayload = {
        type: 'item',
        activeId,
        overId,
        position,
        overType: 'item',
        sourceGroupId: activeGroupId,
        targetGroupId: overGroupId,
        sourceIndex,
        targetIndex,
      };

      // info 触发排序
      actions.reorder(payload);
    },
    [view.groups, meta, actions],
  );

  // info 构建 item id -> 位置信息的映射，供 canDragItem / canDropItem 查询
  const itemPositionMap = useMemo(() => {
    // info 映射结构
    const map = new Map<
      string,
      {
        group: ResourceListGroup;
        groupIndex: number;
        itemIndexInGroup: number;
        globalIndex: number;
      }
    >();

    // info 跨分组累计全局序号
    let globalIndex = 0;

    // info 遍历所有分组收集位置信息
    for (let gi = 0; gi < view.groups.length; gi += 1) {
      // info 当前分组
      const viewGroup = view.groups[gi];

      // info 遍历分组内条目
      for (let ii = 0; ii < viewGroup.items.length; ii += 1) {
        // info 当前条目
        const item = viewGroup.items[ii];

        // info 写入位置映射
        map.set(meta.getItemId(item), {
          group: viewGroup.group,
          groupIndex: gi,
          itemIndexInGroup: ii,
          globalIndex,
        });

        globalIndex += 1;
      }
    }

    return map;
  }, [view.groups, meta]);

  // info 条目可拖拽判断
  const canDragItem = useCallback(
    (item: T) => {
      // info 未启用条目拖拽时返回 false
      if (meta.dragCapabilities.items !== true) {
        return false;
      }

      // info 查找 item 在视图中的位置
      const pos = itemPositionMap.get(meta.getItemId(item));

      // info 委托给 meta 的细粒度判断
      return (
        meta.canDragItem?.({
          item,
          itemIndex: pos?.globalIndex ?? 0,
          group: pos?.group ?? { id: '', label: '' },
          groupIndex: pos?.groupIndex ?? 0,
          itemIndexInGroup: pos?.itemIndexInGroup ?? 0,
        }) ?? true
      );
    },
    [meta, itemPositionMap],
  );

  // info 条目可放置判断
  const canDropItem = useCallback(
    (activeItem: T, overItem: T) => {
      // info 未启用条目拖拽时返回 false
      if (meta.dragCapabilities.items !== true) {
        return false;
      }

      // info 查找 active 与 over 条目的位置
      const activePos = itemPositionMap.get(meta.getItemId(activeItem));
      const overPos = itemPositionMap.get(meta.getItemId(overItem));

      // info 委托给 meta 的细粒度判断
      return (
        meta.canDropItem?.({
          activeId: meta.getItemId(activeItem),
          activeItem,
          overId: meta.getItemId(overItem),
          overItem,
          overType: 'item',
          sourceGroup: activePos?.group ?? { id: '', label: '' },
          sourceGroupId: activePos?.group.id ?? '',
          sourceIndex: activePos?.itemIndexInGroup ?? 0,
          targetGroup: overPos?.group ?? { id: '', label: '' },
          targetGroupId: overPos?.group.id ?? '',
          targetIndex: overPos?.itemIndexInGroup ?? 0,
        }) ?? true
      );
    },
    [meta, itemPositionMap],
  );

  return (
    <GroupedSortableVirtualList<T>
      groups={groups}
      estimateItemSize={meta.estimateItemSize}
      renderItem={renderItem}
      getItemId={meta.getItemId}
      onReorder={handleReorder}
      canDragItem={canDragItem}
      canDropItem={canDropItem}
    />
  );
}

// ============================================================
// info 12. Item - 列表项容器
// ============================================================

// info Item Props
interface ResourceListItemProps<T extends ResourceListItemBase> {
  // info 列表项数据
  item: T;
  // info 子节点（自定义内容）
  children?: ReactNode;
  // info 附加类名
  className?: string;
}

/**
 * ResourceListItem - 列表项容器。
 * 从访问器读取 getItemId，从行级状态读取 active/selected 等状态。
 * 点击时调用 actions.selectItem。
 */
export function ResourceListItem<T extends ResourceListItemBase>(
  props: ResourceListItemProps<T>,
) {
  // info 解构 Props
  const { item, children, className } = props;

  // info 读取访问器
  const { getItemId } = useResourceListItemAccessors<T>();
  // info 获取操作方法
  const actions = useResourceListActions();

  // info 计算 item id
  const itemId = getItemId(item);

  // info 读取行级状态
  const { active, selected, revealFocused } = useResourceListRowState(itemId);

  // info 点击选中回调
  const handleClick = useCallback(() => {
    // info 选中当前条目
    actions.selectItem(itemId);
  }, [actions, itemId]);

  // info 生成 DOM id
  const domId = getResourceListOptionDomId(itemId);

  return (
    <ItemElement
      id={domId}
      className={className}
      $active={active}
      $selected={selected}
      $revealFocused={revealFocused}
      onClick={handleClick}
      role="option"
      aria-selected={selected}
      data-active={active ? 'true' : undefined}
      tabIndex={-1}
    >
      {children}
    </ItemElement>
  );
}

// ============================================================
// info 13. ItemAction - 列表项操作图标按钮
// ============================================================

// info ItemAction Props
interface ResourceListItemActionProps {
  // info 按钮图标节点
  icon: ReactNode;
  // info 点击回调
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  // info 鼠标悬停提示文字
  title?: string;
  // info 是否为危险操作（红色）
  danger?: boolean;
}

/**
 * ResourceListItemAction - 列表项操作图标按钮。
 * hover 时显示，danger 时为红色。支持 Popconfirm 嵌套（通过 children 包裹）。
 */
export function ResourceListItemAction({
  icon,
  onClick,
  title,
  danger = false,
}: ResourceListItemActionProps) {
  // info 阻止点击冒泡，避免触发列表项选中
  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      // info 阻止事件冒泡
      event.stopPropagation();
      // info 调用外部回调
      onClick?.(event);
    },
    [onClick],
  );

  // info 渲染图标按钮，有 title 时包裹 Tooltip
  const button = (
    <ItemActionElement
      type="button"
      $danger={danger}
      onClick={handleClick}
      aria-label={title}
    >
      {icon}
    </ItemActionElement>
  );

  // info 无提示文字直接返回按钮
  if (title === undefined) {
    return button;
  }

  // info 有提示文字时包裹 Tooltip
  return <Tooltip title={title}>{button}</Tooltip>;
}

// ============================================================
// info 14. ItemActions - 列表项操作按钮容器
// ============================================================

// info ItemActions Props
interface ResourceListItemActionsProps {
  // info 子节点（通常是多个 ItemAction）
  children: ReactNode;
}

/**
 * ResourceListItemActions - 列表项操作按钮容器。
 * 默认隐藏，hover/focus-within 时显示。
 */
export function ResourceListItemActions({
  children,
}: ResourceListItemActionsProps) {
  // info 阻止点击冒泡，避免触发列表项选中
  const handleClick = useCallback((event: MouseEvent<HTMLDivElement>) => {
    // info 阻止事件冒泡
    event.stopPropagation();
  }, []);

  return (
    <ItemActionsElement onClick={handleClick}>{children}</ItemActionsElement>
  );
}

// ============================================================
// info 15. ItemLeadingSlot - 列表项前缀图标槽
// ============================================================

// info ItemLeadingSlot Props
interface ResourceListItemLeadingSlotProps {
  // info 前缀节点
  children?: ReactNode;
}

/**
 * ResourceListItemLeadingSlot - 列表项前缀图标槽。
 * 用于显示头像、图标等前缀内容。
 */
export function ResourceListItemLeadingSlot({
  children,
}: ResourceListItemLeadingSlotProps) {
  // info 无子节点时不渲染
  if (children === undefined) {
    return null;
  }

  return <ItemLeadingSlotElement>{children}</ItemLeadingSlotElement>;
}

// ============================================================
// info 16. ItemTitle - 列表项标题文本
// ============================================================

// info ItemTitle Props
interface ResourceListItemTitleProps {
  // info 子节点（标题文本）
  children: ReactNode;
}

/**
 * ResourceListItemTitle - 列表项标题文本。
 * 超出部分省略号显示。
 */
export function ResourceListItemTitle({
  children,
}: ResourceListItemTitleProps) {
  return <ItemTitleElement>{children}</ItemTitleElement>;
}

// ============================================================
// info 17. RenameField - 内联重命名输入框
// ============================================================

// info RenameField Props
interface ResourceListRenameFieldProps<T extends ResourceListItemBase> {
  // info 待重命名的列表项
  item: T;
}

/**
 * ResourceListRenameField - 内联重命名输入框。
 * renaming=true 时渲染 antd Input，Enter 提交，Esc 取消，Blur 提交。
 * renaming=false 时返回 null。
 */
export function ResourceListRenameField<T extends ResourceListItemBase>(
  props: ResourceListRenameFieldProps<T>,
) {
  // info 解构 Props
  const { item } = props;

  // info 读取访问器
  const { getItemId, getItemLabel } = useResourceListItemAccessors<T>();
  // info 获取操作方法
  const actions = useResourceListActions();

  // info 计算 item id
  const itemId = getItemId(item);

  // info 读取行级状态中的重命名标记
  const { renaming } = useResourceListRowState(itemId);

  // info 本地输入值（受控）
  const [value, setValue] = useState<string>(() => getItemLabel(item));

  // info 非 renaming 状态时不渲染（useState 已在条件 return 之前调用，符合 Hooks 规则）
  if (!renaming) {
    return null;
  }

  // info 输入变更回调
  const handleChange = (event: { target: { value: string } }) => {
    // info 同步本地输入值
    setValue(event.target.value);
  };

  // info 提交重命名
  const commitRename = () => {
    // info 空值时取消
    const trimmed = value.trim();
    if (trimmed === '') {
      actions.cancelRename();
      return;
    }

    // info 值未变化时取消
    if (trimmed === getItemLabel(item)) {
      actions.cancelRename();
      return;
    }

    // info 提交新名称
    actions.commitRename(itemId, trimmed);
  };

  // info 取消重命名
  const cancelRename = () => {
    // info 恢复初始值
    setValue(getItemLabel(item));
    // info 取消重命名态
    actions.cancelRename();
  };

  // info 键盘事件处理
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // info Enter 提交
    if (event.key === 'Enter') {
      event.preventDefault();
      commitRename();
      return;
    }

    // info Esc 取消
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelRename();
    }
  };

  // info 失焦提交
  const handleBlur = (_event: FocusEvent<HTMLInputElement>) => {
    // info 失焦时提交（空值或未变化内部会走取消）
    commitRename();
  };

  // info 阻止点击冒泡，避免触发列表项选中
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    // info 阻止事件冒泡
    event.stopPropagation();
  };

  // info 输入框聚焦时选中文本，便于覆盖输入
  const handleInputFocus = (event: FocusEvent<HTMLInputElement>) => {
    // info 选中全部文本
    event.target.select();
  };

  // info 内联输入框样式（紧凑型）
  const inputStyle: CSSProperties = {
    height: 24,
    fontSize: FontSize.Small,
  };

  return (
    <RenameFieldWrapper onClick={handleClick}>
      <Input
        size="small"
        variant="filled"
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onFocus={handleInputFocus}
        style={inputStyle}
      />
    </RenameFieldWrapper>
  );
}

// ============================================================
// info 18. EmptyState - 空态
// ============================================================

// info EmptyState Props
interface ResourceListEmptyStateProps {
  // info 自定义空态内容
  children?: ReactNode;
}

/**
 * ResourceListEmptyState - 空态提示。
 * 居中显示，可自定义内容。
 */
export function ResourceListEmptyState({
  children,
}: ResourceListEmptyStateProps) {
  return (
    <EmptyStateElement>
      {/* info 默认空态文本 */}
      {children ?? '暂无数据'}
    </EmptyStateElement>
  );
}

// ============================================================
// info 19. LoadingState - 加载态
// ============================================================

/**
 * ResourceListLoadingState - 加载态。
 * 渲染居中的 Spin 加载指示器。
 */
export function ResourceListLoadingState() {
  return (
    <LoadingStateElement>
      {/* info antd Spin 加载指示器 */}
      <span role="status" aria-live="polite">
        加载中...
      </span>
    </LoadingStateElement>
  );
}

// ============================================================
// info 20. ErrorState - 错误态
// ============================================================

// info ErrorState Props
interface ResourceListErrorStateProps {
  // info 自定义错误内容
  children?: ReactNode;
}

/**
 * ResourceListErrorState - 错误态提示。
 * 居中显示，红色文字，可自定义内容。
 */
export function ResourceListErrorState({
  children,
}: ResourceListErrorStateProps) {
  return (
    <ErrorStateElement>
      {/* info 默认错误文本 */}
      {children ?? '加载失败'}
    </ErrorStateElement>
  );
}

// ============================================================
// info 21. SectionCollapseActionButton - 一键折叠 section 按钮
// ============================================================

// info SectionCollapseActionButton Props
interface ResourceListSectionCollapseActionButtonProps {
  // info section ID
  sectionId: string;
}

/**
 * ResourceListSectionCollapseActionButton - 一键折叠 section 按钮。
 * 从 actions.collapseGroups 触发折叠 section 下所有分组。
 */
export function ResourceListSectionCollapseActionButton({
  sectionId,
}: ResourceListSectionCollapseActionButtonProps) {
  // info 读取元信息中的 sections
  const { sections, groups } = useResourceListMeta();
  // info 获取操作方法
  const { collapseGroups } = useResourceListActions();

  // info 查找当前 section 下的所有分组 id
  const targetGroupIds = useMemo<string[]>(() => {
    // info 查找 section 元信息
    const section = sections.find((item) => item.id === sectionId);

    // info section 缺失时返回空数组
    if (section === undefined) {
      return [];
    }

    // info 简化实现：返回所有分组（实际场景需根据 section 归属过滤）
    // info 由于 ResourceListGroup 不携带 section 字段，这里返回全部分组 id
    return groups.map((group) => group.id);
  }, [sections, groups, sectionId]);

  // info 点击折叠回调
  const handleClick = useCallback(() => {
    // info 无可折叠分组时返回
    if (targetGroupIds.length === 0) {
      return;
    }

    // info 折叠目标分组
    collapseGroups(targetGroupIds);
  }, [collapseGroups, targetGroupIds]);

  return (
    <Tooltip title="折叠全部">
      <SectionCollapseActionButtonElement
        type="button"
        onClick={handleClick}
        aria-label="折叠全部"
      >
        <DownOutlined />
      </SectionCollapseActionButtonElement>
    </Tooltip>
  );
}

// ============================================================
// info 22. GroupHeaderActionButton - 分组头部专用图标按钮
// ============================================================

// info GroupHeaderActionButton Props
interface ResourceListGroupHeaderActionButtonProps {
  // info 按钮图标节点
  icon: ReactNode;
  // info 点击回调
  onClick?: () => void;
  // info 鼠标悬停提示文字
  title?: string;
}

/**
 * ResourceListGroupHeaderActionButton - 分组头部专用图标按钮。
 * 比 HeaderActionButton 更小（22x22），用于分组头部紧凑操作。
 */
export function ResourceListGroupHeaderActionButton({
  icon,
  onClick,
  title,
}: ResourceListGroupHeaderActionButtonProps) {
  // info 渲染图标按钮，有 title 时包裹 Tooltip
  const button = (
    <GroupHeaderActionButtonElement
      type="button"
      onClick={onClick}
      aria-label={title}
    >
      {icon}
    </GroupHeaderActionButtonElement>
  );

  // info 无提示文字直接返回按钮
  if (title === undefined) {
    return button;
  }

  // info 有提示文字时包裹 Tooltip
  return <Tooltip title={title}>{button}</Tooltip>;
}

// ============================================================
// info ResourceList 命名空间 - 组合所有子组件
// ============================================================

/**
 * ResourceList - 资源列表框架复合组件命名空间。
 *
 * 用法：
 * ```tsx
 * <ResourceList.Provider {...}>
 *   <ResourceList.Frame>
 *     <ResourceList.Header>
 *       <ResourceList.HeaderActionButton icon={<PlusOutlined />} onClick={handleNew} />
 *       <ResourceList.Search placeholder="搜索..." />
 *     </ResourceList.Header>
 *     <ResourceList.FilterBar />
 *     <ResourceList.Body renderItem={renderItem} />
 *   </ResourceList.Frame>
 * </ResourceList.Provider>
 * ```
 */
export const ResourceList = {
  Frame: ResourceListFrame,
  Header: ResourceListHeader,
  HeaderActionButton: ResourceListHeaderActionButton,
  GroupHeaderActionButton: ResourceListGroupHeaderActionButton,
  SectionCollapseActionButton: ResourceListSectionCollapseActionButton,
  HeaderItem: ResourceListHeaderItem,
  Search: ResourceListSearch,
  FilterBar: ResourceListFilterBar,
  GroupHeader: ResourceListGroupHeader,
  GroupShowMore: ResourceListGroupShowMore,
  Body: ResourceListBody,
  VirtualItems: ResourceListVirtualItems,
  VirtualDraggableItems: ResourceListVirtualDraggableItems,
  Item: ResourceListItem,
  ItemAction: ResourceListItemAction,
  ItemActions: ResourceListItemActions,
  ItemLeadingSlot: ResourceListItemLeadingSlot,
  ItemTitle: ResourceListItemTitle,
  RenameField: ResourceListRenameField,
  EmptyState: ResourceListEmptyState,
  LoadingState: ResourceListLoadingState,
  ErrorState: ResourceListErrorState,
};
