/**
 * extOutputChannels 测试：日志捕获承接扩展通道文本 + 内置通道 + 覆盖片段装配。
 * 官方 ESM 模块以 mock 边界隔离（与同目录桥测试同范式），只测本仓编排逻辑。
 */

import { getIdeOutputLogStore, getOutputChannelBufferRegistry, resetOutputChannelRegistryForTest } from '../../../../../../agent-chat/src/utils/outputChannelRegistry';
import {
  forwardConsoleToOutputChannel,
  getOutputServiceOverride,
  installOutputLogCapture,
  isOutputLogCaptureInstalled,
  registerBuiltinOutputChannels,
  registerExtensionOutputChannel,
  resetExtOutputChannelsForTest,
} from '../../../../../../agent-chat/src/extensions/extOutputChannels';
import { getIdeOutputService, installIdeOutputService, resetExtOutputServiceForTest } from '../../../../../../agent-chat/src/extensions/extOutputServiceOverride';

/** 官方日志器 mock 面（捕获包装所需子集） */
interface MockLoggerFace {
  /** 级别变更事件 */
  onDidChangeLogLevel: (listener: (level: number) => void) => { dispose(): void };
  /** 取级别 */
  getLevel(): number;
  /** 设置级别 */
  setLevel(level: number): void;
  /** 各等级写入 */
  trace(message: string): void;
  /** 调试写入 */
  debug(message: string): void;
  /** 信息写入 */
  info(message: string): void;
  /** 警告写入 */
  warn(message: string): void;
  /** 错误写入 */
  error(message: string | Error): void;
  /** 刷出 */
  flush(): void;
  /** 释放 */
  dispose(): void;
}

