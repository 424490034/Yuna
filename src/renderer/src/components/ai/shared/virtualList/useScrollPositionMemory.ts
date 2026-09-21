/**
 * 按主题/会话维度的滚动位置记忆
 *
 * 切换主题(普通聊天按 topic.id 键控)和切换会话都会重新挂载虚拟列表
 * 若无记忆,每次重新挂载都会落到第一条消息
 *
 * 设计要点(声明式):核心逻辑由两个纯函数承担:
 *   - computeScrollAnchor 从滚动状态派生要持久化的内容
 *   - resolveRestoreTarget 派生恢复时的单一 scrollToIndex 目标
 * hook 仅负责在合适的生命周期时机运行它们
 *
 * 恢复始终走 scrollToIndex(绝不直接写 scrollTop),以便 virtua 的惰性测量
 * 在已保存锚点和底部都收敛
 *
 * 从挂载到初始恢复完成期间抑制保存,避免挂载/布局滚动事件覆盖即将恢复的值
 *
 * 改造说明:原实现使用专有缓存服务,此处改为 localStorage 持久化
 */

import { type RefObject, useCallback, useEffect, useRef } from 'react';
import type { VListHandle } from 'virtua';

/** 滚动锚点的持久化结构 */
export interface ChatScrollAnchor {
  /** 顶部可见项的稳定 key */
  key: string;
  /** 项内偏移量(像素) */
  offset: number;
}

/**
 * 单一 scrollToIndex 目标
 * align:'start' 恢复已保存锚点;align:'end' 跟随最新消息(底部/未保存情况)
 */
export interface RestoreTarget {
  index: number;
  align: 'start' | 'end';
  offset: number;
}

/** 计算 scrollAnchor 的参数 */
interface ComputeScrollAnchorArgs {
  /** 列表当前是否贴底 */
  atBottom: boolean;
  /** 当前 scrollTop */
  scrollOffset: number;
  /** 顶部可见项的包装索引(handle.findItemIndex) */
  topIndex: number;
  /** 数据索引对应的分组 key,间隔/越界返回 null */
  getKeyAtIndex: (index: number) => string | null;
  /** 数据索引对应的测量偏移(handle.getItemOffset) */
  getOffsetAtIndex: (index: number) => number;
}

/**
 * 从当前滚动状态派生要持久化的锚点
 * 在底部或顶部可见项非真实消息(例如锚点间隔)时返回 null(= 跟随最新消息)
 */
export function computeScrollAnchor({
  atBottom,
  scrollOffset,
  topIndex,
  getKeyAtIndex,
  getOffsetAtIndex
}: ComputeScrollAnchorArgs): ChatScrollAnchor | null {
  if (atBottom) return null;
  const key = getKeyAtIndex(topIndex);
  if (!key) return null;
  const offset = Math.max(0, scrollOffset - getOffsetAtIndex(topIndex));
  return { key, offset };
}

/**
 * 将已保存值解析为单一 scrollToIndex 目标
 * 无保存或已保存消息不存在时回退到最新消息（滚动到 end 位置）
 */
export function resolveRestoreTarget(
  saved: ChatScrollAnchor | null | undefined,
  findIndexByKey: (key: string) => number,
  lastIndex: number,
  bottomOffset: number
): RestoreTarget {
  if (saved) {
    const index = findIndexByKey(saved.key);
    if (index >= 0) return { index, align: 'start', offset: saved.offset };
  }
  return { index: lastIndex, align: 'end', offset: bottomOffset };
}

/** 滚动位置记忆 hook 的输入 */
export interface ScrollPositionMemoryInputs {
  /** 列表显示的主题 id */
  topicId: string | undefined;
  /** 当前列表中的数据项数量 */
  itemCount: number;
  /** 最后一条消息下方预留的内边距 */
  bottomPadding: number;
  /** 滚动容器 ref */
  scrollerRef: RefObject<HTMLElement | null>;
  /** virtua 的 VListHandle ref */
  vlistHandleRef: RefObject<VListHandle | null>;
  /** 数据索引对应的分组 key,间隔/越界返回 null */
  getDataKeyAtIndex: (index: number) => string | null;
  /** 分组 key 对应的数据索引,不存在返回 -1 */
  findDataIndexByKey: (key: string) => number;
  /** 查询当前是否在底部 */
  isAtBottom: () => boolean;
  /** 恢复到底部后通知底部追踪器标记贴底 */
  notifyProgrammaticStick: () => void;
  /** 返回 true 时恢复可定位列表但不得重新启用底部跟随 */
  suppressBottomFollow?: () => boolean;
  /** 恢复前释放任何活动的滚动锚点固定 */
  releaseAnchor: () => void;
  /** 查询是否有进行中的平滑滚动动画(动画中不保存) */
  isAnimating: () => boolean;
}

