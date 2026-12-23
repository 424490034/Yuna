/**
 * editor 底栏终端隔离回归：
 * - 窗口 + 工作区根双维度持久化隔离，不回落其它窗口布局；
 * - 重启后不自动 revive（无旧键恢复、无 sessionCreate 调用）；
 * - 全局会话列表与拖入收养均拒绝 agent 会话；
 * - 工作区切换重置面板本地布局，且不以旧工作区树写入新工作区键。
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { EditorBottomPanel } from '../EditorBottomPanel';
import { saveEditorTerminalPaneTree } from '../editorTerminalStorage';
import {
  readLocal,
  resetLocalStoreForTests,
  writeLocal,
} from '../../../../../../../../agent-chat/src/utils/localStore';
import type { EditorPtySession } from '../../../../../../../../agent-chat/src/hooks/useEditorTabs';
import type { TerminalPaneTree } from '../../../terminalShared/terminalSplitLayout';

/** 国际化桩：直接返回键名 */
const t = (key: string) => key;

/** 记录被渲染的终端会话，供断言面板渲染的会话集合 */
const renderedSessionIds: string[] = [];

jest.mock('../../PtyTerminalView', () => ({
  PtyTerminalView: ({ sessionId }: { sessionId: string }) => {
    renderedSessionIds.push(sessionId);
    return <div data-testid={`pty-${sessionId}`}>{sessionId}</div>;
  },
}));

jest.mock('../../../menus/NewTerminalMenu', () => ({
  NewTerminalMenu: () => null,
}));

jest.mock('../../../../../../../../agent-chat/src/components/common/icons', () => ({
  IconCloseSmall: () => null,
  IconPlus: () => null,
}));

jest.mock('../../../debugDock/DebugDockPanel', () => ({
  DebugDockPanel: () => null,
}));

jest.mock('../../panels/ProblemsPanel', () => ({
  ProblemsPanel: () => null,
}));

jest.mock('../../panels/OutputPanel', () => ({
  OutputPanel: () => null,
}));

jest.mock('../../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
  getAcpVisibleThreadId: () => null,
  subscribeAcpStream: () => () => undefined,
}));

jest.mock('../../../../../../../../agent-chat/src/hooks/useEditorTabs', () => ({
  EDITOR_TERMINAL_H_MIN: 120,
  EDITOR_TERMINAL_H_MAX_RATIO: 0.5,
}));

/** 构造单叶 pane 树 */
function makeTree(sessionId: string): TerminalPaneTree {
  return { kind: 'leaf', id: `leaf-${sessionId}`, sessions: [sessionId], activeIndex: 0 };
}

/** 构造 shell 桩：返回指定会话列表与信息，记录 invoke 调用 */
function makeShell(over?: {
  sessions?: { id: string; title?: string; origin?: string }[];
  sessionInfo?: Record<string, { id: string; title?: string; origin?: string } | null>;
}) {
  /** invoke 桩 */
  const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
    if (channel === 'term:sessionList') {
      return { ok: true, sessions: over?.sessions ?? [] };
    }
    if (channel === 'term:sessionInfo') {
      const id = String(args[0] ?? '');
      return { ok: true, session: over?.sessionInfo?.[id] ?? null };
    }
    if (channel === 'term:sessionKill') {
      return { ok: true };
    }
    return undefined;
  });
  /** 订阅终端列表变更，返回退订函数 */
  const subscribeTerminalSessionListChanged = jest.fn(() => () => undefined);
  return { invoke, subscribeTerminalSessionListChanged };
}

/** 渲染面板的公共属性 */
function panelProps(sessions: EditorPtySession[], workspace: string | null) {
  return {
    t,
    heightPx: 220,
    beginResize: () => undefined,
    sessions,
    activeSessionId: sessions[0]?.id ?? null,
    selectSession: () => undefined,
    closeSession: () => undefined,
    appendTerminal: () => undefined,
    onNewMiseTerminal: () => undefined,
    closePanel: () => undefined,
    onSessionExit: () => undefined,
    folders: [],
    workspace,
    onOpenProblem: () => undefined,
  };
}

