/**
 * extOutputChannels — Output 官方通道流（日志捕获 + 内置通道 + 控制台双写）。
 *
 * 数据面（官方 37.3.3 语义）：扩展 append 文本经 ExtHostOutputChannel → MainThreadLogger
 * 落到主线程 ILoggerService；集成层原为 NullLoggerService（内容被丢弃），故此处包装
 * loggerService 的 createLogger/getLogger，把同一文本同时写入输出内容源，
 * 再由 extOutputServiceOverride 的通道按官方 update(mode, till) 增量读取。
 *
 * 该包装在安装时动态导入宿主模块（避免模块顶层加载宿主 ESM 依赖），
 * 且不改动 loggerService 的服务标识，宿主日志行为保持原样。
 */

import type { ILogger, ILoggerOptions } from '@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log';
import type { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri';
import {
  createExtOutputServiceOverride,
  getIdeOutputService,
  installIdeOutputService,
  markBuiltinOutputChannels,
  type IdeOutputService,
} from './extOutputServiceOverride';
import {
  extensionChannelId,
  getIdeOutputLogStore,
  getOutputChannelBufferRegistry,
  type YunaOutputChannelDescriptor,
} from '../utils/outputChannelRegistry';

/** 扩展宿主控制台前缀（官方 MainThreadConsole 转发到渲染控制台的固定前缀） */
const EXT_HOST_CONSOLE_PREFIX = '[Extension Host]';

/** 扩展宿主日志通道 id（IDE 控制台双写落点） */
const EXT_HOST_CHANNEL_ID = 'yuna.extHost';

/** IDE 内置通道（git / tsserver / 扩展宿主日志；注册序即面板下拉序） */
export const BUILTIN_OUTPUT_CHANNELS: readonly YunaOutputChannelDescriptor[] = [
  { id: 'yuna.git', label: 'Git', log: false },
  { id: 'yuna.tsserver', label: 'TypeScript', log: false },
  { id: EXT_HOST_CHANNEL_ID, label: 'Extension Host', log: false },
];

/** 注册内置通道（幂等；须在输出服务装配之后调用，注册事件驱动建通道） */
export function registerBuiltinOutputChannels(): void {
  markBuiltinOutputChannels(BUILTIN_OUTPUT_CHANNELS.map((channel) => channel.id));
  const registry = getOutputChannelBufferRegistry();
  for (const channel of BUILTIN_OUTPUT_CHANNELS) {
    registry.registerChannel({ id: channel.id, label: channel.label, log: channel.log });
  }
}

/** 日志服务最小面（包装 createLogger / getLogger 所需子集） */
interface CapturableLoggerService {
  /** 建立日志器 */
  createLogger(idOrResource: string | URI, options?: ILoggerOptions): ILogger;
  /** 按资源取日志器 */
  getLogger(idOrResource: string | URI): ILogger | undefined;
}

/** 日志捕获是否已安装（幂等） */
let logCaptureInstalled = false;

/** 日志器包装：文本写入输出内容源，其余行为透传给官方日志器 */
function wrapOutputLogger(logger: ILogger, resourceKey: string): ILogger {
  /** 捕获一条文本（官方日志器并行写入，保持原有日志行为） */
  const capture = (message: string): void => {
    getIdeOutputLogStore().append(resourceKey, message);
  };
  return {
    onDidChangeLogLevel: logger.onDidChangeLogLevel,
    getLevel: () => logger.getLevel(),
    setLevel: (level) => logger.setLevel(level),
    trace: (message: string) => {
      capture(message);
      logger.trace(message);
    },
    debug: (message: string) => {
      capture(message);
      logger.debug(message);
    },
    info: (message: string) => {
      capture(message);
      logger.info(message);
    },
    warn: (message: string) => {
      capture(message);
      logger.warn(message);
    },
    error: (message: string | Error) => {
      capture(typeof message === 'string' ? message : message.message);
      logger.error(message);
    },
    flush: () => logger.flush(),
    dispose: () => logger.dispose(),
  };
}

/** 扩展日志通道（log: true）登记进输出服务（官方 OutputService 相同语义） */
function registerLogChannel(resource: URI, options?: ILoggerOptions): void {
  const extensionId = options?.extensionId;
  if (!extensionId || options.hidden || !options.id) {
    return;
  }
  getIdeOutputService()?.registerChannelDescriptor({
    id: options.id,
    label: options.name ?? options.id,
    log: true,
    source: { resource },
    extensionId,
  });
}

/**
 * 安装输出日志捕获：包装官方 loggerService 的 createLogger/getLogger，
 * 使扩展通道文本同时落入输出内容源。幂等；宿主无 loggerService 时静默降级。
 */
export async function installOutputLogCapture(): Promise<void> {
  if (logCaptureInstalled) {
    return;
  }
  logCaptureInstalled = true;
  try {
    const [{ getService }, { ILoggerService }] = await Promise.all([
      import('@codingame/monaco-vscode-api'),
      import('@codingame/monaco-vscode-api/vscode/vs/platform/log/common/log.service'),
    ]);
    const loggerService = (await getService(ILoggerService)) as unknown as CapturableLoggerService;
    /** 资源键 → 包装日志器（官方 getLogger 返回包装实例，$log 才能被捕获） */
    const wrappedLoggers = new Map<string, ILogger>();
    const createLogger = loggerService.createLogger.bind(loggerService);
    const getLogger = loggerService.getLogger.bind(loggerService);
    loggerService.createLogger = (idOrResource: string | URI, options?: ILoggerOptions) => {
      const logger = createLogger(idOrResource, options);
      const resourceKey = idOrResource.toString();
      const wrapper = wrapOutputLogger(logger, resourceKey);
      wrappedLoggers.set(resourceKey, wrapper);
      if (typeof idOrResource !== 'string') {
        registerLogChannel(idOrResource, options);
      }
      return wrapper;
    };
    loggerService.getLogger = (idOrResource: string | URI) =>
      wrappedLoggers.get(idOrResource.toString()) ?? getLogger(idOrResource);
  } catch {
    // 测试或极简宿主无日志服务：不捕获文本（通道仍可由全局桥写入）
    logCaptureInstalled = false;
  }
}

/** 取日志捕获是否已安装（自检用） */
export function isOutputLogCaptureInstalled(): boolean {
  return logCaptureInstalled;
}

/** 扩展通道登记（全局桥落点：为扩展分配官方命名并返回写入口） */
export function registerExtensionOutputChannel(
  extensionId: string,
  label: string,
): { id: string; append(value: string): void; appendLine(value: string): void; clear(): void } {
  const service = installIdeOutputService();
  const id = extensionChannelId(extensionId, label);
  service.registerChannelDescriptor({ id, label, log: false });
  const buffer = getOutputChannelBufferRegistry().getChannelBuffer(id);
  return {
    id,
    append: (value) => buffer?.append(value),
    appendLine: (value) => buffer?.appendLine(value),
    clear: () => buffer?.clear(),
  };
}

/** consoleForward 双写：IDE 控制台日志同步写入扩展宿主通道 */
export function forwardConsoleToOutputChannel(level: 'info' | 'warn' | 'error', args: unknown[]): void {
  // 引导早期即可能写通道：内置通道尚未注册时先补注册，保证首条日志也可回显
  registerBuiltinOutputChannels();
  const buffer = getOutputChannelBufferRegistry().getChannelBuffer(EXT_HOST_CHANNEL_ID);
  if (!buffer) {
    return;
  }
  const line = args
    .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
    .join(' ');
  buffer.appendLine(`[${level}] ${line}`);
}

/** 控制台转发是否已安装（避免重复包装 console） */
let consoleForwardInstalled = false;

/**
 * 安装控制台转发：把扩展宿主控制台输出（官方 MainThreadConsole 以「[Extension Host]」前缀
 * 写入渲染控制台）双写进 Output 的扩展宿主通道；幂等，非扩展宿主来源不进入通道。
 */
export function installConsoleForwardToOutputChannel(): void {
  if (consoleForwardInstalled || typeof console === 'undefined') {
    return;
  }
  // 测试环境不包装全局控制台：避免跨用例污染输出与断言
  if ((globalThis as { jest?: unknown }).jest) {
    return;
  }
  consoleForwardInstalled = true;
  // 需包装的控制台方法（与官方 extHostConsoleForwarder 覆盖集合一致）
  const methods: Array<'log' | 'info' | 'warn' | 'error' | 'debug'> = ['log', 'info', 'warn', 'error', 'debug'];
  for (const method of methods) {
    const original = console[method];
    if (typeof original !== 'function') {
      continue;
    }
    // 包装后先判定来源前缀，再原样输出到 IDE 控制台
    console[method] = (...args: unknown[]) => {
      const first = args[0];
      if (typeof first === 'string' && first.startsWith(EXT_HOST_CONSOLE_PREFIX)) {
        const level = method === 'error' ? 'error' : method === 'warn' ? 'warn' : 'info';
        forwardConsoleToOutputChannel(level, args);
      }
      original.apply(console, args);
    };
  }
}

/** 全局桥挂载名（扩展侧可经 window.__yunaExtOutput 直接登记通道） */
const EXT_OUTPUT_BRIDGE_GLOBAL = '__yunaExtOutput';

/** 挂载全局扩展输出桥（无扩展宿主通信面时的兜底入口） */
function mountExtOutputBridge(service: IdeOutputService): void {
  (globalThis as Record<string, unknown>)[EXT_OUTPUT_BRIDGE_GLOBAL] = {
    createChannel: registerExtensionOutputChannel,
    forwardConsole: forwardConsoleToOutputChannel,
    isInstalled: () => Boolean(service),
  };
}

/**
 * 输出域 initialize 覆盖片段（集成阶段在服务集合冻结前展开进 overrides）。
 * 同时完成：输出服务装配、内置通道注册、扩展宿主控制台双写、日志捕获与全局桥挂载。
 */
export function getOutputServiceOverride(): Record<string, unknown> {
  const service = installIdeOutputService();
  registerBuiltinOutputChannels();
  installConsoleForwardToOutputChannel();
  mountExtOutputBridge(service);
  void installOutputLogCapture();
  return createExtOutputServiceOverride();
}

/** 测试与重载场景复位（生产不调用） */
export function resetExtOutputChannelsForTest(): void {
  consoleForwardInstalled = false;
  logCaptureInstalled = false;
  delete (globalThis as Record<string, unknown>)[EXT_OUTPUT_BRIDGE_GLOBAL];
}
