// info 桌面 worker 拉起测试：单点受控构造、能力校验与消息桥行为
// info 上游监督器不在主仓依赖树内，故以内核替身驱动行为

import {
  makeSession,
  MockComputerSupervisor,
  mockSupervisor,
} from './helpers/computerDesktopSessionMock';

jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: MockComputerSupervisor,
  }),
  { virtual: true },
);

import { createDesktopController } from '../computerDesktopSession';

/** 桌面 worker 消息桥（上游监督器消费的最小面） */
interface DesktopWorkerBridge {
  /** 向线程投递消息 */
  send: (message: unknown) => void;
  /** 订阅线程消息（返回退订函数） */
  onMessage: (handler: (message: unknown) => void) => () => void;
  /** 订阅线程错误（返回退订函数） */
  onError: (handler: (error: Error) => void) => () => void;
  /** 终止线程 */
  terminate: () => Promise<void>;
}

/** Bun Worker 替身（记录构造参数、投递消息与事件订阅） */
class FakeWorker {
  /** 已构造实例（按构造顺序） */
  static instances: FakeWorker[] = [];

  /** 最近一次构造参数 */
  static lastArgs: { url: string; options: { type?: string; argv?: string[] } } | null = null;

  /** 收到的消息 */
  readonly posted: unknown[] = [];

  /** 事件监听器表（按事件类型分组） */
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  /** 是否已终止 */
  terminated = false;

  constructor(url: string, options: { type?: string; argv?: string[] }) {
    FakeWorker.lastArgs = { url, options };
    FakeWorker.instances.push(this);
  }

  /** 投递消息 */
  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  /** 订阅事件 */
  addEventListener(type: string, listener: (event: unknown) => void): void {
    const group = this.listeners.get(type) ?? new Set<(event: unknown) => void>();
    group.add(listener);
    this.listeners.set(type, group);
  }

  /** 退订事件 */
  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** 终止线程 */
  terminate(): void {
    this.terminated = true;
  }

  /** 触发事件（按类型广播给全部监听器） */
  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }
}

describe('桌面 worker 拉起（单点受控构造）', () => {
  /** 原始 Worker 全局（用例结束后还原） */
  const originalWorker = (globalThis as { Worker?: unknown }).Worker;

  /** 原始 Bun 全局（用例结束后还原） */
  const originalBun = (globalThis as { Bun?: unknown }).Bun;

  beforeEach(() => {
    mockSupervisor.lastCreateWorker = null;
    FakeWorker.instances = [];
    FakeWorker.lastArgs = null;
    (globalThis as { Bun?: unknown }).Bun = { main: '/virtual/main.js' };
  });

  afterEach(() => {
    (globalThis as { Worker?: unknown }).Worker = originalWorker;
    (globalThis as { Bun?: unknown }).Bun = originalBun;
  });

  /** 取桌面 worker 工厂（控制器构造时登记给上游监督器） */
  function takeSpawnFactory(): () => DesktopWorkerBridge {
    createDesktopController(makeSession());
    const spawn = mockSupervisor.lastCreateWorker;
    if (!spawn) {
      throw new Error('未登记桌面 worker 工厂');
    }
    return spawn as () => DesktopWorkerBridge;
  }

  it('构造参数与实例能力集中校验（消息桥可用）', async () => {
    (globalThis as { Worker?: unknown }).Worker = FakeWorker;
    const bridge = takeSpawnFactory()();
    // info 构造参数为单点受控面：入口与线程参数在此集中断言
    expect(FakeWorker.lastArgs?.url).toBe('/virtual/main.js');
    expect(FakeWorker.lastArgs?.options.argv).toEqual(['__omp_worker_computer']);
    const worker = FakeWorker.instances[0];
    const received: unknown[] = [];
    const dispose = bridge.onMessage((message) => received.push(message));
    bridge.send('ping');
    expect(worker.posted).toEqual(['ping']);
    worker.emit('message', { data: 'pong' });
    expect(received).toEqual(['pong']);
    dispose();
    worker.emit('message', { data: 'late' });
    expect(received).toEqual(['pong']);
    await bridge.terminate();
    expect(worker.terminated).toBe(true);
  });

  it('运行时缺少 Worker 构造时给出明确错误', () => {
    (globalThis as { Worker?: unknown }).Worker = undefined;
    const spawn = takeSpawnFactory();
    expect(() => spawn()).toThrow(/不支持 Worker 构造/);
  });

  it('Worker 实例缺少必需成员时拒绝拉起', () => {
    class PartialWorker {
      /** 投递消息 */
      postMessage(): void {
        // info 能力缺失用例：仅提供部分成员
      }

      /** 订阅事件 */
      addEventListener(): void {
        // info 能力缺失用例：仅提供部分成员
      }

      /** 退订事件 */
      removeEventListener(): void {
        // info 能力缺失用例：仅提供部分成员
      }
    }
    (globalThis as { Worker?: unknown }).Worker = PartialWorker;
    const spawn = takeSpawnFactory();
    expect(() => spawn()).toThrow(/能力缺失/);
  });

  it('异常形状的错误负载按空消息错误处理（不抛出）', () => {
    (globalThis as { Worker?: unknown }).Worker = FakeWorker;
    const bridge = takeSpawnFactory()();
    const worker = FakeWorker.instances[0];
    const errors: Error[] = [];
    bridge.onError((error) => errors.push(error));
    worker.emit('error', new Error('线程崩溃'));
    worker.emit('error', null);
    expect(errors).toHaveLength(2);
    expect(errors[0].message).toBe('线程崩溃');
    expect(errors[1].message).toBe('');
  });
});