describe('EditorBottomPanel 终端隔离', () => {
  beforeEach(() => {
    resetLocalStoreForTests();
    renderedSessionIds.length = 0;
    window.history.replaceState({}, '', '/?yunaWinId=win-1');
  });

  afterEach(() => {
    resetLocalStoreForTests();
    delete window.yunaShell;
  });

  it('窗口隔离：只加载当前窗口的 pane 树，不回落其他窗口布局', () => {
    // 其他窗口为同一工作区保存了布局
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('other-window-session'),
      windowId: 'win-other',
      mtime: 10,
    });
    const shell = makeShell();
    window.yunaShell = shell as unknown as Window['yunaShell'];

    render(
      <EditorBottomPanel
        {...panelProps([{ id: 'win1-session', title: '终端 1' }], 'D:/proj/a')}
      />,
    );

    // 当前窗口无持久化条目，仅展示宿主传入的当前窗口会话
    expect(screen.getByTestId('pty-win1-session')).toBeInTheDocument();
    expect(screen.queryByTestId('pty-other-window-session')).not.toBeInTheDocument();
  });

  it('重启后不自动 revive：旧版全局键不会被恢复，也不会调用 sessionCreate', () => {
    // 旧版本无窗口信封/无工作区键的布局残留
    writeLocal(
      'yuna:editor-terminal-pane-tree-v1',
      JSON.stringify({ version: 1, root: { kind: 'leaf', id: 'old', sessions: ['old-session'], activeIndex: 0 } }),
    );
    const shell = makeShell();
    window.yunaShell = shell as unknown as Window['yunaShell'];

    render(<EditorBottomPanel {...panelProps([], 'D:/proj/a')} />);

    expect(shell.invoke).not.toHaveBeenCalledWith('term:sessionCreate', expect.anything());
    expect(screen.queryByTestId('pty-old-session')).not.toBeInTheDocument();
    expect(renderedSessionIds).toEqual([]);
  });

  it('全局会话列表过滤 origin=agent 会话', async () => {
    const shell = makeShell({
      sessions: [
        { id: 'window-s', title: '窗口会话', origin: 'window' },
        { id: 'agent-s', title: 'agent 会话', origin: 'agent' },
      ],
    });
    window.yunaShell = shell as unknown as Window['yunaShell'];

    render(
      <EditorBottomPanel {...panelProps([{ id: 'window-s', title: '终端 1' }], 'D:/proj/a')} />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    // 仅窗口会话作为标题元数据来源，agent 会话不进入面板
    expect(screen.getByTestId('pty-window-s')).toBeInTheDocument();
    expect(screen.queryByTestId('pty-agent-s')).not.toBeInTheDocument();
  });

  it('拖入收养拒绝 agent 会话，普通窗口会话可收养', async () => {
    const shell = makeShell({
      sessionInfo: {
        'agent-s': { id: 'agent-s', title: 'agent 会话', origin: 'agent' },
        'window-s': { id: 'window-s', title: '外部会话', origin: 'window' },
      },
    });
    window.yunaShell = shell as unknown as Window['yunaShell'];

    render(<EditorBottomPanel {...panelProps([{ id: 'local-s', title: '终端 1' }], 'D:/proj/a')} />);
    const body = document.querySelector('.ref-editor-terminal-tablist');
    expect(body).not.toBeNull();

    /** 构造拖放事件（仅需 getData） */
    const makeDrop = (sessionId: string) => ({
      dataTransfer: {
        getData: () => sessionId,
        dropEffect: 'move',
      },
    });

    await act(async () => {
      fireEvent.drop(body as Element, makeDrop('agent-s'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(shell.invoke).toHaveBeenCalledWith('term:sessionInfo', 'agent-s');
    expect(screen.queryByTestId('pty-agent-s')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.drop(body as Element, makeDrop('window-s'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(shell.invoke).toHaveBeenCalledWith('term:sessionInfo', 'window-s');
    expect(await screen.findByTestId('pty-window-s')).toBeInTheDocument();
  });

  it('工作区切换重置面板布局，旧工作区树不写入新工作区键', () => {
    saveEditorTerminalPaneTree({
      workspace: 'D:/proj/a',
      tree: makeTree('s-a'),
      windowId: 'win-1',
      mtime: 1,
    });
    const shell = makeShell();
    window.yunaShell = shell as unknown as Window['yunaShell'];

    jest.useFakeTimers();
    try {
      const { rerender } = render(
        <EditorBottomPanel {...panelProps([{ id: 's-a', title: '终端 1' }], 'D:/proj/a')} />,
      );
      // 切换前旧工作区树已加载
      expect(screen.getByTestId('pty-s-a')).toBeInTheDocument();

      // 宿主已在新工作区清空旧会话并传入新工作区
      rerender(<EditorBottomPanel {...panelProps([], 'D:/proj/b')} />);
      act(() => {
        jest.advanceTimersByTime(1000);
      });

      const keyB = 'yuna:editor-terminal-pane-tree-v1:d:/proj/b';
      const rawB = readLocal<string>(keyB);
      expect(rawB?.includes('s-a') ?? false).toBe(false);
      expect(screen.queryByTestId('pty-s-a')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});
