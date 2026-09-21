// info VirtualList - 资源列表框架的虚拟化渲染基础设施
// info 提供：动态高度虚拟列表、分组虚拟列表、可拖拽分组虚拟列表
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
} from 'react';
import type { ReactNode, ForwardedRef, ReactElement } from 'react';
import styled from 'styled-components';
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  closestCenter,
} from '@dnd-kit/core';
import type { DragStartEvent, DragOverEvent, DragEndEvent } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// info 虚拟列表对外暴露的命令式句柄
export interface DynamicVirtualListRef {
  // info 滚动到指定全局 item 序号，可指定停靠位置（start/center/end）
  scrollToIndex: (index: number, align?: 'start' | 'center' | 'end') => void;
}

// info 滚动容器 - 提供纵向滚动与自定义滚动条
const ScrollContainer = styled.div`
  overflow-y: auto;
  position: relative;
  flex: 1;
  min-height: 0;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background-color: var(--scrollbar-thumb);
    border-radius: 9999px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background-color: var(--scrollbar-thumb-hover);
  }
`;

// info 虚拟项容器 - 绝对定位，top 由累计高度驱动
const VirtualItemWrapper = styled.div`
  position: absolute;
  left: 0;
  right: 0;
`;

// info 分组头部容器 - 固定高度，内容居中
const GroupHeaderWrapper = styled.div`
  height: 38px;
  display: flex;
  align-items: center;
  padding: 0 8px;
  font-size: 12px;
  color: var(--text-secondary);
`;

// info 分组底部容器 - 固定高度，内容居中
const GroupFooterWrapper = styled.div`
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
`;

// info 拖拽预览容器 - 半透明、带阴影、圆角
const DragOverlayWrapper = styled.div`
  opacity: 0.8;
  box-shadow: 0 4px 12px var(--shadow-color);
  border-radius: 6px;
`;

// info 不可放置时的高亮态容器
const UndroppableWrapper = styled.div`
  opacity: 0.5;
  filter: grayscale(1);
`;

// info 动态高度虚拟列表 Props
interface DynamicVirtualListProps<T> {
  // info 全部条目列表
  items: T[];
  // info 估算指定全局序号条目的高度（首次渲染前使用）
  estimateSize: (index: number) => number;
  // info 视口外预渲染的条目数
  overscan?: number;
  // info 单条目渲染函数
  renderItem: (item: T, index: number) => ReactNode;
  // info 透传给滚动容器的自定义类名
  className?: string;
}

/**
 * 动态高度虚拟列表。
 * 维护每个 item 的实测高度缓存，按 scrollTop 计算可见区间并以 absolute 定位渲染。
 */
