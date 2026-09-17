// info 可拖拽排序列表（@dnd-kit/sortable 实现，非虚拟化轻量版）
// info 拖拽排序列表（全量 items + 可见子集 + 渲染回调）
import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import styled from 'styled-components';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

// info 拖拽把手透传属性（attributes/listeners 仅绑定把手，避免整卡误触）
export interface DragHandleProps {
  // info dnd-kit 无障碍属性
  attributes: DraggableAttributes;
  // info 拖拽事件监听
  listeners: DraggableSyntheticListeners;
  // info 激活节点 ref（把手元素）
  setActivatorNodeRef: (node: HTMLElement | null) => void;
}

// info 单条目渲染上下文
export interface ReorderableItemRenderContext {
  // info 是否处于拖拽中（用于半透明反馈）
  dragging: boolean;
  // info 拖拽把手属性（绑定到把手元素，缺省则整卡可拖）
  dragHandleProps?: DragHandleProps;
}

// info 可拖拽排序列表接口
export interface ReorderableListProps<T> {
  // info 全量条目（拖拽重排基于此数组）
  items: T[];
  // info 可见条目子集（搜索过滤后）
  visibleItems: T[];
  // info 条目唯一 id
  getId: (item: T) => string;
  // info 排序回调（传入重排后的全量数组，持久化失败由调用方兜底）
  onReorder: (nextItems: T[]) => void | Promise<void>;
  // info 单条目渲染函数
  renderItem: (item: T, index: number, context: ReorderableItemRenderContext) => ReactNode;
  // info 条目间距
  gap?: string;
}

/**
 * 可拖拽排序列表。
 * 基于 @dnd-kit/sortable，拖拽把手由 renderItem 通过 dragHandleProps 自行绑定。
 */
export function ReorderableList<T>({
  items,
  visibleItems,
  getId,
  onReorder,
  renderItem,
  gap = '8px',
}: ReorderableListProps<T>) {
  // info 当前拖拽中的条目 id（驱动半透明反馈）
  const [activeId, setActiveId] = useState<string | null>(null);

  // info 指针传感器，距离阈值避免点击按钮时误触拖拽
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // info sortable 上下文条目 id 列表（全量，保持与 items 顺序一致）
  const sortableIds = useMemo(() => items.map(getId), [items, getId]);

  // info 拖拽开始：记录 active id
  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  }, []);

  // info 拖拽结束：按 active/over 下标重排全量数组并回调
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveId(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const activeIndex = items.findIndex((item) => getId(item) === String(active.id));
      const overIndex = items.findIndex((item) => getId(item) === String(over.id));
      if (activeIndex < 0 || overIndex < 0) return;
      const nextItems = arrayMove(items, activeIndex, overIndex);
      void Promise.resolve(onReorder(nextItems)).catch(() => undefined);
    },
    [items, getId, onReorder],
  );

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
        <ListWrapper gap={gap}>
          {visibleItems.map((item, index) => {
            const id = getId(item);
            return (
              <SortableRow
                key={id}
                id={id}
                item={item}
                index={index}
                isActive={activeId === id}
                renderItem={renderItem}
              />
            );
          })}
        </ListWrapper>
      </SortableContext>
    </DndContext>
  );
}

// info 条目容器（纵向排列，间距由 gap 控制）
const ListWrapper = styled.div<{ gap: string }>`
  display: flex;
  flex-direction: column;
  gap: ${(props) => props.gap};
`;

// info 可排序条目包装（仅提供位移样式与节点 ref，事件监听交由把手绑定）
function SortableRow<T>({
  id,
  item,
  index,
  isActive,
  renderItem,
}: {
  id: string;
  item: T;
  index: number;
  isActive: boolean;
  renderItem: ReorderableListProps<T>['renderItem'];
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  // info 拖拽位移样式（translate + transition）
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style}>
      {renderItem(item, index, {
        dragging: isDragging || isActive,
        dragHandleProps: {
          attributes,
          listeners,
          setActivatorNodeRef,
        },
      })}
    </div>
  );
}
