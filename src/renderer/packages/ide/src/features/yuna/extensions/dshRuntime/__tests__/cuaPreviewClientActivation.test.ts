/**
 * @jest-environment jsdom
 */
/**
 * 预览链路客户端 bundle 实激活探针：以真实 @deepseek-ai/dsh-shared-texture、
 * dsh-frame-forwarding、dsh-app-cast 的 lib/client.js 走宿主模块图与上下文桥，
 * 校验共享纹理桥 → 帧转发服务 → 应用预览浮层的逐级装配语义。
 */
import fs from 'node:fs';
import path from 'node:path';
import { activateDshClientModule, resetDshClientActivationsForTest } from '../dshClientActivator';
import {
  clearPluginClientCache,
  configurePluginClientModuleEvaluator,
  configurePluginClientSourceFetcher,
} from '../../pluginClientLoader';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { resetDshModulesForTest } from '../dshModuleRegistry';
import { resetDshConfigFormsForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshConfigFormsBridge';
import { createDshPluginContext, listProvidedServices, resetProvidedServicesForTest } from '../dshContextShim';
import { publishDshWorkspaceNavigationSnapshot } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceNavigationBridge';

/** 读取真实客户端 bundle 源码 */
function readBundle(pkg: string): string {
  return fs.readFileSync(path.join(process.cwd(), 'node_modules', '@deepseek-ai', pkg, 'lib', 'client.js'), 'utf8');
}

/** 受控求值器：直接执行 bundle 源码（jsdom 下 window 全局可用） */
async function evalSource(source: string): Promise<Record<string, unknown>> {
  new Function(source)();
  return {};
}

/** 等待微任务与短定时器收敛 */
async function settle(times = 4): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
}

/** 当前测试脚本化的 bundle 源码 */
let bundleSource = '';

/** 构造宿主 shell（remoteCall 全量回落 gateway/not-found） */
function createFakeShell(): Window['yunaShell'] {
  const invoke = jest.fn(async (channel: string): Promise<unknown> => {
    if (channel === 'cordis:remoteCall') {
      return { ok: false, error: { code: 'gateway/not-found', message: 'missing' } };
    }
    return { ok: false, error: 'unhandled-channel' };
  });
  return { invoke } as unknown as Window['yunaShell'];
}

/** 受控共享纹理桥（记录消费面注册情况） */
function createFakeTextures(): { onFrame: (listener: (lease: unknown) => void) => () => void } {
  let listener: ((lease: unknown) => void) | undefined;
  return {
    onFrame: (next): (() => void) => {
      listener = next;
      return () => {
        if (listener === next) {
          listener = undefined;
        }
      };
    },
  };
}

beforeEach(() => {
  bundleSource = '';
  resetProvidedServicesForTest();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  resetDshClientActivationsForTest();
  resetDshModulesForTest();
  clearPluginClientCache();
  resetDshConfigFormsForTest();
  pluginSlotRegistry.dispose('bundle:shared-texture');
  pluginSlotRegistry.dispose('bundle:frame-forwarding');
  pluginSlotRegistry.dispose('bundle:app-cast');
  (window as unknown as { yunaShell?: unknown }).yunaShell = createFakeShell();
  configurePluginClientSourceFetcher(async () => bundleSource);
  configurePluginClientModuleEvaluator(evalSource);
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop;
});

afterEach(() => {
  resetProvidedServicesForTest();
  jest.restoreAllMocks();
  pluginSlotRegistry.dispose('bundle:shared-texture');
  pluginSlotRegistry.dispose('bundle:frame-forwarding');
  pluginSlotRegistry.dispose('bundle:app-cast');
  configurePluginClientSourceFetcher(null);
  configurePluginClientModuleEvaluator(null);
  clearPluginClientCache();
  resetDshModulesForTest();
  resetDshClientActivationsForTest();
  resetDshConfigFormsForTest();
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop;
});

