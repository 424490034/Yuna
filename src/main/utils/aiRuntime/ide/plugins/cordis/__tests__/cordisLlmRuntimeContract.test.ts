/**
 * @jest-environment node
 */
/**
 * cordis LLM 契约测试：事件监听幂等、适配器归属替换与卸载失效。
 */
import {
  attachCordisLlmModelsWatcher,
  getCordisLlmProviderOwner,
  setCordisLlmModelsInvalidator,
  setCordisLlmRuntimeSource,
} from '../cordisLlmModelsRegistry';
import {
  releaseCordisPluginServices,
  resetCordisServiceHost,
  runInPluginScope,
} from '../services/cordisServiceHost';

/** 可主动触发的官方事件源 */
interface TestEventSource {
  /** 注册事件监听 */
  on: (event: string, listener: () => void) => void;
  /** 发出指定事件 */
  emit: (event: string) => void;
}

/** 构造记录监听次数的最小事件源 */
function createEventSource(): TestEventSource {
  /** 按事件名保存监听器 */
  const listeners = new Map<string, Array<() => void>>();
  return {
    on(event, listener) {
      /** 当前事件的监听器列表 */
      const current = listeners.get(event) ?? [];
      current.push(listener);
      listeners.set(event, current);
    },
    emit(event) {
      for (const listener of listeners.get(event) ?? []) {
        listener();
      }
    },
  };
}

/** 官方句柄的最小测试形态 */
type TestAdapterHandle = (() => void) & { replace: (providers: string[]) => void };

/** 构造带原子替换行为的官方适配器注册表 */
function createLlmSource() {
  /** 当前已注册 provider */
  const providers = new Set<string>();
  /** 注册适配器并返回句柄 */
  const registerAdapter = (initial: string[]): TestAdapterHandle => {
    /** 当前句柄持有的 provider */
    const owned = new Set(initial);
    for (const provider of initial) providers.add(provider);
    /** 释放当前句柄 */
    const handle = (() => {
      for (const provider of owned) providers.delete(provider);
      owned.clear();
    }) as TestAdapterHandle;
    handle.replace = (next) => {
      for (const provider of owned) providers.delete(provider);
      owned.clear();
      for (const provider of next) {
        providers.add(provider);
        owned.add(provider);
      }
    };
    return handle;
  };
  return {
    /** 实时列出 provider */
    listProviders: () => [...providers].map((id) => ({ id, name: id })),
    /** 提供空的模型列表 */
    listModels: async () => [],
    /** 暴露官方注册方法 */
    registerAdapter,
  };
}

describe('cordis LLM 运行时契约', () => {
  beforeEach(() => {
    resetCordisServiceHost();
    setCordisLlmModelsInvalidator(() => undefined);
  });

  afterEach(() => {
    resetCordisServiceHost();
  });

  test('同一根上下文的模型事件监听只安装一次', () => {
    /** 记录失效通知次数 */
    let invalidations = 0;
    setCordisLlmModelsInvalidator(() => {
      invalidations += 1;
    });
    /** 待重复挂载的事件源 */
    const source = createEventSource();
    attachCordisLlmModelsWatcher(source);
    attachCordisLlmModelsWatcher(source);
    source.emit('llm/adapters-updated');
    source.emit('llm/models-updated');
    expect(invalidations).toBe(2);
  });

  test('replace 成功后同步归属，卸载时回收归属并失效模型缓存', () => {
    /** 暴露 provider 实时状态的 llm 服务 */
    const llm = createLlmSource();
    setCordisLlmRuntimeSource({ llm });
    /** 卸载时需要检查的插件 id */
    const pluginId = 'dsh-connect-trae';
    /** 由插件作用域持有的官方注册句柄 */
    const handle = runInPluginScope(pluginId, () => llm.registerAdapter(['trae']));
    expect(getCordisLlmProviderOwner('trae')).toBe(pluginId);
    handle.replace(['trae-global']);
    expect(getCordisLlmProviderOwner('trae')).toBeUndefined();
    expect(getCordisLlmProviderOwner('trae-global')).toBe(pluginId);
    /** 记录归属变化触发的缓存失效次数 */
    let invalidations = 0;
    setCordisLlmModelsInvalidator(() => {
      invalidations += 1;
    });
    releaseCordisPluginServices(pluginId);
    expect(getCordisLlmProviderOwner('trae-global')).toBeUndefined();
    expect(invalidations).toBe(1);
  });
});
