// info 浏览器引擎选择适配层：把真实探测函数注入能力核心，供开窗入口按需调用
// info 仅做本地能力探测，不下载 WebKit、不发起网络请求

import {
  probeBrowserEngineCapabilities,
  type BrowserEngineCapabilitySnapshot,
  type BrowserEngineKind,
  type BrowserEngineProbeInputs,
  type BrowserEngineProbeResult,
} from './browserEngineCapabilityCore';
import {
  selectBrowserEngine,
  type BrowserEngineSelection,
} from './browserEngineSelectionCore';
import { detectDefaultBrowser } from './browserRelayBrowser';
import { isBrowserRelayExtensionInstalled } from './browserRelayCore';
import { probeWebkitHost } from './browserWebkitCore';
import {
  probeTernCapability,
  type TernCapability,
  type TernProbeInput,
} from './browserTernCore';
import { TernWireClient, type TernWireClientOptions } from './browserTernWireCore';

/** Chromium 探测：Electron 自带 Chromium，版本取自运行时 */
function probeChromium(): BrowserEngineProbeResult {
  const version = process.versions.chrome ?? '';
  if (!version) {
    return { available: false, reason: 'chromium-version-unavailable' };
  }
  return { available: true, version };
}

/** Edge 探测：系统默认浏览器为 Edge 且可执行文件存在时可用 */
async function probeEdge(): Promise<BrowserEngineProbeResult> {
  const info = await detectDefaultBrowser();
  if (info.kind !== 'edge') {
    return { available: false, reason: `default-browser-${info.kind}` };
  }
  if (!info.exePath) {
    return { available: false, reason: 'edge-executable-missing' };
  }
  return { available: true, executablePath: info.exePath };
}

/** WebKit 探测：仅当真实 ABKit 主机存在、可执行且能返回版本时可用 */
async function probeWebkit(): Promise<BrowserEngineProbeResult> {
  const availability = await probeWebkitHost();
  if (!availability.available) {
    return {
      available: false,
      reason: availability.detail ?? availability.failure ?? 'webkit-unavailable',
    };
  }
  return {
    available: true,
    ...(availability.version ? { version: availability.version } : {}),
    ...(availability.executablePath
      ? { executablePath: availability.executablePath }
      : {}),
  };
}

/** relay 探测：仅检查本地扩展安装状态，不启动中继 */
async function probeRelay(): Promise<BrowserEngineProbeResult> {
  const installed = await isBrowserRelayExtensionInstalled();
  if (!installed) {
    return { available: false, reason: 'relay-extension-not-installed' };
  }
  return { available: true };
}

/** 构造默认真实探测器集合 */
export function createDefaultBrowserEngineProbes(): BrowserEngineProbeInputs {
  return {
    probes: {
      chromium: probeChromium,
      edge: probeEdge,
      webkit: probeWebkit,
      relay: probeRelay,
    },
  };
}

/** 解析 Tern 可选能力：显式 API，不进入默认引擎集合与回退链 */
export async function resolveTernBrowserCapability(
  input?: TernProbeInput,
): Promise<TernCapability> {
  return probeTernCapability(input);
}

/** 选择解析入参 */
export interface ResolveBrowserEngineSelectionInput {
  /** 调用方请求的引擎 */
  requested: BrowserEngineKind;
  /** 是否允许显式回退（默认 false） */
  allowFallback?: boolean;
  /** 可选探测输入覆盖（缺省使用真实探测） */
  probeInputs?: BrowserEngineProbeInputs;
  /** 可选回退顺序覆盖 */
  fallbackOrder?: readonly BrowserEngineKind[];
}

/** 选择解析结果 */
export interface ResolveBrowserEngineSelectionResult {
  /** 能力快照 */
  capabilities: BrowserEngineCapabilitySnapshot;
  /** 选择结果 */
  selection: BrowserEngineSelection;
}

/** 探测真实能力并返回引擎选择结果 */
export async function resolveBrowserEngineSelection(
  input: ResolveBrowserEngineSelectionInput,
): Promise<ResolveBrowserEngineSelectionResult> {
  const capabilities = await probeBrowserEngineCapabilities(
    input.probeInputs ?? createDefaultBrowserEngineProbes(),
  );
  const selection = selectBrowserEngine({
    requested: input.requested,
    capabilities,
    allowFallback: input.allowFallback,
    ...(input.fallbackOrder ? { fallbackOrder: input.fallbackOrder } : {}),
  });
  return { capabilities, selection };
}

