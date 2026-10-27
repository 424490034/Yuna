// info electronDebuggerTransport 单测：F4 DevTools 附加冲突显式处理
// info 覆盖：附加时已被占用（DevTools）→ 抛 EDGE_CDP_ATTACH_CONFLICT 且触发用户提示；
// info Electron 重复附加抛错 → 转为冲突错误；正常附加成功。

import { ElectronEdgeDebuggerTransport } from './electronDebuggerTransport';
import { EDGE_CDP_ATTACH_CONFLICT } from './types';
import { winNotification } from '../../../../ElectronNotification';

jest.mock('../../../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

// info 伪 webContents：debugger 行为由测试控制
class FakeDebugger {
  attached = false;
  attachError: Error | null = null;
  readonly listeners = new Set<() => void>();
  // info 'detach' 事件监听表（模拟 Electron 事件注册与派发；签名与 Electron 一致：event 在前）
  readonly detachListeners = new Set<(event: unknown, reason: string) => void>();

  isAttached(): boolean {
    return this.attached;
  }

  attach(): void {
    if (this.attachError) {
      throw this.attachError;
    }
    this.attached = true;
  }

  detach(): void {
    this.attached = false;
  }

  // info 模拟 Electron 事件注册（仅 detach 事件需要真实存储供测试派发）
  on(event: string, listener: (event: unknown, reason: string) => void): void {
    if (event === 'detach') {
      this.detachListeners.add(listener);
    }
  }

  removeListener(event: string, listener: (event: unknown, reason: string) => void): void {
    if (event === 'detach') {
      this.detachListeners.delete(listener);
    }
  }

  sendCommand(): Promise<unknown> {
    return Promise.resolve({});
  }

  // info 模拟 Electron 派发 detach 事件（event 占位在前，reason 在后）
  emitDetach(reason: string): void {
    for (const listener of Array.from(this.detachListeners)) {
      listener(undefined, reason);
    }
  }
}

function makeTransport(debugger_: FakeDebugger): ElectronEdgeDebuggerTransport {
  const webContents = {
    isDestroyed: () => false,
    debugger: debugger_,
  } as unknown as Electron.WebContents;
  const transport = new ElectronEdgeDebuggerTransport(webContents);
  transport.onMessage(() => undefined);
  return transport;
}

describe('ElectronEdgeDebuggerTransport（F4 DevTools 附加冲突）', () => {
  beforeEach(() => {
    (winNotification as jest.Mock).mockClear();
  });

  test('附加时已被占用（DevTools）→ 抛冲突错误并触发用户提示', () => {
    const debugger_ = new FakeDebugger();
    debugger_.attached = true; // info 模拟用户 F12 DevTools 占用
    const transport = makeTransport(debugger_);

    expect(() => transport.attach('1.3')).toThrow(EDGE_CDP_ATTACH_CONFLICT);
    expect(winNotification).toHaveBeenCalledTimes(1);
    // info 不得强制 detach 他人调试器
    expect(debugger_.attached).toBe(true);
  });

  test('Electron 重复附加抛错 → 转为冲突错误', () => {
    const debugger_ = new FakeDebugger();
    debugger_.attachError = new Error('Another debugger is already attached to this webContents');
    const transport = makeTransport(debugger_);

    expect(() => transport.attach('1.3')).toThrow(EDGE_CDP_ATTACH_CONFLICT);
    expect(winNotification).toHaveBeenCalledTimes(1);
  });

  test('正常附加成功', () => {
    const debugger_ = new FakeDebugger();
    const transport = makeTransport(debugger_);

    expect(() => transport.attach('1.3')).not.toThrow();
    expect(debugger_.attached).toBe(true);
    expect(winNotification).not.toHaveBeenCalled();
  });
});

describe('ElectronEdgeDebuggerTransport（外部 detach 感知）', () => {
  test('底层 detach 事件转发给已注册监听', () => {
    const debugger_ = new FakeDebugger();
    const transport = makeTransport(debugger_);
    const reasons: string[] = [];
    transport.onDetach((reason) => reasons.push(reason));

    debugger_.emitDetach('canceled_by_user');

    expect(reasons).toEqual(['canceled_by_user']);
  });

  test('主动 detach 后注销原生 detach 监听（自身分离不回流）', () => {
    const debugger_ = new FakeDebugger();
    const transport = makeTransport(debugger_);
    const reasons: string[] = [];
    transport.onDetach((reason) => reasons.push(reason));

    transport.detach();
    debugger_.emitDetach('target closed');

    expect(reasons).toEqual([]);
  });

  test('构造于已销毁 webContents 不抛错', () => {
    const debugger_ = new FakeDebugger();
    const webContents = {
      isDestroyed: () => true,
      debugger: debugger_,
    } as unknown as Electron.WebContents;

    expect(() => new ElectronEdgeDebuggerTransport(webContents)).not.toThrow();
  });
});
