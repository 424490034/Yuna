/**
 * 终端实例装配 hook 测试：复用（不重建）、会话切换重建、卸载释放。
 */
import { render } from '@testing-library/react';
import { useRef } from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import {
  createTerminalInstance,
  type TerminalInstance,
  type TerminalRenderTheme,
} from '../../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';
import { createTerminalImageAddon } from '../../../terminalShared/terminalImageAddon';
import type { TerminalAppSettings } from '../../../../../../../../agent-chat/src/components/terminalWindow/terminalSettings';
import { useTerminalXtermInstance } from '../useTerminalXtermInstance';

jest.mock('../../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory', () => ({
  createTerminalInstance: jest.fn(),
}));

jest.mock('../../../terminalShared/openTerminalLink', () => ({
  openTerminalLinkInBuiltinBrowser: jest.fn(),
}));

jest.mock('../../../terminalShared/terminalImageAddon', () => ({
  createTerminalImageAddon: jest.fn(() => ({ reset: jest.fn(), dispose: jest.fn() })),
}));

/** 最小设置桩：hook 仅透传给渲染工厂 */
const settings = { fontSize: 13 } as unknown as TerminalAppSettings;

/** 最小会话壳桩：满足装配守卫的数据订阅能力 */
const shell = {
  subscribeTerminalSessionData: jest.fn(),
} as unknown as NonNullable<Window['yunaShell']>;

const themeA: TerminalRenderTheme = {
  background: '#000',
  foreground: '#fff',
  cursor: '#fff',
  selectionBackground: '#333',
  black: '#000',
  brightBlack: '#555',
};

const themeB: TerminalRenderTheme = { ...themeA, background: '#111' };

/** 终端装配测试宿主：提供真实容器 ref 与运行时引用 */
function Harness(props: { theme: TerminalRenderTheme; sessionId: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const appSettingsRef = useRef(settings);
  appSettingsRef.current = settings;
  useTerminalXtermInstance({
    containerRef,
    termRef,
    fitRef,
    searchAddonRef,
    sessionId: props.sessionId,
    shell,
    theme: props.theme,
    appSettingsRef,
  });
  return <div ref={containerRef} />;
}

/** 构造被装配的假终端实例，记录释放次数 */
function mockTerminalInstance() {
  const dispose = jest.fn();
  const term = { write: jest.fn(), loadAddon: jest.fn() };
  const instance = {
    term,
    fit: { fit: jest.fn() },
    searchAddon: { findNext: jest.fn() },
    dispose,
  } as unknown as TerminalInstance;
  jest.mocked(createTerminalInstance).mockReturnValue(instance);
  return { instance, term, dispose };
}

describe('useTerminalXtermInstance', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('主题变化不重建实例，切换标签复用同一 xterm', () => {
    const { term } = mockTerminalInstance();
    const { rerender } = render(<Harness theme={themeA} sessionId="s1" />);

    expect(createTerminalInstance).toHaveBeenCalledTimes(1);
    expect(term.loadAddon).toHaveBeenCalledWith(jest.mocked(createTerminalImageAddon).mock.results[0]?.value);

    rerender(<Harness theme={themeB} sessionId="s1" />);

    expect(createTerminalInstance).toHaveBeenCalledTimes(1);
  });

  it('会话切换时释放旧实例并装配新实例', () => {
    const first = mockTerminalInstance();
    const { rerender } = render(<Harness theme={themeA} sessionId="s1" />);
    const second = mockTerminalInstance();

    rerender(<Harness theme={themeA} sessionId="s2" />);

    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(createTerminalInstance).toHaveBeenCalledTimes(2);
    expect(second.term.loadAddon).toHaveBeenCalledTimes(1);
  });

  it('卸载时清空图片缓存并释放 xterm 与 addon 资源', () => {
    const { dispose } = mockTerminalInstance();
    const { unmount } = render(<Harness theme={themeA} sessionId="s1" />);
    const addon = jest.mocked(createTerminalImageAddon).mock.results[0]?.value as { reset: jest.Mock };

    unmount();

    expect(addon.reset).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
