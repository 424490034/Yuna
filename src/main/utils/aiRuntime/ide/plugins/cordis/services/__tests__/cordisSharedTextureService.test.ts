/**
 * @jest-environment node
 */
/**
 * 宿主共享纹理服务测试：能力查询、唯一占用、原生连接复用、释放与失效。
 */
import type { Context } from '@deepseek-ai/cordis';
import {
  createSharedTextureServiceConstructor,
  type SharedTextureBaseConstructor,
  type SharedTextureControlRequest,
  type SharedTextureHopAddon,
  type SharedTextureHopConnection,
} from '../cordisSharedTextureService';
import type {
  SharedTextureClaim,
  SharedTextureNativeSink,
} from '@deepseek-ai/dsh-shared-texture';

/** 共享纹理基类实例最小面 */
interface BaseInstance {
  /** 所属上下文 */
  readonly ctx: Context;
  /** 唯一占用声明 */
  claim(): SharedTextureClaim;
}

/** 构造模拟 cordis 基类 */
function makeBase(): {
  Base: SharedTextureBaseConstructor;
  instantiated: BaseInstance[];
} {
  const instantiated: BaseInstance[] = [];
  class FakeBase {
    readonly ctx: Context;

    constructor(ctx: Context) {
      this.ctx = ctx;
      instantiated.push(this as unknown as BaseInstance);
    }

    claim(): SharedTextureClaim {
      throw new Error('子类必须实现 claim');
    }
  }
  return { Base: FakeBase as unknown as SharedTextureBaseConstructor, instantiated };
}

/** 构造测试上下文替身 */
function makeCtx(): {
  ctx: Context;
  disposers: Array<() => void>;
  provide: jest.Mock;
  effectCalls: Array<{ name?: string; dispose: () => void }>;
} {
  const disposers: Array<() => void> = [];
  const effectCalls: Array<{ name?: string; dispose: () => void }> = [];
  const provide = jest.fn();
  const ctx = {
    effect: jest.fn((callback: () => unknown, name?: string) => {
      const disposer = callback();
      const record = {
        name,
        dispose: typeof disposer === 'function' ? (disposer as () => void) : () => undefined,
      };
      effectCalls.push(record);
      disposers.push(record.dispose);
      return record.dispose;
    }),
    provide,
    get: jest.fn(),
  } as unknown as Context;
  return { ctx, disposers, provide, effectCalls };
}

/** 构造 hop 插件替身 */
function makeHop(): {
  addon: SharedTextureHopAddon;
  connects: Array<{ endpoint: string; onDisconnect: () => void }>;
  closings: Array<{ native: object }>;
  sink: SharedTextureNativeSink;
  native: object;
} {
  const connects: Array<{ endpoint: string; onDisconnect: () => void }> = [];
  const closings: Array<{ native: object }> = [];
  const sink = { sink: true } as unknown as SharedTextureNativeSink;
  const native = { native: true };
  const addon: SharedTextureHopAddon = {
    connect: (endpoint, onDisconnect) => {
      connects.push({ endpoint, onDisconnect });
      const connection: SharedTextureHopConnection = {
        sink,
        close: () => {
          closings.push({ native });
        },
      };
      return connection;
    },
  };
  return { addon, connects, closings, sink, native };
}

/** 主进程能力应答 */
const CAPABILITIES = {
  supported: true,
  pid: 1234,
  hop: { addon: '/tmp/hop.node' },
  ingress: { endpoint: 'endpoint-1' },
};

