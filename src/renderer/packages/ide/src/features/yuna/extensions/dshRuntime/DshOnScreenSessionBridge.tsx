/**
 * DshOnScreenSessionBridge — 把主工作区当前显示的会话同步到 DSH 的"在屏会话"快照。
 *
 * 官方 app-cast 客户端按 sidebarRight.mounted（即 sessions.onScreen）决定订阅哪个
 * 会话的窗口预览；缺省 undefined 时不订阅任何会话，预览不会出现。
 */
import { useEffect } from 'react';
import { setDshOnScreenSession } from './dshContextShim';

/** 在屏会话桥属性 */
export interface DshOnScreenSessionBridgeProps {
  /** 主工作区当前选中的会话线程 id；无会话时为 null */
  sessionId: string | null;
}

/**
 * 无渲染输出：把当前会话写入在屏会话快照，切换时更新、卸载时清空。
 *
 * @param props 当前会话线程 id
 * @returns null
 */
export function DshOnScreenSessionBridge({ sessionId }: DshOnScreenSessionBridgeProps): null {
  useEffect(() => {
    setDshOnScreenSession(sessionId ?? undefined);
  }, [sessionId]);
  useEffect(
    () => () => {
      setDshOnScreenSession(undefined);
    },
    [],
  );
  return null;
}
