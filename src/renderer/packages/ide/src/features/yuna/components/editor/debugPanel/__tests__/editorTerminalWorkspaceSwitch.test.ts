/**
 * editor 终端工作区切换生命周期测试：根键比较与旧会话终止清理。
 */
import type { Dispatch, SetStateAction } from 'react';
import type { EditorPtySession } from '../../../../../../../../agent-chat/src/hooks/useEditorTabs';
import {
  isEditorTerminalWorkspaceSwitch,
  killEditorTerminalSessionsForWorkspaceSwitch,
} from '../editorTerminalWorkspaceSwitch';

/** 由普通函数构造 React setter 桩，便于读取写入值 */
function makeSetter<T>(set: (value: T) => void): Dispatch<SetStateAction<T>> {
  return ((value: T | ((prev: T) => T)) => {
    if (typeof value === 'function') {
      throw new Error('unexpected functional setter');
    }
    set(value);
  }) as Dispatch<SetStateAction<T>>;
}

describe('editorTerminalWorkspaceSwitch', () => {
  it('仅在已有工作区切换到不同根时判定为切换', () => {
    expect(isEditorTerminalWorkspaceSwitch('D:/proj/a', 'D:/proj/b')).toBe(true);
    expect(isEditorTerminalWorkspaceSwitch('D:/proj/a', 'D:\\proj\\b\\')).toBe(true);
    expect(isEditorTerminalWorkspaceSwitch('D:/proj/a', null)).toBe(true);
    expect(isEditorTerminalWorkspaceSwitch('D:/proj/a', 'd:/proj/a/')).toBe(false);
    expect(isEditorTerminalWorkspaceSwitch(null, 'D:/proj/b')).toBe(false);
    expect(isEditorTerminalWorkspaceSwitch(undefined, 'D:/proj/b')).toBe(false);
    expect(isEditorTerminalWorkspaceSwitch('', 'D:/proj/b')).toBe(false);
  });

  it('终止全部 editor 终端会话并清空会话与活动状态', () => {
    const invoke = jest.fn(async () => ({ ok: true }));
    const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
    const sessions: EditorPtySession[] = [
      { id: 's-1', title: '终端 1' },
      { id: 's-2', title: '终端 2' },
    ];
    let nextSessions: EditorPtySession[] = sessions;
    let nextActive: string | null = 's-2';

    killEditorTerminalSessionsForWorkspaceSwitch({
      shell,
      sessions,
      setSessions: makeSetter((value) => {
        nextSessions = value;
      }),
      setActiveSessionId: makeSetter((value) => {
        nextActive = value;
      }),
    });

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith('term:sessionKill', 's-1');
    expect(invoke).toHaveBeenCalledWith('term:sessionKill', 's-2');
    expect(nextSessions).toEqual([]);
    expect(nextActive).toBeNull();
  });

  it('kill 失败被吞掉且仍清空状态，不抛未处理拒绝', async () => {
    const invoke = jest.fn(() => Promise.reject(new Error('forbidden')));
    const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
    let nextSessions: EditorPtySession[] = [{ id: 's-1', title: '终端 1' }];
    let nextActive: string | null = 's-1';

    expect(() =>
      killEditorTerminalSessionsForWorkspaceSwitch({
        shell,
        sessions: nextSessions,
        setSessions: makeSetter((value) => {
          nextSessions = value;
        }),
        setActiveSessionId: makeSetter((value) => {
          nextActive = value;
        }),
      }),
    ).not.toThrow();

    await Promise.resolve();
    expect(nextSessions).toEqual([]);
    expect(nextActive).toBeNull();
  });

  it('无 shell 时仍清空本地会话状态', () => {
    let nextSessions: EditorPtySession[] = [{ id: 's-1', title: '终端 1' }];
    let nextActive: string | null = 's-1';

    killEditorTerminalSessionsForWorkspaceSwitch({
      shell: undefined,
      sessions: nextSessions,
      setSessions: makeSetter((value) => {
        nextSessions = value;
      }),
      setActiveSessionId: makeSetter((value) => {
        nextActive = value;
      }),
    });

    expect(nextSessions).toEqual([]);
    expect(nextActive).toBeNull();
  });
});
