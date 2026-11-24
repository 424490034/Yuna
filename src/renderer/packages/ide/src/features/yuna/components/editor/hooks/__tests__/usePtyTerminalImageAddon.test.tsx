/**
 * 编辑器终端图片 addon 测试：装载一次、卸载释放、终端缺失时不装配。
 */
import { render } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { Terminal } from '@xterm/xterm';
import { createTerminalImageAddon } from '../../../terminalShared/terminalImageAddon';
import { usePtyTerminalImageAddon } from '../usePtyTerminalImageAddon';

jest.mock('../../../terminalShared/terminalImageAddon', () => ({
  createTerminalImageAddon: jest.fn(() => ({ reset: jest.fn(), dispose: jest.fn() })),
}));

/** 构造记录 loadAddon 调用的假终端 */
function createFakeTerminal() {
  const loadAddon = jest.fn();
  return { term: { loadAddon } as unknown as Terminal, loadAddon };
}

/** 测试宿主：借助 ref 挂载图片 addon */
function Harness(props: { termRef: MutableRefObject<Terminal | null> }) {
  usePtyTerminalImageAddon({ termRef: props.termRef, sessionId: 's1' });
  return null;
}

describe('usePtyTerminalImageAddon', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('挂载时向终端加载带上限的图片 addon', () => {
    const { term, loadAddon } = createFakeTerminal();
    const termRef: MutableRefObject<Terminal | null> = { current: term };

    render(<Harness termRef={termRef} />);

    const addon = jest.mocked(createTerminalImageAddon).mock.results[0]?.value;
    expect(loadAddon).toHaveBeenCalledWith(addon);
  });

  it('卸载时释放图片 addon 缓存与 canvas', () => {
    const { term } = createFakeTerminal();
    const termRef: MutableRefObject<Terminal | null> = { current: term };
    const { unmount } = render(<Harness termRef={termRef} />);
    const addon = jest.mocked(createTerminalImageAddon).mock.results[0]?.value as {
      reset: jest.Mock;
      dispose: jest.Mock;
    };

    unmount();

    expect(addon.reset).toHaveBeenCalledTimes(1);
    expect(addon.dispose).toHaveBeenCalledTimes(1);
  });

  it('终端不存在时不加载 addon', () => {
    const termRef: MutableRefObject<Terminal | null> = { current: null };
    render(<Harness termRef={termRef} />);

    expect(createTerminalImageAddon).not.toHaveBeenCalled();
  });
});
