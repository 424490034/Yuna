/**
 * extOutputServiceOverride 测试：官方 mainThreadOutputService 调用面 → 实现行为。
 * 官方 ESM 模块以 mock 边界隔离（与同目录桥测试同范式），只测本仓编排逻辑。
 */

import { getIdeOutputLogStore, getOutputChannelBufferRegistry, resetOutputChannelRegistryForTest } from '../../../../../../agent-chat/src/utils/outputChannelRegistry';
import {
  bindOfficialOutputChannelRegistry,
  createExtOutputServiceOverride,
  getIdeOutputService,
  getOfficialOutputChannelRegistry,
  IdeOutputService,
  installIdeOutputService,
  markBuiltinOutputChannels,
  resetExtOutputServiceForTest,
} from '../../../../../../agent-chat/src/extensions/extOutputServiceOverride';
import { IDE_VIEW_ID_OUTPUT, registerIdeViewHostHandlers, unregisterIdeViewHostHandlers } from '../../../../../../agent-chat/src/utils/ideViewHostBridge';

/** 官方通道描述最小面（mock 载荷） */
interface MockDescriptor {
  /** 通道 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 是否日志型通道 */
  log: boolean;
  /** 内容源（扩展通道为日志文件 uri） */
  source?: { resource: { toString(): string } };
}

/** 官方通道注册表 mock 面（与 output.js OutputChannelRegistry 同面） */
interface MockRegistryFace {
  /** 注册通道并广播 */
  registerChannel(descriptor: MockDescriptor): void;
  /** 取通道描述 */
  getChannel(id: string): MockDescriptor | undefined;
  /** 全部通道描述 */
  getChannels(): MockDescriptor[];
  /** 移除通道并广播 */
  removeChannel(id: string): void;
  /** 订阅注册事件 */
  onDidRegisterChannel(listener: (id: string) => void): { dispose(): void };
  /** 订阅移除事件 */
  onDidRemoveChannel(listener: (descriptor: MockDescriptor) => void): { dispose(): void };
  /** 清空注册表（用例隔离） */
  reset(): void;
}

/** 官方 ESM 边界 mock：事件工具（惰性构造的轻量 Emitter） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/event', () => {
  class MockEmitter {
    listeners: Array<(e: unknown) => void> = [];
    event = (listener: (e: unknown) => void) => {
      this.listeners.push(listener);
      return {
        dispose: () => {
          this.listeners = this.listeners.filter((item) => item !== listener);
        },
      };
    };
    fire(e: unknown) {
      this.listeners.forEach((listener) => listener(e));
    }
    dispose() {
      this.listeners = [];
    }
  }
  return { Emitter: MockEmitter, Event: { None: { dispose: () => undefined } } };
});

/** 官方 ESM 边界 mock：URI 直通（路径串即资源标识） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
  URI: {
    parse: (value: string) => ({ toString: () => value }),
  },
}));

/** 官方 ESM 边界 mock：注册表（动态绑定目标） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/registry/common/platform', () => {
  class MockChannelRegistry {
    channels = new Map<string, MockDescriptor>();
    registerListeners: Array<(id: string) => void> = [];
    removeListeners: Array<(descriptor: MockDescriptor) => void> = [];
    registerChannel(descriptor: MockDescriptor) {
      if (!this.channels.has(descriptor.id)) {
        this.channels.set(descriptor.id, descriptor);
        this.registerListeners.forEach((listener) => listener(descriptor.id));
      }
    }
    getChannel(id: string) {
      return this.channels.get(id);
    }
    getChannels() {
      return [...this.channels.values()];
    }
    removeChannel(id: string) {
      const descriptor = this.channels.get(id);
      if (descriptor) {
        this.channels.delete(id);
        this.removeListeners.forEach((listener) => listener(descriptor));
      }
    }
    onDidRegisterChannel(listener: (id: string) => void) {
      this.registerListeners.push(listener);
      return { dispose: () => undefined };
    }
    onDidRemoveChannel(listener: (descriptor: MockDescriptor) => void) {
      this.removeListeners.push(listener);
      return { dispose: () => undefined };
    }
    reset() {
      this.channels.clear();
    }
  }
  const registry = new MockChannelRegistry();
  (globalThis as Record<string, unknown>).__mockOutputChannelRegistry = registry;
  return { Registry: { as: () => registry } };
});

/** 官方 ESM 边界 mock：输出模块常量（动态绑定目标） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/output/common/output', () => ({
  Extensions: { OutputChannels: 'workbench.contributions.outputChannels' },
}));

/** 取 mock 官方注册表（jest.mock 工厂经 globalThis 装配，规避提升期 TDZ） */
function getMockRegistry(): MockRegistryFace {
  return (globalThis as Record<string, unknown>).__mockOutputChannelRegistry as MockRegistryFace;
}

