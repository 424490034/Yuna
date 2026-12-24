/**
 * editor 终端工作区切换生命周期：
 * 切换到不同工作区根时终止当前窗口的 editor 终端会话并清空状态，防止旧工作区终端串入新工作区。
 */
import type { Dispatch, SetStateAction } from 'react';
import type { EditorPtySession } from '../../../../../../../agent-chat/src/hooks/useEditorTabs';
import { editorTerminalPaneTreeStorageKey } from './editorTerminalStorage';

/** 判断是否从已有工作区切换到不同工作区根（首次进入/关闭工作区不视为切换） */
export function isEditorTerminalWorkspaceSwitch(
  previous: string | null | undefined,
  next: string | null | undefined,
): boolean {
  const prevKey = editorTerminalPaneTreeStorageKey(previous);
  const nextKey = editorTerminalPaneTreeStorageKey(next);
  return prevKey !== null && prevKey !== nextKey;
}

/** 终止当前窗口全部 editor 终端会话并清空会话与活动状态 */
export function killEditorTerminalSessionsForWorkspaceSwitch(args: {
  shell: NonNullable<Window['yunaShell']> | undefined;
  sessions: readonly EditorPtySession[];
  setSessions: Dispatch<SetStateAction<EditorPtySession[]>>;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
}): void {
  const { shell, sessions, setSessions, setActiveSessionId } = args;
  if (shell) {
    for (const session of sessions) {
      void shell.invoke('term:sessionKill', session.id).catch(() => undefined);
    }
  }
  setSessions([]);
  setActiveSessionId(null);
}