const DynamicVirtualListInner = forwardRef(
  <T,>(
    props: DynamicVirtualListProps<T>,
    ref: ForwardedRef<DynamicVirtualListRef>,
  ) => {
    // info 解构 Props
    const { items, estimateSize, overscan = 4, renderItem, className } = props;

    // info 滚动容器引用
    const scrollRef = useRef<HTMLDivElement | null>(null);
    // info 当前 scrollTop，驱动可见区间重算
    const [scrollTop, setScrollTop] = useState(0);
    // info 视口可见高度
    const [viewportHeight, setViewportHeight] = useState(0);

    // info 每个全局序号对应的实测高度缓存，初始用 estimateSize
    const measuredCache = useRef<Map<number, number>>(new Map());

    // info 计算累计高度前缀数组与总高度，缓存避免重复计算
    const layout = useMemo(() => {
      // info 前缀累计高度
      const prefix: number[] = new Array(items.length + 1);
      prefix[0] = 0;

      // info 逐项累加高度
      for (let i = 0; i < items.length; i += 1) {
        // info 优先取实测值，缺失时回退到估算值
        const cached = measuredCache.current.get(i);
        const size = cached ?? estimateSize(i);
        prefix[i + 1] = prefix[i] + size;
      }

      // info 总高度
      const total = prefix[items.length];

      return { prefix, total };
    }, [items, estimateSize]);

    // info 监听容器尺寸变化更新视口高度
    useLayoutEffect(() => {
      // info 容器缺失时跳过
      const node = scrollRef.current;
      if (node === null) {
        return;
      }

      // info 初始化视口高度
      setViewportHeight(node.clientHeight);

      // info 通过 ResizeObserver 持续跟踪视口高度
      const observer = new ResizeObserver((entries) => {
        // info 取第一个条目的内容高度
        const entry = entries[0];
        if (entry !== undefined) {
          setViewportHeight(entry.contentRect.height);
        }
      });

      // info 开始观察容器
      observer.observe(node);

      // info 卸载时断开观察
      return () => {
        observer.disconnect();
      };
    }, []);

    // info 计算可见区间 [startIndex, endIndex]，含 overscan
    const visibleRange = useMemo(() => {
      // info 无数据或无视口时返回空区间
      if (items.length === 0 || viewportHeight === 0) {
        return { startIndex: 0, endIndex: -1 };
      }

      // info 二分查找第一个底部超过 scrollTop 的条目作为起始
      let startIndex = 0;
      let lo = 0;
      let hi = items.length - 1;
      while (lo <= hi) {
        // info 取中点避免溢出
        const mid = (lo + hi) >> 1;
        // info 中点条目底部
        const midBottom = layout.prefix[mid + 1];

        // info 底部小于等于当前 scrollTop 继续向右
        if (midBottom <= scrollTop) {
          startIndex = mid + 1;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      // info 二分查找第一个底部超过 scrollTop + viewportHeight 的条目作为结束
      let endIndex = startIndex;
      let loEnd = startIndex;
      let hiEnd = items.length - 1;
      const viewBottom = scrollTop + viewportHeight;
      while (loEnd <= hiEnd) {
        // info 取中点避免溢出
        const mid = (loEnd + hiEnd) >> 1;
        // info 中点条目底部
        const midBottom = layout.prefix[mid + 1];

        // info 底部小于等于视口底部继续向右
        if (midBottom <= viewBottom) {
          endIndex = mid;
          loEnd = mid + 1;
        } else {
          // info 命中可视范围，向左收紧直到第一个可见
          if (layout.prefix[mid] < viewBottom) {
            endIndex = mid;
          }
          hiEnd = mid - 1;
        }
      }

      // info 确保 endIndex 不越界且至少包含 startIndex
      if (endIndex < startIndex) {
        endIndex = startIndex;
      }
      if (endIndex > items.length - 1) {
        endIndex = items.length - 1;
      }

      // info 扩展 overscan 范围
      const overscanStart = Math.max(0, startIndex - overscan);
      const overscanEnd = Math.min(items.length - 1, endIndex + overscan);

      return { startIndex: overscanStart, endIndex: overscanEnd };
    }, [items.length, viewportHeight, scrollTop, overscan, layout]);

    // info 滚动事件处理 - 同步 scrollTop
    const handleScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
      // info 更新当前滚动位置
      setScrollTop(event.currentTarget.scrollTop);
    }, []);

    // info 测量并缓存节点高度，纠正估算偏差
    const measureNode = useCallback(
      (index: number, node: HTMLDivElement | null) => {
        // info 节点缺失时跳过
        if (node === null) {
          return;
        }

        // info 读取实际渲染高度
        const measured = node.getBoundingClientRect().height;

        // info 与缓存不一致时更新
        const prev = measuredCache.current.get(index);
        if (prev !== measured) {
          measuredCache.current.set(index, measured);
        }
      },
      [],
    );

    // info 命令式句柄 - 滚动到指定序号并按指定位置停靠
    useImperativeHandle(
      ref,
      (): DynamicVirtualListRef => ({
        scrollToIndex: (index: number, align: 'start' | 'center' | 'end' = 'start') => {
          // info 容器缺失或序号越界时跳过
          const node = scrollRef.current;
          if (node === null || index < 0 || index >= items.length) {
            return;
          }

          // info 目标条目顶部偏移
          const itemTop = layout.prefix[index];
          // info 目标条目高度
          const itemSize = layout.prefix[index + 1] - itemTop;
          // info 视口可见高度
          const viewport = node.clientHeight;

          // info 按停靠位置计算目标 scrollTop
          let targetScrollTop = itemTop;
          if (align === 'center') {
            targetScrollTop = itemTop - (viewport - itemSize) / 2;
          } else if (align === 'end') {
            targetScrollTop = itemTop - (viewport - itemSize);
          }

          // info 钳制到合法范围
          const maxScrollTop = Math.max(0, layout.total - viewport);
          const clamped = Math.max(0, Math.min(targetScrollTop, maxScrollTop));

          // info 设内容器滚动位置
          node.scrollTop = clamped;
          setScrollTop(clamped);
        },
      }),
      [items.length, layout],
    );

    // info 渲染可见区间内的条目
    const renderedItems = useMemo(() => {
      // info 空区间直接返回空数组
      if (visibleRange.endIndex < visibleRange.startIndex) {
        return [];
      }

      // info 构造可见条目元素列表
      const result: ReactNode[] = [];
      for (let i = visibleRange.startIndex; i <= visibleRange.endIndex; i += 1) {
        // info 该条目顶部偏移
        const top = layout.prefix[i];
        // info 缓存高度，缺失则取估算
        const cached = measuredCache.current.get(i);
        const height = cached ?? estimateSize(i);

        // info 推入绝对定位的条目节点
        result.push(
          <VirtualItemWrapper
            key={i}
            style={{ top, height }}
            ref={node => {
              measureNode(i, node);
            }}
          >
            {renderItem(items[i], i)}
          </VirtualItemWrapper>,
        );
      }

      return result;
    }, [visibleRange, layout, estimateSize, renderItem, items, measureNode]);

    return (
      <ScrollContainer
        ref={scrollRef}
        className={className}
        onScroll={handleScroll}
      >
        {/* info 占位撑开总高度，触发滚动条 */}
        <div style={{ height: layout.total, width: '100%' }} />
        {/* info 可见条目层 */}
        {renderedItems}
      </ScrollContainer>
    );
  },
);
DynamicVirtualListInner.displayName = 'DynamicVirtualList';

