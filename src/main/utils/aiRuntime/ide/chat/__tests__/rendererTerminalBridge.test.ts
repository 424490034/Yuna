/**
 * rendererTerminalBridge 测试：窗口级终端桥的注册/调用/解锁/注销顺序与空入参守卫。
 */

import type { BrowserWindow } from 'electron';

/** 桥调用顺序记录 */
const calls: string[] = [];

/** 终端 IPC 桥替身 */
const mockBridge = {
  registerWindow: jest.fn(() => {
    calls.push('register');
  }),
  unregisterWindow: jest.fn(() => {
    calls.push('unregister');
  }),
  writeCommand: jest.fn(async (_key: string, command: string) => {
    calls.push(`write:${command}`);
    return 'written';
  }),
  readOutput: jest.fn(async () => {
    calls.push('read');
    return 'LIVE-OUTPUT';
  }),
  unlock: jest.fn(() => {
    calls.push('unlock');
  }),
};

// info 桥单例替身
jest.mock('../../../agents/terminal/terminalIpcBridge', () => ({
  getTerminalIpcBridge: () => mockBridge,
}));

// info 稳定等待替身：不参与用例时长
jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn(() => Promise.resolve()),
}));

import { createRendererTerminalBridge } from '../terminal/rendererTerminalBridge';

// info 存活窗口替身
const fakeWin = { isDestroyed: () => false } as unknown as BrowserWindow;

beforeEach(() => {
  calls.length = 0;
  jest.clearAllMocks();
});

describe('createRendererTerminalBridge', () => {
  it('terminalKey 为空或窗口失效时返回 null', () => {
    expect(createRendererTerminalBridge(null, 'k1')).toBeNull();
    expect(createRendererTerminalBridge(fakeWin, '')).toBeNull();
    expect(createRendererTerminalBridge(fakeWin, '   ')).toBeNull();
    const destroyed = { isDestroyed: () => true } as unknown as BrowserWindow;
    expect(createRendererTerminalBridge(destroyed, 'k1')).toBeNull();
  });

  it('writeCommand 依次注册 → 写入 → 回读 → 解锁 → 注销', async () => {
    /** 桥句柄 */
    const bridge = createRendererTerminalBridge(fakeWin, 'pane-1');
    expect(bridge).not.toBeNull();
    /** 写入结果 */
    const output = await bridge!.writeCommand('echo hi');
    expect(output).toBe('LIVE-OUTPUT');
    expect(calls).toEqual(['register', 'write:echo hi', 'read', 'unlock', 'unregister']);
  });

  it('readOutput 注册 → 读取 → 注销（不解锁）', async () => {
    /** 桥句柄 */
    const bridge = createRendererTerminalBridge(fakeWin, 'pane-1');
    /** 读取结果 */
    const output = await bridge!.readOutput();
    expect(output).toBe('LIVE-OUTPUT');
    expect(calls).toEqual(['register', 'read', 'unregister']);
  });
});