describe('createSharedTextureServiceConstructor', () => {
  it('声明唯一占用并释放后拒绝后续操作', async () => {
    const { Base, instantiated } = makeBase();
    const request: SharedTextureControlRequest = jest.fn(async () => CAPABILITIES);
    const hop = makeHop();
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, () => hop.addon, 'win32');
    new Service(ctx);
    expect(instantiated).toHaveLength(1);
    const claim = instantiated[0].claim();
    expect(() => instantiated[0].claim()).toThrow('已被其他消费者占用');
    expect(await claim.capabilities(100)).toEqual({ supported: true });
    claim.release();
    await expect(claim.capabilities(100)).rejects.toThrow('占用已释放');
  });

  it('nativeSink 建立并复用 hop 连接，适配器读取校验格式', async () => {
    const { Base, instantiated } = makeBase();
    const request: SharedTextureControlRequest = jest.fn(async (req) => {
      if (req.op === 'adapter-luid') {
        return '0:1234';
      }
      return CAPABILITIES;
    });
    const hop = makeHop();
    const loadHop = jest.fn(() => hop.addon);
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, loadHop, 'win32');
    new Service(ctx);
    const claim = instantiated[0].claim();
    const firstSink = await claim.nativeSink(100);
    const secondSink = await claim.nativeSink(100);
    expect(firstSink).toBe(hop.sink);
    expect(secondSink).toBe(hop.sink);
    expect(hop.connects).toHaveLength(1);
    expect(hop.connects[0].endpoint).toBe('endpoint-1');
    expect(loadHop).toHaveBeenCalledWith('/tmp/hop.node');
    expect(await claim.adapterLuid(100)).toBe('0:1234');
    claim.release();
    expect(hop.closings).toHaveLength(1);
  });

  it('非 Windows 平台不请求适配器并返回 null', async () => {
    const { Base, instantiated } = makeBase();
    const request: SharedTextureControlRequest = jest.fn(async () => CAPABILITIES);
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, () => makeHop().addon, 'darwin');
    new Service(ctx);
    const claim = instantiated[0].claim();
    expect(await claim.adapterLuid(100)).toBeNull();
    expect(request).not.toHaveBeenCalledWith({ op: 'adapter-luid', timeoutMs: 100 }, 100);
  });

  it('能力变化时丢弃旧连接并在断开回调后重连', async () => {
    const { Base, instantiated } = makeBase();
    let endpoint = 'endpoint-1';
    const request: SharedTextureControlRequest = jest.fn(async () => ({
      ...CAPABILITIES,
      ingress: { endpoint },
    }));
    const hop = makeHop();
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, () => hop.addon, 'win32');
    new Service(ctx);
    const claim = instantiated[0].claim();
    await claim.nativeSink(100);
    expect(hop.connects).toHaveLength(1);
    endpoint = 'endpoint-2';
    expect(await claim.capabilities(100)).toEqual({ supported: true });
    expect(hop.closings).toHaveLength(1);
    await claim.nativeSink(100);
    expect(hop.connects).toHaveLength(2);
    expect(hop.connects[1].endpoint).toBe('endpoint-2');
    // 模拟连接意外断开后再次请求会重连
    hop.connects[1].onDisconnect();
    await claim.nativeSink(100);
    expect(hop.connects).toHaveLength(3);
  });

  it('主进程不支持时拒绝建立连接并透传原因', async () => {
    const { Base, instantiated } = makeBase();
    const request: SharedTextureControlRequest = jest.fn(async () => ({
      supported: false,
      reason: 'gpu-compositing-disabled',
      pid: 1,
    }));
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, () => makeHop().addon, 'win32');
    new Service(ctx);
    const claim = instantiated[0].claim();
    expect(await claim.capabilities(100)).toEqual({ supported: false, reason: 'gpu-compositing-disabled' });
    await expect(claim.nativeSink(100)).rejects.toThrow('gpu-compositing-disabled');
  });

  it('非法能力应答与适配器格式被拒绝', async () => {
    const { Base, instantiated } = makeBase();
    const request: SharedTextureControlRequest = jest.fn(async (req) => {
      if (req.op === 'capabilities') {
        return { supported: 'yes' };
      }
      return 'invalid-luid';
    });
    const { ctx } = makeCtx();
    const Service = createSharedTextureServiceConstructor(Base, request, () => makeHop().addon, 'win32');
    new Service(ctx);
    const claim = instantiated[0].claim();
    await expect(claim.capabilities(100)).rejects.toThrow('无效的共享纹理主进程能力');
    await expect(claim.adapterLuid(100)).rejects.toThrow('无效的共享纹理适配器标识');
  });
});