// info 泛型 forwardRef 导出 - 允许调用方显式指定条目类型并透传 ref
export const DynamicVirtualList = DynamicVirtualListInner as <T>(
  props: DynamicVirtualListProps<T> & { ref?: ForwardedRef<DynamicVirtualListRef> },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
) => ReactElement<any> | null;

// info 分组虚拟列表分组数据结构
export interface GroupedVirtualListGroup<T> {
  // info 分组元信息
  group: { id: string; label: string };
  // info 自定义分组头部节点，缺省使用默认样式
  header?: ReactNode;
  // info 分组内的条目
  items: T[];
  // info 自定义分组底部节点，缺省使用默认样式
  footer?: ReactNode;
}

// info 分组虚拟列表 Props
interface GroupedVirtualListProps<T> {
  // info 分组列表
  groups: GroupedVirtualListGroup<T>[];
  // info 估算指定全局 item 序号条目的高度
  estimateItemSize: (index: number) => number;
  // info 视口外预渲染的条目数
  overscan?: number;
  // info 单条目渲染函数，index 为跨分组累计的 item 序号
  renderItem: (item: T, index: number) => ReactNode;
  // info 透传给滚动容器的自定义类名
  className?: string;
}

// info 分组头部固定高度
const GROUP_HEADER_HEIGHT = 38;
// info 分组底部固定高度
const GROUP_FOOTER_HEIGHT = 28;

// info 扁平化后的行类型
type FlattenedRow<T> =
  | { type: 'header'; node: ReactNode }
  | { type: 'item'; item: T; globalIndex: number }
  | { type: 'footer'; node: ReactNode };

// info 分组头部缺省渲染
function renderDefaultGroupHeader(label: string): ReactNode {
  // info 返回默认分组头部
  return <GroupHeaderWrapper>{label}</GroupHeaderWrapper>;
}

// info 分组底部缺省渲染
function renderDefaultGroupFooter(): ReactNode {
  // info 返回默认分组底部
  return <GroupFooterWrapper />;
}