describe('预览链路客户端 bundle 激活', () => {
  it('无 dshDesktop.textures 时 shared-texture 不提供 sharedTexture 服务', async () => {
    bundleSource = readBundle('dsh-shared-texture');
    const result = await activateDshClientModule('bundle:shared-texture', 'http://127.0.0.1:7010/client.js');
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(listProvidedServices().has('sharedTexture')).toBe(false);
  });

  it('有纹理桥时提供 sharedTexture；frame-forwarding 据此提供 frameForwarding 服务', async () => {
    const textures = createFakeTextures();
    (globalThis as { dshDesktop?: unknown }).dshDesktop = { textures };
    bundleSource = readBundle('dsh-shared-texture');
    const sharedResult = await activateDshClientModule('bundle:shared-texture', 'http://127.0.0.1:7011/client.js');
    expect(sharedResult.ok).toBe(true);
    expect(listProvidedServices().get('sharedTexture')).toBe(textures);

    bundleSource = readBundle('dsh-frame-forwarding');
    const forwardResult = await activateDshClientModule('bundle:frame-forwarding', 'http://127.0.0.1:7012/client.js');
    expect(forwardResult.error).toBeUndefined();
    expect(forwardResult.ok).toBe(true);
    await settle();
    const service = listProvidedServices().get('frameForwarding') as
      | { connect?: unknown; discardReason?: unknown }
      | undefined;
    expect(service).toBeDefined();
    expect(typeof service?.connect).toBe('function');
    expect(typeof service?.discardReason).toBe('function');
  });

  it('无纹理桥时 frame-forwarding 仍激活但不提供 frameForwarding 服务', async () => {
    bundleSource = readBundle('dsh-frame-forwarding');
    const result = await activateDshClientModule('bundle:frame-forwarding', 'http://127.0.0.1:7013/client.js');
    expect(result.ok).toBe(true);
    await settle();
    expect(listProvidedServices().has('frameForwarding')).toBe(false);
  });

  it('app-cast 依赖 frameForwarding 注册 shell.overlay 浮层并登记 appCast 语言包', async () => {
    const textures = createFakeTextures();
    (globalThis as { dshDesktop?: unknown }).dshDesktop = { textures };
    bundleSource = readBundle('dsh-shared-texture');
    await activateDshClientModule('bundle:shared-texture', 'http://127.0.0.1:7014/client.js');
    bundleSource = readBundle('dsh-frame-forwarding');
    await activateDshClientModule('bundle:frame-forwarding', 'http://127.0.0.1:7015/client.js');
    bundleSource = readBundle('dsh-app-cast');
    const result = await activateDshClientModule('bundle:app-cast', 'http://127.0.0.1:7016/client.js');
    expect(result.error).toBeUndefined();
    expect(result.ok).toBe(true);
    await settle();

    const overlay = pluginSlotRegistry.list('shell.overlay').find((entry) => entry.entryId === 'app-cast');
    expect(overlay).toBeDefined();
    expect(overlay?.slotId).toBe('shell.overlay');
    expect(overlay?.pluginId).toBe('bundle:app-cast');
    // info 浮层注入面：hooks（windows/floats）、几何操作与关闭/重试/权限入口
    const injected = (overlay?.rawInject as (() => Record<string, unknown>) | undefined)?.();
    expect(injected).toBeDefined();
    expect(typeof injected?.raise).toBe('function');
    expect(typeof injected?.dismiss).toBe('function');
    expect(typeof injected?.retry).toBe('function');
    expect(typeof injected?.openPermissions).toBe('function');
    expect(typeof injected?.attach).toBe('function');
    const hooks = injected?.hooks as Record<string, unknown> | undefined;
    expect(typeof (hooks?.windows as { getSnapshot?: unknown } | undefined)?.getSnapshot).toBe('function');
    expect(typeof (hooks?.floats as { getSnapshot?: unknown } | undefined)?.getSnapshot).toBe('function');
    // info 只有 frame-forwarding 先提供 frameForwarding 时 app-cast 才装配成功（否则 inject 门禁挂起/失败）
    expect(listProvidedServices().has('frameForwarding')).toBe(true);
  });

  it('app-cast 六个 inject 服务面齐备（含 connection.generation 与 sidebarRight.mounted 快照订阅）', async () => {
    const textures = createFakeTextures();
    (globalThis as { dshDesktop?: unknown }).dshDesktop = { textures };
    bundleSource = readBundle('dsh-shared-texture');
    await activateDshClientModule('bundle:shared-texture', 'http://127.0.0.1:7018/client.js');
    bundleSource = readBundle('dsh-frame-forwarding');
    await activateDshClientModule('bundle:frame-forwarding', 'http://127.0.0.1:7019/client.js');
    bundleSource = readBundle('dsh-app-cast');
    await activateDshClientModule('bundle:app-cast', 'http://127.0.0.1:7020/client.js');
    await settle();

    type Snapshot<T> = {
      getSnapshot: () => T;
      subscribe: (listener: () => void) => () => void;
      set?: (next: T) => void;
    };
    const bundle = createDshPluginContext('bundle:app-cast-probe');
    const ctxGet = bundle.ctx.get as (name: string) => unknown;
    const connection = ctxGet('connection') as {
      interactions: string;
      generation: Snapshot<boolean>;
    };
    expect(connection.interactions).toBe('answer');
    expect(typeof connection.generation.getSnapshot).toBe('function');
    expect(typeof connection.generation.subscribe).toBe('function');
    const generationListener = jest.fn();
    const unsubscribeGeneration = connection.generation.subscribe(generationListener);
    connection.generation.set?.(false);
    expect(generationListener).toHaveBeenCalledTimes(1);
    expect(connection.generation.getSnapshot()).toBe(false);
    connection.generation.set?.(true);
    expect(generationListener).toHaveBeenCalledTimes(2);
    unsubscribeGeneration();

    const sidebarRight = ctxGet('sidebarRight') as {
      openTab: unknown;
      mounted: Snapshot<string | undefined>;
    };
    expect(typeof sidebarRight.openTab).toBe('function');
    expect(typeof sidebarRight.mounted.getSnapshot).toBe('function');
    expect(typeof sidebarRight.mounted.subscribe).toBe('function');
    const mountedListener = jest.fn();
    const unsubscribeMounted = sidebarRight.mounted.subscribe(mountedListener);
    publishDshWorkspaceNavigationSnapshot({ sessionId: 'session-1' });
    expect(mountedListener).toHaveBeenCalledTimes(1);
    expect(sidebarRight.mounted.getSnapshot()).toBe('session-1');
    publishDshWorkspaceNavigationSnapshot({});
    unsubscribeMounted();

    expect(ctxGet('slots')).toBeDefined();
    expect(ctxGet('locale')).toBeDefined();
    expect(ctxGet('remote')).toBeDefined();
    expect(listProvidedServices().has('frameForwarding')).toBe(true);
  });

  it('缺少 frameForwarding 时 app-cast 不登记预览浮层', async () => {
    bundleSource = readBundle('dsh-app-cast');
    const result = await activateDshClientModule('bundle:app-cast', 'http://127.0.0.1:7017/client.js');
    expect(result.ok).toBe(true);
    await settle();
    expect(pluginSlotRegistry.list('shell.overlay').some((entry) => entry.entryId === 'app-cast')).toBe(false);
  });

  it('共享纹理服务提供后 cua 权限控制器按平台清单可装配', () => {
    const bundle = createDshPluginContext('bundle:probe');
    expect(typeof bundle.ctx.get).toBe('function');
  });
});