/** 滚动位置记忆 hook 的对外 API */
export interface ScrollPositionMemory {
  /**
   * 持久化当前主题的滚动位置
   * 缓存在下次挂载时读取,因此保持接近最新即可
   * 采用 leading-edge 节流而非防抖(防抖的挂起写入会在卸载时丢失)
   * 传 immediate(来自 onScrollEnd)绕过节流,捕获精确的静止位置
   */
  save: (immediate?: boolean) => void;
}

/** 生成主题对应的 localStorage key */
const cacheKeyFor = (topicId: string) => `scroll-position-${topicId}` as const;
/** 保存节流间隔(毫秒) */
const SAVE_THROTTLE_MS = 200;

/**
 * 创建滚动位置记忆控制器
 * 使用 localStorage 持久化,键格式为 scroll-position-${topicId}
 */
export function useScrollPositionMemory(inputs: ScrollPositionMemoryInputs): ScrollPositionMemory {
  // 用 ref 持有最新输入,供稳定回调/副作用访问
  const inputsRef = useRef(inputs);
  inputsRef.current = inputs;

  // 初始恢复完成前抑制保存
  const suppressSaveRef = useRef(true);
  // 是否已完成本次挂载的恢复
  const didRestoreRef = useRef(false);
  // 上次保存时间戳
  const lastSaveAtRef = useRef(0);

  /** 持久化当前滚动位置 */
  const save = useCallback((immediate = false) => {
    const i = inputsRef.current;
    if (suppressSaveRef.current || !i.topicId) return;
    const el = i.scrollerRef.current;
    const handle = i.vlistHandleRef.current;
    if (!el || !handle || i.isAnimating()) return;
    const now = Date.now();
    // 非即时调用时执行节流
    if (!immediate && now - lastSaveAtRef.current < SAVE_THROTTLE_MS) return;
    lastSaveAtRef.current = now;
    const anchor = computeScrollAnchor({
      atBottom: i.isAtBottom(),
      scrollOffset: el.scrollTop,
      topIndex: handle.findItemIndex(el.scrollTop),
      getKeyAtIndex: i.getDataKeyAtIndex,
      getOffsetAtIndex: (index) => handle.getItemOffset(index)
    });
    // 写入 localStorage,null 也序列化为字符串
    try {
      window.localStorage.setItem(cacheKeyFor(i.topicId), JSON.stringify(anchor));
    } catch {
      // 配额超限或被禁用时静默失败
    }
  }, []);

  // 列表有项后恢复一次
  const ready = inputs.itemCount > 0;
  useEffect(() => {
    if (didRestoreRef.current || !ready) return;
    didRestoreRef.current = true;

    const i = inputsRef.current;
    // 从 localStorage 读取已保存的锚点
    let saved: ChatScrollAnchor | null = null;
    if (i.topicId) {
      try {
        const raw = window.localStorage.getItem(cacheKeyFor(i.topicId));
        saved = raw ? (JSON.parse(raw) as ChatScrollAnchor | null) : null;
      } catch {
        saved = null;
      }
    }
    const target = resolveRestoreTarget(saved, i.findDataIndexByKey, i.itemCount - 1, i.bottomPadding);

    let settleRaf = 0;
    const raf = requestAnimationFrame(() => {
      const el = i.scrollerRef.current;
      const handle = i.vlistHandleRef.current;
      if (handle) {
        i.releaseAnchor();
        handle.scrollToIndex(target.index, { align: target.align, offset: target.offset });
        // 跟随最新消息时启用自动贴底,使流式输出持续跟随
        if (target.align === 'end' && !i.suppressBottomFollow?.()) i.notifyProgrammaticStick();
      } else if (el && target.align === 'end') {
        // 无 handle 时回退到直接设置 scrollTop
        el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight);
        if (!i.suppressBottomFollow?.()) i.notifyProgrammaticStick();
      }
      // 等程序化滚动刷新后再启用保存
      settleRaf = requestAnimationFrame(() => {
        suppressSaveRef.current = false;
      });
    });

    return () => {
      cancelAnimationFrame(raf);
      if (settleRaf) cancelAnimationFrame(settleRaf);
    };
  }, [ready]);

  return { save };
}