// info 分组虚拟列表（自管理虚拟化，不依赖 ref）
export function GroupedVirtualList<T>(props: GroupedVirtualListProps<T>) {
  // info 解构 Props
  const { groups, estimateItemSize, overscan = 4, renderItem, className } = props;

  // info 扁平化分组为行序列
  const rows = useMemo<FlattenedRow<T>[]>(() => {
    // info 累计输出
    const result: FlattenedRow<T>[] = [];
    // info 跨分组的 item 累计序号
    let globalIndex = 0;

    // info 逐个分组展平
    for (const entry of groups) {
      // info 推入分组头部（自定义或缺省）
      result.push({
        type: 'header',
        node: entry.header ?? renderDefaultGroupHeader(entry.group.label),
      });

      // info 推入分组内条目
      for (const item of entry.items) {
        result.push({ type: 'item', item, globalIndex });
        globalIndex += 1;
      }

      // info 推入分组底部（自定义或缺省）
      result.push({
        type: 'footer',
        node: entry.footer ?? renderDefaultGroupFooter(),
      });
    }

    return result;
  }, [groups]);

  // info 行高估算函数 - header/footer 固定，item 走 estimateItemSize
  const estimateRowSize = useCallback(
    (rowIndex: number) => {
      // info 取当前行
      const row = rows[rowIndex];

      // info 分组头部固定高度
      if (row.type === 'header') {
        return GROUP_HEADER_HEIGHT;
      }

      // info 分组底部固定高度
      if (row.type === 'footer') {
        return GROUP_FOOTER_HEIGHT;
      }

      // info item 行高度走估算函数
      return estimateItemSize(row.globalIndex);
    },
    [rows, estimateItemSize],
  );

  // info 行渲染函数 - 区分 header/item/footer
  const renderRow = useCallback(
    (row: FlattenedRow<T>) => {
      // info 分组头部直接返回节点
      if (row.type === 'header') {
        return row.node;
      }

      // info 分组底部直接返回节点
      if (row.type === 'footer') {
        return row.node;
      }

      // info item 走调用方渲染函数，传入全局序号
      return renderItem(row.item, row.globalIndex);
    },
    [renderItem],
  );

  // info 复用 DynamicVirtualList 的行渲染（rows 即虚拟化数据）
  return (
    <DynamicVirtualList<FlattenedRow<T>>
      items={rows}
      estimateSize={estimateRowSize}
      overscan={overscan}
      renderItem={renderRow}
      className={className}
    />
  );
}

// info 可拖拽分组虚拟列表 Props
interface GroupedSortableVirtualListProps<T> {
  // info 分组列表
  groups: GroupedVirtualListGroup<T>[];
  // info 估算指定全局 item 序号条目的高度
  estimateItemSize: (index: number) => number;
  // info 视口外预渲染的条目数
  overscan?: number;
  // info 单条目渲染函数
  renderItem: (item: T, index: number) => ReactNode;
  // info 获取条目唯一 id（作为 dnd-kit sortable id）
  getItemId: (item: T) => string;
  // info 拖拽结束时回调，传入 active 与 over 的 id
  onReorder?: (activeId: string, overId: string) => void;
  // info 判断条目是否可拖拽，缺省全部可拖
  canDragItem?: (item: T) => boolean;
  // info 判断条目是否可被放置，缺省全部可放
  canDropItem?: (activeItem: T, overItem: T) => boolean;
  // info 透传给滚动容器的自定义类名
  className?: string;
}

// info 可拖拽分组虚拟列表内部的排序包装条目（联合类型，item 分支强制带 itemId）
type SortableRow<T> =
  | { type: 'header'; node: ReactNode }
  | { type: 'item'; item: T; itemId: string; globalIndex: number }
  | { type: 'footer'; node: ReactNode };

// info 从联合中提取 item 分支类型，供 SortableItem 专用
type SortableItemRow<T> = Extract<SortableRow<T>, { type: 'item' }>;