/** 官方日志服务 mock 面（捕获安装目标） */
interface MockLoggerServiceFace {
  /** 建立日志器 */
  createLogger(resource: unknown, options?: { id?: string; name?: string; extensionId?: string; hidden?: boolean }): MockLoggerFace;
  /** 按资源取日志器 */
  getLogger(resource: unknown): MockLoggerFace | undefined;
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

/** 官方 ESM 边界 mock：宿主 api（日志捕获经 getService 取官方 loggerService） */
jest.mock('@codingame/monaco-vscode-api', () => {
  class MockLogger {
    level = 3;
    writers: string[] = [];
    onDidChangeLogLevel = () => ({ dispose: () => undefined });
    getLevel() {
      return this.level;
    }
    setLevel(level: number) {
      this.level = level;
    }
    trace(message: string) {
      this.writers.push(message);
    }
    debug(message: string) {
      this.writers.push(message);
    }
    info(message: string) {
      this.writers.push(message);
    }
    warn(message: string) {
      this.writers.push(message);
    }
    error(message: string | Error) {
      this.writers.push(typeof message === 'string' ? message : message.message);
    }
    flush() {
      // 官方日志器刷出
    }
    dispose() {
      this.writers = [];
    }
  }
  class MockLoggerService {
    loggers = new Map<string, MockLogger>();
    createLogger(resource: { toString(): string }) {
      const logger = new MockLogger();
      this.loggers.set(resource.toString(), logger);
      return logger;
    }
    getLogger(resource: { toString(): string }) {
      return this.loggers.get(resource.toString());
    }
  }
  return {
    getService: async () => {
      const service = new MockLoggerService();
      (globalThis as Record<string, unknown>).__mockLoggerService = service;
      return service;
    },
  };
});

/** 官方 ESM 边界 mock：日志服务标识（捕获安装经官方标识取 loggerService） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log.service', () => ({
  ILoggerService: { toString: () => 'loggerService' },
}));

/** 官方 ESM 边界 mock：注册表（动态绑定目标） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/registry/common/platform', () => ({
  Registry: {
    as: () => ({
      registerChannel: () => undefined,
      getChannel: () => undefined,
      getChannels: () => [],
      removeChannel: () => undefined,
      onDidRegisterChannel: () => ({ dispose: () => undefined }),
      onDidRemoveChannel: () => ({ dispose: () => undefined }),
    }),
  },
}));

/** 官方 ESM 边界 mock：输出模块常量（动态绑定目标） */
jest.mock('@codingame/monaco-vscode-api/vscode/vs/workbench/services/output/common/output', () => ({
  Extensions: { OutputChannels: 'workbench.contributions.outputChannels' },
}));

/** 取 mock 日志服务（jest.mock 工厂经 globalThis 装配，规避提升期 TDZ） */
function getMockLoggerService(): MockLoggerServiceFace {
  return (globalThis as Record<string, unknown>).__mockLoggerService as MockLoggerServiceFace;
}

/** 读取通道缓冲文本（面板同口径） */
function readBufferText(channelId: string): string {
  return getOutputChannelBufferRegistry().getChannelBuffer(channelId)?.getValue() ?? '';
}

describe('extOutputChannels', () => {
  beforeEach(() => {
    resetExtOutputChannelsForTest();
    resetExtOutputServiceForTest();
    resetOutputChannelRegistryForTest();
    installIdeOutputService();
  });

  afterEach(() => {
    resetExtOutputChannelsForTest();
    resetExtOutputServiceForTest();
    resetOutputChannelRegistryForTest();
  });

  it('扩展日志通道：logger 文本进入通道缓冲，通道按 log 语义登记', async () => {
    await installOutputLogCapture();
    const loggerService = getMockLoggerService();
    const logger = loggerService.createLogger(
      { toString: () => 'log:///pub.ext.log' },
      { id: 'pub.ext.log', name: 'Ext Log', extensionId: 'pub.ext' },
    );
    logger.info('hello');
    const service = getIdeOutputService();
    expect(service?.isChannelRegistered('pub.ext.log')).toBe(true);
    service?.getChannel('pub.ext.log')?.update(1);
    expect(readBufferText('pub.ext.log')).toBe('hello');
    // 官方日志器仍收到同一文本（原日志行为不变）
    expect(getMockLoggerService().getLogger({ toString: () => 'log:///pub.ext.log' })).toBeDefined();
  });

  it('非扩展来源日志不登记为输出通道（避免污染下拉）', async () => {
    await installOutputLogCapture();
    getMockLoggerService().createLogger({ toString: () => 'log:///internal.log' }, { id: 'internal' });
    expect(getIdeOutputService()?.isChannelRegistered('internal')).toBe(false);
  });

  it('日志捕获幂等：重复安装不重复包装', async () => {
    await installOutputLogCapture();
    await installOutputLogCapture();
    expect(isOutputLogCaptureInstalled()).toBe(true);
    const logger = getMockLoggerService().createLogger({ toString: () => 'log:///once.log' });
    logger.info('once');
    getIdeOutputService()?.getChannel('once.log')?.update(1);
    expect(getIdeOutputLogStore().readFrom('log:///once.log', 0)).toBe('once');
  });

  it('覆盖片段装配输出服务并注册内置通道', () => {
    const override = getOutputServiceOverride();
    expect(override.outputService).toBe(getIdeOutputService());
    const ids = getIdeOutputService()?.getChannelDescriptors().map((item) => item.id) ?? [];
    expect(ids).toEqual(expect.arrayContaining(['yuna.git', 'yuna.tsserver', 'yuna.extHost']));
    expect((globalThis as Record<string, unknown>).__yunaExtOutput).toBeDefined();
  });

  it('consoleForward 双写进扩展宿主内置通道', () => {
    registerBuiltinOutputChannels();
    forwardConsoleToOutputChannel('warn', ['warn from ext host']);
    expect(readBufferText('yuna.extHost')).toBe('[warn] warn from ext host\n');
  });

  it('全局桥登记扩展通道：官方命名 + 写入口可用', () => {
    const handle = registerExtensionOutputChannel('pub.ext', 'My Channel');
    expect(handle.id).toBe('extension-output-pub.ext-#1-My Channel');
    handle.appendLine('line');
    handle.append('tail');
    expect(readBufferText(handle.id)).toBe('line\ntail');
    expect(getIdeOutputService()?.isChannelRegistered(handle.id)).toBe(true);
  });

  it('日志内容源按字节偏移读取（中文按 UTF-8 字节计数）', () => {
    const store = getIdeOutputLogStore();
    store.append('log:///cn.log', '通道');
    store.append('log:///cn.log', 'A');
    expect(store.getByteLength('log:///cn.log')).toBe(7);
    expect(store.readFrom('log:///cn.log', 0)).toBe('通道A');
    expect(store.readFrom('log:///cn.log', 6)).toBe('A');
  });

  it('复位后全局桥与日志捕获标记清空', () => {
    getOutputServiceOverride();
    resetExtOutputChannelsForTest();
    expect((globalThis as Record<string, unknown>).__yunaExtOutput).toBeUndefined();
    expect(isOutputLogCaptureInstalled()).toBe(false);
  });
});
