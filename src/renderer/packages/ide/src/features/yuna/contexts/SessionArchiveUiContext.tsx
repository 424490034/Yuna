/**
 * 会话归档 UI 上下文：把主工作区的归档动作与关注集合提供给两个会话入口。
 */

import { createContext, useContext, type ReactNode } from 'react';
import type { SessionArchiveActions } from '../hooks/useSessionArchiveActions';
import type { SessionArchiveFilter } from '../utils/sessionArchiveFilter';

/** 两个会话入口共享的归档状态与动作。 */
export interface SessionArchiveUiContextValue extends SessionArchiveActions {
  /** 当前会话 id。 */
  readonly currentId: string | null;
  /** 当前归档集合。 */
  readonly archivedIds: ReadonlySet<string>;
  /** 正在运行、未读或等待处理的会话 id。 */
  readonly attentionIds: ReadonlySet<string>;
  /** 当前三态归档筛选。 */
  readonly archiveFilter: SessionArchiveFilter;
  /** 修改归档筛选。 */
  readonly setArchiveFilter: (filter: SessionArchiveFilter) => void;
  /** 当前是否处于会话搜索态（搜索时不折叠）。 */
  readonly searchActive: boolean;
  /** 指定项目是否仍有未归档会话（决定“归档所有会话”是否可用）。 */
  readonly hasArchivableSessions: (workspacePath: string) => boolean;
}

/** 归档 UI 上下文。 */
const SessionArchiveUiContext = createContext<SessionArchiveUiContextValue | null>(null);

/** 归档 UI 上下文提供方属性。 */
interface Props {
  /** 上下文值。 */
  readonly value: SessionArchiveUiContextValue;
  /** 子树。 */
  readonly children: ReactNode;
}

/**
 * 向两个会话入口与筛选菜单提供归档 UI 上下文。
 * @param props 上下文值与子树
 * @returns 上下文提供方
 */
export function SessionArchiveUiProvider({ value, children }: Props) {
  return (
    <SessionArchiveUiContext.Provider value={value}>
      {children}
    </SessionArchiveUiContext.Provider>
  );
}

/**
 * 读取会话归档 UI 上下文；未由主工作区包裹时返回 null，供独立呈现的组件降级。
 * @returns 上下文值或 null
 */
export function useSessionArchiveUi(): SessionArchiveUiContextValue | null {
  return useContext(SessionArchiveUiContext);
}