/**
 * 可拖拽分组虚拟列表。
 * 在 GroupedVirtualList 基础上叠加 @dnd-kit/sortable，仅对 item 行启用拖拽。
 */
export function GroupedSortableVirtualList<T>(
  props: GroupedSortableVirtualListProps<T>,
) {
  // info 解构 Props
  const {
    groups,
    estimateItemSize,
    overscan,
    renderItem,
    getItemId,
    onReorder,
    canDragItem,
    canDropItem,
    className,
  } = props;

  // info 当前正在拖拽的条目 id
  const [activeId, setActiveId] = useState<string | null>(null);
  // info 当前拖拽悬停目标 id（用于不可放置高亮）
  const [overId, setOverId] = useState<string | null>(null);

  // info 指针传感器，距离阈值避免误触
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  // info 展平分组并附带 item id
  const rows = useMemo<SortableRow<T>[]>(() => {
    // info 累计输出
    const result: SortableRow<T>[] = [];
    // info 跨分组的 item 累计序号
    let globalIndex = 0;

    // info 逐个分组展平
    for (const entry of groups) {
      // info 推入分组头部
      result.push({
        type: 'header',
        node: entry.header ?? renderDefaultGroupHeader(entry.group.label),
      });

      // info 推入带 id 的条目
      for (const item of entry.items) {
        result.push({
          type: 'item',
          item,
          itemId: getItemId(item),
          globalIndex,
        });
        globalIndex += 1;
      }

      // info 推入分组底部
      result.push({
        type: 'footer',
        node: entry.footer ?? renderDefaultGroupFooter(),
      });
    }

    return result;
  }, [groups, getItemId]);

  // info id -> item 的快速映射，供拖拽预览与放置判断使用
  const itemMap = useMemo(() => {
    // info 构造映射
    const map = new Map<string, T>();
    for (const row of rows) {
      // info 仅收录 item 行
      if (row.type === 'item' && row.itemId !== undefined && row.item !== undefined) {
        map.set(row.itemId, row.item);
      }
    }
    return map;
  }, [rows]);

  // info 拖拽开始 - 记录 active id
  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      // info 取被拖拽条目 id
      setActiveId(String(event.active.id));
    },
    [],
  );

  // info 拖拽移动 - 更新 over id
  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      // info 取悬停目标 id
      const nextOver = event.over?.id;
      setOverId(nextOver === undefined ? null : String(nextOver));
    },
    [],
  );

  // info 拖拽结束 - 校验可放置性并回调调用方
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      // info 取源 id 与目标 id
      const sourceId = event.active.id;
      const targetId = event.over?.id;

      // info 重置拖拽态
      setActiveId(null);
      setOverId(null);

      // info 目标缺失时终止
      if (targetId === undefined) {
        return;
      }

      // info 转为字符串
      const activeItemId = String(sourceId);
      const overItemId = String(targetId);

      // info 同一目标无操作
      if (activeItemId === overItemId) {
        return;
      }

      // info 解析两侧条目
      const activeItem = itemMap.get(activeItemId);
      const overItem = itemMap.get(overItemId);

      // info 目标非 item 行时忽略
      if (activeItem === undefined || overItem === undefined) {
        return;
      }

      // info 调用方可放置校验，拒绝则终止
      if (canDropItem !== undefined && !canDropItem(activeItem, overItem)) {
        return;
      }

      // info 触发调用方排序回调
      onReorder?.(activeItemId, overItemId);
    },
    [itemMap, canDropItem, onReorder],
  );

  // info 行渲染函数 - item 行用 useSortable 包装
  const renderRow = useCallback(
    (row: SortableRow<T>) => {
      // info 分组头部直接返回节点
      if (row.type === 'header') {
        return row.node;
      }

      // info 分组底部直接返回节点
      if (row.type === 'footer') {
        return row.node;
      }

      // info item 行通过 sortable 包装组件渲染
      return (
        <SortableItem<T>
          row={row}
          renderItem={renderItem}
          canDragItem={canDragItem}
          canDropItem={canDropItem}
          activeId={activeId}
          overId={overId}
          itemMap={itemMap}
        />
      );
    },
    [renderItem, canDragItem, canDropItem, activeId, overId, itemMap],
  );

  // info 行高估算函数
  const estimateRowSize = useCallback(
    (rowIndex: number) => {
      // info 取当前行
      const row = rows[rowIndex];

      // info 分组头部固定高度
      if (row.type === 'header') {
        return GROUP_HEADER_HEIGHT;
      }

      // info 分组底部固定高度
      if (row.type === 'footer') {
        return GROUP_FOOTER_HEIGHT;
      }

      // info item 行高度走估算函数
      return estimateItemSize(row.globalIndex);
    },
    [rows, estimateItemSize],
  );

  // info 当前拖拽中的条目节点，用于 DragOverlay
  const overlayNode = useMemo(() => {
    // info 无激活条目时不渲染
    if (activeId === null) {
      return null;
    }

    // info 取激活条目
    const item = itemMap.get(activeId);
    if (item === undefined) {
      return null;
    }

    // info 在展平行中查找被拖拽条目的全局序号
    const activeRow = rows.find(
      (row) => row.type === 'item' && row.itemId === activeId,
    );
    const globalIndex = activeRow?.type === 'item' ? activeRow.globalIndex : 0;

    // info 在预览容器中渲染条目
    return (
      <DragOverlayWrapper>
        {renderItem(item, globalIndex)}
      </DragOverlayWrapper>
    );
  }, [activeId, itemMap, renderItem, rows]);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
    >
      {/* info 直接复用动态虚拟列表，items 为已展平的排序行 */}
      <DynamicVirtualList<SortableRow<T>>
        items={rows}
        estimateSize={estimateRowSize}
        overscan={overscan}
        renderItem={renderRow}
        className={className}
      />
      {/* info 拖拽预览层，跟随光标 */}
      <DragOverlay>{overlayNode}</DragOverlay>
    </DndContext>
  );
}

