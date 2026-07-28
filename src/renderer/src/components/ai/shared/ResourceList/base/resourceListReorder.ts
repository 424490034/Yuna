// info ResourceList 拖拽排序工具 - 提供锚点计算、本地重排与分组 id 命名空间隔离
import type {
  ResourceListGroup,
  ResourceListItemReorderPayload,
  ResourceListGroupReorderPayload,
  ResourceListReorderPayload,
} from './types';

// info 排序锚点 - 描述拖拽落点的相对位置
export type ResourceListOrderAnchor =
  | { before: string }
  | { after: string }
  | { position: 'last' };

/**
 * 比较 orderKey 字符串。
 * 使用 localeCompare 保证字典序一致。
 */
export function compareResourceOrderKey(
  // info 左侧 orderKey
  a: string,
  // info 右侧 orderKey
  b: string,
): number {
  // info 字典序比较
  return a.localeCompare(b);
}

/**
 * 根据条目拖拽载荷计算落点锚点。
 * 落在条目上时按 position 决定前/后；落在分组上时归入末尾。
 */
export function buildResourceListItemDropAnchor(
  // info 条目拖拽载荷
  payload: ResourceListItemReorderPayload,
): ResourceListOrderAnchor {
  // info 落在分组容器上，归入末尾
  if (payload.overType === 'group') {
    return { position: 'last' };
  }

  // info 落在条目前方
  if (payload.position === 'before') {
    return { before: payload.overId };
  }

  // info 落在条目后方
  return { after: payload.overId };
}

/**
 * 根据分组拖拽载荷计算落点锚点。
 * 源分组在目标之前时插入到目标后方，否则插入到目标前方。
 */
export function buildResourceListGroupDropAnchor(
  // info 分组拖拽载荷
  payload: ResourceListGroupReorderPayload,
  // info 目标分组 id（载荷中的 overGroupId）
  overId: string,
): ResourceListOrderAnchor {
  // info 源在前、目标在后，插入到目标后方以保持视觉一致
  if (payload.sourceIndex < payload.targetIndex) {
    return { after: overId };
  }

  // info 源在后、目标在前，插入到目标前方
  return { before: overId };
}

/**
 * 纯字符串 id 数组的本地重排（乐观更新）。
 * 先移除被拖拽 id，再依据载荷将锚点换算为插入下标。
 */
export function moveResourceListStringGroupAfterDrop(
  // info 当前 id 序列
  ids: string[],
  // info 被拖拽的 id
  activeId: string,
  // info 目标 id
  overId: string,
  // info 拖拽载荷
  payload: ResourceListReorderPayload,
): string[] {
  // info 先剔除被拖拽元素得到剩余序列
  const remaining = ids.filter((id) => id !== activeId);

  // info 条目拖拽：按 overType 区分落点
  if (payload.type === 'item') {
    // info 落在分组容器上，追加到末尾
    if (payload.overType === 'group') {
      return [...remaining, activeId];
    }

    // info 落在条目上，定位插入下标
    const overIndex = remaining.indexOf(overId);

    // info 目标不存在时回退到末尾
    if (overIndex === -1) {
      return [...remaining, activeId];
    }

    // info 落在目标前方
    if (payload.position === 'before') {
      return [
        ...remaining.slice(0, overIndex),
        activeId,
        ...remaining.slice(overIndex),
      ];
    }

    // info 落在目标后方
    return [
      ...remaining.slice(0, overIndex + 1),
      activeId,
      ...remaining.slice(overIndex + 1),
    ];
  }

  // info 分组拖拽：按 sourceIndex 与 targetIndex 的相对关系决定前/后
  const overIndex = remaining.indexOf(overId);

  // info 目标不存在时回退到末尾
  if (overIndex === -1) {
    return [...remaining, activeId];
  }

  // info 源在前、目标在后，插入到目标后方
  if (payload.sourceIndex < payload.targetIndex) {
    return [
      ...remaining.slice(0, overIndex + 1),
      activeId,
      ...remaining.slice(overIndex + 1),
    ];
  }

  // info 源在后、目标在前，插入到目标前方
  return [
    ...remaining.slice(0, overIndex),
    activeId,
    ...remaining.slice(overIndex),
  ];
}

/**
 * 为分组 id 添加命名空间前缀。
 * 避免不同 section 内同 id 分组冲突，包装既有 resolver 透明生效。
 */
export function withResourceListGroupIdPrefix<T>(
  // info 命名空间前缀
  prefix: string,
  // info 原始分组解析器
  resolver: (item: T) => ResourceListGroup | null,
): (item: T) => ResourceListGroup | null {
  // info 返回带前缀的包装解析器
  return (item: T): ResourceListGroup | null => {
    // info 调用原始解析器
    const group = resolver(item);

    // info 原始解析器未命中，透传 null
    if (group === null) {
      return null;
    }

    // info 为分组 id 添加前缀
    return {
      ...group,
      id: `${prefix}:${group.id}`,
    };
  };
}