/** 扩展通道描述（$register 载荷；资源键为日志文件 uri） */
const EXTENSION_DESCRIPTOR: MockDescriptor = {
  id: 'extension-output-pub.ext-#1-Demo',
  label: 'Demo',
  log: false,
  source: { resource: { toString: () => 'log:///demo.log' } },
};

/** 通道缓冲文本读取（面板同口径） */
function readBufferText(channelId: string): string {
  return getOutputChannelBufferRegistry().getChannelBuffer(channelId)?.getValue() ?? '';
}

describe('extOutputServiceOverride', () => {
  /** 视图宿主调用记录 */
  let hostCalls: string[];

  beforeEach(async () => {
    resetExtOutputServiceForTest();
    resetOutputChannelRegistryForTest();
    hostCalls = [];
    registerIdeViewHostHandlers({
      isViewVisible: (viewId) => hostCalls.includes(`visible:${viewId}`),
      focusView: (viewId) => hostCalls.push(`focus:${viewId}`),
      closeView: (viewId) => hostCalls.push(`close:${viewId}`),
    });
    installIdeOutputService();
    await bindOfficialOutputChannelRegistry();
    getMockRegistry().reset();
  });

  afterEach(() => {
    unregisterIdeViewHostHandlers();
    resetExtOutputServiceForTest();
    resetOutputChannelRegistryForTest();
  });

  it('$register 后通道可查询、进入描述列表并广播注册事件', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    const registered: string[] = [];
    service.onDidRegisterChannel((id) => registered.push(id));
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    expect(service.getChannel(EXTENSION_DESCRIPTOR.id)?.label).toBe('Demo');
    expect(service.getChannelDescriptors().map((item) => item.id)).toContain(EXTENSION_DESCRIPTOR.id);
    expect(service.isChannelRegistered(EXTENSION_DESCRIPTOR.id)).toBe(true);
    expect(service.getChannelId(EXTENSION_DESCRIPTOR.id)).toBe(EXTENSION_DESCRIPTOR.id);
    expect(registered).toContain(EXTENSION_DESCRIPTOR.id);
    expect(getOfficialOutputChannelRegistry()).toBe(getMockRegistry());
  });

  it('绑定前已注册的通道在绑定时回填（$register 早于装配）', async () => {
    resetExtOutputServiceForTest();
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    installIdeOutputService();
    await bindOfficialOutputChannelRegistry();
    expect(getIdeOutputService()?.isChannelRegistered(EXTENSION_DESCRIPTOR.id)).toBe(true);
  });

  it('$update(Append) 增量拉取日志文本，重复调用不重复追加', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    const channel = service.getChannel(EXTENSION_DESCRIPTOR.id);
    getIdeOutputLogStore().append('log:///demo.log', 'a\n');
    channel?.update(1);
    expect(readBufferText(EXTENSION_DESCRIPTOR.id)).toBe('a\n');
    getIdeOutputLogStore().append('log:///demo.log', 'b\n');
    channel?.update(1);
    channel?.update(1);
    expect(readBufferText(EXTENSION_DESCRIPTOR.id)).toBe('a\nb\n');
  });

  it('$update(Replace, till) 以 till 之后内容整体替换通道', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    const channel = service.getChannel(EXTENSION_DESCRIPTOR.id);
    const store = getIdeOutputLogStore();
    store.append('log:///demo.log', 'a\n');
    store.append('log:///demo.log', 'b\n');
    store.append('log:///demo.log', 'c\n');
    channel?.update(2, 4);
    expect(readBufferText(EXTENSION_DESCRIPTOR.id)).toBe('c\n');
  });

  it('$update(Clear, till) 清空通道并从 till 之后继续累积', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    const channel = service.getChannel(EXTENSION_DESCRIPTOR.id);
    const store = getIdeOutputLogStore();
    store.append('log:///demo.log', 'a\n');
    store.append('log:///demo.log', 'b\n');
    channel?.update(1);
    // 官方 clear 的 till 为清空前累计字节数（此处 4）
    channel?.update(3, 4);
    expect(readBufferText(EXTENSION_DESCRIPTOR.id)).toBe('');
    store.append('log:///demo.log', 'd\n');
    channel?.update(1);
    expect(readBufferText(EXTENSION_DESCRIPTOR.id)).toBe('d\n');
  });

  it('$reveal → showChannel 激活通道并在视图不可见时聚焦输出视图', async () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    const activeIds: string[] = [];
    service.onActiveOutputChannel((id) => activeIds.push(id));
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    await service.showChannel(EXTENSION_DESCRIPTOR.id, true);
    expect(service.getActiveChannel()?.id).toBe(EXTENSION_DESCRIPTOR.id);
    expect(service.activeChannel?.id).toBe(EXTENSION_DESCRIPTOR.id);
    expect(service.getLastRevealPreserveFocus()).toBe(true);
    expect(activeIds).toEqual([EXTENSION_DESCRIPTOR.id]);
    expect(hostCalls).toContain(`focus:${IDE_VIEW_ID_OUTPUT}`);
  });

  it('视图已可见时 showChannel 不重复聚焦', async () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    hostCalls.push(`visible:${IDE_VIEW_ID_OUTPUT}`);
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    await service.showChannel(EXTENSION_DESCRIPTOR.id);
    expect(hostCalls).not.toContain(`focus:${IDE_VIEW_ID_OUTPUT}`);
    expect(service.getLastRevealPreserveFocus()).toBe(false);
  });

  it('$close 语义：活动通道可见时 hideChannel 关闭输出视图', async () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    await service.showChannel(EXTENSION_DESCRIPTOR.id);
    hostCalls.push(`visible:${IDE_VIEW_ID_OUTPUT}`);
    service.hideChannel(EXTENSION_DESCRIPTOR.id);
    expect(hostCalls).toContain(`close:${IDE_VIEW_ID_OUTPUT}`);
  });

  it('$dispose 后扩展通道从描述列表移除并广播注销事件', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    const unregistered: string[] = [];
    service.onDidUnregisterChannel((id) => unregistered.push(id));
    getMockRegistry().registerChannel(EXTENSION_DESCRIPTOR);
    service.getChannel(EXTENSION_DESCRIPTOR.id)?.dispose();
    expect(service.getChannel(EXTENSION_DESCRIPTOR.id)).toBeUndefined();
    expect(service.isChannelRegistered(EXTENSION_DESCRIPTOR.id)).toBe(false);
    expect(unregistered).toEqual([EXTENSION_DESCRIPTOR.id]);
    expect(getMockRegistry().getChannel(EXTENSION_DESCRIPTOR.id)).toBeUndefined();
  });

  it('内置通道常驻：dispose 不移除已登记的内置 id', () => {
    const service = createExtOutputServiceOverride().outputService as IdeOutputService;
    // 内置 id 登记由 extOutputChannels 装配阶段注入；此处按同一入口登记
    markBuiltinOutputChannels(['yuna.git']);
    getOutputChannelBufferRegistry().registerChannel({ id: 'yuna.git', label: 'Git', log: false });
    service.getChannel('yuna.git')?.dispose();
    expect(service.isChannelRegistered('yuna.git')).toBe(true);
  });

  it('单例装配幂等：重复生成覆盖片段返回同一实例', () => {
    const first = createExtOutputServiceOverride().outputService;
    const second = createExtOutputServiceOverride().outputService;
    expect(first).toBe(second);
    expect(getIdeOutputService()).toBe(first);
  });
});
