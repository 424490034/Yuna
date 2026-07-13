/**
 * "是否在底部"状态追踪器
 *
 * 将 atBottomStateMachine 纯函数封装为命令式 API,
 * 供编排器在各事件回调中调用
 */

import { useCallback, useMemo, useRef } from 'react';

import { type AtBottomState, INITIAL_AT_BOTTOM_STATE, reduceAtBottom } from './atBottomStateMachine';

/** 通知滚动事件的输入形状 */
interface NotifyScrollInput {
  offset: number;
  scrollSize: number;
  viewportSize: number;
  direction: 'up' | 'down' | 'none';
  /** 真实用户输入(滚轮/触摸/指针)是否直接先于本次滚动事件 */
  userInitiated: boolean;
}

/** 通知尺寸变化的输入形状 */
interface NotifySizeChangeInput {
  offset: number;
  scrollSize: number;
  viewportSize: number;
}

/** 底部追踪器的对外 API */
export interface AtBottomTracker {
  /** 查询当前是否在底部 */
  isAtBottom(): boolean;
  /** 获取当前完整状态 */
  getState(): AtBottomState;
  /** 通知一次用户/程序化滚动事件 */
  notifyScroll(input: NotifyScrollInput): void;
  /** 通知一次内容尺寸变化 */
  notifySizeChange(input: NotifySizeChangeInput): void;
  /** 通知一次程序化贴底 */
  notifyProgrammaticStick(): void;
  /**
   * 通知用户未通过滚动而取得阅读控制权(例如展开折叠块)
   * 锁存 user-scrolled-up,使容差内的尺寸变化不重新启用自动跟随
   */
  notifyUserTookControl(): void;
  /** 重置为初始状态 */
  reset(): void;
}

/**
 * 创建一个底部状态追踪器实例
 * 内部用 ref 保存状态,所有回调保持稳定引用
 */
export function useAtBottomTracker(): AtBottomTracker {
  /** 当前底部状态 */
  const stateRef = useRef<AtBottomState>(INITIAL_AT_BOTTOM_STATE);

  /** 查询当前是否在底部 */
  const isAtBottom = useCallback(() => stateRef.current.atBottom, []);
  /** 获取当前完整状态 */
  const getState = useCallback(() => stateRef.current, []);

  /** 通知一次滚动事件 */
  const notifyScroll = useCallback<AtBottomTracker['notifyScroll']>((input) => {
    stateRef.current = reduceAtBottom(stateRef.current, { type: 'user-scroll', ...input });
  }, []);

  /** 通知一次尺寸变化 */
  const notifySizeChange = useCallback<AtBottomTracker['notifySizeChange']>((input) => {
    stateRef.current = reduceAtBottom(stateRef.current, { type: 'size-change', ...input });
  }, []);

  /** 通知一次程序化贴底 */
  const notifyProgrammaticStick = useCallback(() => {
    stateRef.current = reduceAtBottom(stateRef.current, { type: 'programmatic-stick' });
  }, []);

  /** 通知用户取得阅读控制权 */
  const notifyUserTookControl = useCallback(() => {
    stateRef.current = reduceAtBottom(stateRef.current, { type: 'user-took-control' });
  }, []);

  /** 重置为初始状态 */
  const reset = useCallback(() => {
    stateRef.current = reduceAtBottom(stateRef.current, { type: 'reset' });
  }, []);

  return useMemo(
    () => ({
      isAtBottom,
      getState,
      notifyScroll,
      notifySizeChange,
      notifyProgrammaticStick,
      notifyUserTookControl,
      reset
    }),
    [getState, isAtBottom, notifyProgrammaticStick, notifyScroll, notifySizeChange, notifyUserTookControl, reset]
  );
}
