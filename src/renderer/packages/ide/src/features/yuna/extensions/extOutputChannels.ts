/**
 * extOutputChannels — Output 服务桥（扩展 createOutputChannel 落点 + IDE 内置通道）。
 *
 * 官方语义（mainThreadOutputService.ts）：
 * - 扩展通道命名：`extension-output-<extensionId>-#<counter>-<label>`；
 * - MainThreadOutputService.$register → registry.registerChannel + $update → channel.update；
 * - 37.3.3 官方包未打包 output contribution（MainThreadOutputService 实现缺失），
 *   故此处提供等价桥：渲染层注册表承接扩展输出，Output 面板直读注册表缓冲。
 */

import { getOutputChannelBufferRegistry, extensionChannelId } from '../utils/outputChannelRegistry';

/** Output 服务桥的单例标记 */
let installed = false;

/** 控制台转发是否已安装（避免重复包装 console） */
let consoleForwardInstalled = false;

/** 扩展宿主控制台前缀（官方 MainThreadConsole 转发到渲染控制台的固定前缀） */
const EXT_HOST_CONSOLE_PREFIX = '[Extension Host]';

/** 内置通道描述（IDE 内部日志；官方内置通道语义） */
interface BuiltinChannelSpec {
  /** 通道 id */
  id: string;
  /** 展示名 */
  label: string;
}

/** IDE 内置通道（git / tsserver 日志等，注册序即下拉序） */
const BUILTIN_CHANNELS: readonly BuiltinChannelSpec[] = [
  { id: 'yuna.git', label: 'Git' },
  { id: 'yuna.tsserver', label: 'TypeScript' },
  { id: 'yuna.extHost', label: 'Extension Host' },
];

/** 注册内置通道（幂等） */
export function registerBuiltinOutputChannels(): void {
  const registry = getOutputChannelBufferRegistry();
  for (const spec of BUILTIN_CHANNELS) {
    registry.registerChannel({ id: spec.id, label: spec.label, log: false });
  }
}

/**
 * 扩展通道登记：为扩展分配官方命名的通道并返回缓冲句柄。
 * 集成阶段经 extHostEntry 的 override 挂载为 createOutputChannel 落点。
 */
export function registerExtensionOutputChannel(
  extensionId: string,
  label: string,
): { id: string; append(value: string): void; appendLine(value: string): void; clear(): void } {
  const registry = getOutputChannelBufferRegistry();
  const id = extensionChannelId(extensionId, label);
  registry.registerChannel({ id, label, log: false });
  const buffer = registry.getChannelBuffer(id);
  return {
    id,
    append: (value) => buffer?.append(value),
    appendLine: (value) => buffer?.appendLine(value),
    clear: () => buffer?.clear(),
  };
}

/** consoleForward 双写：IDE 控制台日志同步写入扩展宿主通道 */
export function forwardConsoleToOutputChannel(level: 'info' | 'warn' | 'error', args: unknown[]): void {
  const registry = getOutputChannelBufferRegistry();
  // 引导早期即可能写通道：内置通道尚未注册时先补注册，保证首条日志也可回显
  if (!registry.getChannelBuffer('yuna.extHost')) {
    registerBuiltinOutputChannels();
  }
  const buffer = registry.getChannelBuffer('yuna.extHost');
  if (!buffer) {
    return;
  }
  const line = args
    .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
    .join(' ');
  buffer.appendLine(`[${level}] ${line}`);
}

/**
 * 安装控制台转发：把扩展宿主控制台输出（官方 MainThreadConsole 以
 * 「[Extension Host]」前缀写入渲染控制台）双写进 Output 的内置扩展宿主通道。
 * 幂等；控制台非扩展宿主来源的日志不进入通道，避免污染。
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

/** 运行时输出桥句柄（供扩展侧经全局对象登记通道，扩展 API 面落点） */
interface ExtOutputBridge {
  /** 创建扩展输出通道（写入本地注册表，Output 面板可见） */
  createChannel: typeof registerExtensionOutputChannel;
  /** 转发控制台日志到扩展宿主通道 */
  forwardConsole: typeof forwardConsoleToOutputChannel;
  /** 桥是否已安装 */
  isInstalled: () => boolean;
}

/** 全局桥挂载名（扩展桥可经 window.__yunaExtOutput 取用） */
const EXT_OUTPUT_BRIDGE_GLOBAL = '__yunaExtOutput';

/**
 * getOutputServiceOverride 配置片段（挂载接线用）。
 *
 * 37.3.3 官方包无 output contribution，无法直接复用官方 override；
 * 返回的配置承载「官方 IOutputService 标识 → 本地最小实现」映射，
 * 集成阶段由 extHostEntry 展开进 initialize() 服务集合（见行为对照报告协调请求）。
 */
export function getOutputServiceOverride(): Record<string, unknown> {
  installed = true;
  registerBuiltinOutputChannels();
  installConsoleForwardToOutputChannel();
  const bridge: ExtOutputBridge = {
    createChannel: registerExtensionOutputChannel,
    forwardConsole: forwardConsoleToOutputChannel,
    isInstalled: () => installed,
  };
  // 扩展 API 面落点：全局桥供扩展侧登记通道（无官方 output contribution 时的等价通道）
  (globalThis as Record<string, unknown>)[EXT_OUTPUT_BRIDGE_GLOBAL] = bridge;
  return {
    __yunaOutputBridge: bridge,
  };
}

/** 测试与重载场景复位（生产不调用） */
export function resetExtOutputChannelsForTest(): void {
  installed = false;
}