// info 可排序条目 Props
interface SortableItemProps<T> {
  // info 当前行（已收窄为 item 分支，保证 Hooks 无条件调用）
  row: SortableItemRow<T>;
  // info 调用方渲染函数
  renderItem: (item: T, index: number) => ReactNode;
  // info 可拖拽判断
  canDragItem?: (item: T) => boolean;
  // info 可放置判断
  canDropItem?: (activeItem: T, overItem: T) => boolean;
  // info 当前拖拽源 id
  activeId: string | null;
  // info 当前悬停目标 id
  overId: string | null;
  // info id -> item 映射
  itemMap: Map<string, T>;
}

// info 可排序条目 - 内部包装组件，使用 useSortable
function SortableItem<T>(props: SortableItemProps<T>) {
  // info 解构 Props
  const { row, renderItem, canDragItem, canDropItem, activeId, overId, itemMap } = props;

  // info 当前 item id
  const id = row.itemId;
  // info 当前 item
  const item = row.item;

  // info 是否允许拖拽当前条目
  const draggable = canDragItem === undefined ? true : canDragItem(item);

  // info 绑定 sortable
  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !draggable });

  // info 计算位移样式
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  // info 取拖拽源条目，缺失时视为不可放置不成立
  const activeItem = activeId !== null ? itemMap.get(activeId) : undefined;

  // info 判断当前条目是否为不可放置目标
  const isUndroppable =
    activeItem !== undefined &&
    overId !== null &&
    overId === id &&
    activeId !== id &&
    canDropItem !== undefined &&
    !canDropItem(activeItem, item);

  // info 拖拽中自身隐藏（由 DragOverlay 承担视觉）
  if (isDragging) {
    return (
      <div ref={setNodeRef} style={{ ...style, opacity: 0 }} />
    );
  }

  // info 不可放置时套用灰态容器
  if (isUndroppable) {
    return (
      <UndroppableWrapper
        ref={setNodeRef}
        style={style}
        {...attributes}
        {...listeners}
      >
        {renderItem(item, row.globalIndex)}
      </UndroppableWrapper>
    );
  }

  // info 正常态渲染
  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      {renderItem(item, row.globalIndex)}
    </div>
  );
}