/** 开窗入口失败结果（结构兼容开窗结果，避免反向依赖） */
export interface EnsureEngineFailure {
  /** 固定为失败 */
  ok: false;
  /** 未新建窗口 */
  opened: false;
  /** 无可用 webview */
  hasWebview: false;
  /** 错误码 */
  error: string;
  /** 选中的引擎 */
  engine?: BrowserEngineKind;
  /** 用户可见说明 */
  engineExplanation?: string;
}

/** 开窗入口引擎门禁 */
export interface BrowserEnsureEngineGate {
  /** 阻止开窗时的失败结果 */
  failure?: EnsureEngineFailure;
  /** 把引擎信息写入开窗结果 */
  decorate<T extends object>(
    result: T,
  ): T & { engine?: BrowserEngineKind; engineExplanation?: string };
}

/** 开窗入口引擎门禁输入 */
export interface BrowserEnsureEngineGateInput {
  /** 调用方请求的引擎 */
  engine?: BrowserEngineKind;
  /** 是否允许显式回退 */
  allowFallback?: boolean;
  /** 可选探测输入覆盖 */
  probeInputs?: BrowserEngineProbeInputs;
  /** 可选回退顺序覆盖 */
  fallbackOrder?: readonly BrowserEngineKind[];
}

/** 打开开窗入口引擎门禁；未请求引擎时直接放行 */
export async function openBrowserEnsureEngineGate(
  input: BrowserEnsureEngineGateInput,
): Promise<BrowserEnsureEngineGate> {
  /** 未选中引擎时的直通装饰器 */
  const passthrough = <T extends object>(result: T): T => result;
  if (!input.engine) {
    return { decorate: passthrough };
  }
  const { selection } = await resolveBrowserEngineSelection({
    requested: input.engine,
    allowFallback: input.allowFallback,
    ...(input.probeInputs ? { probeInputs: input.probeInputs } : {}),
    ...(input.fallbackOrder ? { fallbackOrder: input.fallbackOrder } : {}),
  });
  if (!selection.selected) {
    return {
      failure: {
        ok: false,
        opened: false,
        hasWebview: false,
        error: `browser-engine-unavailable: ${selection.reason}`,
        engineExplanation: selection.explanation,
      },
      decorate: passthrough,
    };
  }
  if (selection.selected !== 'chromium') {
    return {
      failure: {
        ok: false,
        opened: false,
        hasWebview: false,
        error: `browser-engine-not-supported-by-ensure: ${selection.selected}`,
        engine: selection.selected,
        engineExplanation: selection.explanation,
      },
      decorate: passthrough,
    };
  }
  /** 已确认可用的开窗引擎 */
  const selectedEngine = selection.selected;
  return {
    decorate: <T extends object>(result: T) => ({
      ...result,
      engine: selectedEngine,
      ...(selection.explanation
        ? { engineExplanation: selection.explanation }
        : {}),
    }),
  };
}

/** Tern 线路解析结果：客户端构造后保持未连接 */
export interface TernWireResolution {
  /** Tern 能力快照 */
  capability: TernCapability;
  /** 未连接的线路客户端，仅在能力可用时存在 */
  client?: TernWireClient;
}

/** 显式解析 Tern 线路客户端；不可用时不建连、不改变默认引擎与回退 */
export async function resolveTernWireClient(
  input: TernProbeInput & Omit<TernWireClientOptions, 'socketPath'> = {},
): Promise<TernWireResolution> {
  /** 能力快照 */
  const capability = await probeTernCapability(input);
  /** 已探测到的套接字路径 */
  const { socketPath } = capability;
  if (!capability.available || !socketPath) {
    return { capability };
  }
  return {
    capability,
    client: new TernWireClient({
      socketPath,
      ...(input.connectTimeoutMs !== undefined ? { connectTimeoutMs: input.connectTimeoutMs } : {}),
      ...(input.requestTimeoutMs !== undefined ? { requestTimeoutMs: input.requestTimeoutMs } : {}),
      ...(input.maxFrameBytes !== undefined ? { maxFrameBytes: input.maxFrameBytes } : {}),
    }),
  };
}
