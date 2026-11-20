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
  ensureWebkitInstalled,
  type WebkitEnsureInstallResult,
} from './browserWebkitEnsureInstallCore';
import type {
  BrowserEnsureEngineGate,
  BrowserEnsureEngineGateInput,
  EnsureEngineFailure,
} from './browserEnsureEngineGateTypes';
import {
  probeTernCapability,
  type TernCapability,
  type TernProbeInput,
} from './browserTernCore';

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

/** 构造固定引擎的成功装饰器 */
function engineDecorator(
  engine: BrowserEngineKind,
  explanation?: string,
): BrowserEnsureEngineGate['decorate'] {
  return <T extends object>(result: T) => ({
    ...result,
    engine,
    ...(explanation ? { engineExplanation: explanation } : {}),
  });
}

/** 把 WebKit 安装结果转换为显式开窗失败 */
function webkitInstallFailure(
  result: WebkitEnsureInstallResult,
): EnsureEngineFailure {
  return {
    ok: false,
    opened: false,
    hasWebview: false,
    error: `browser-engine-install-${result.status}: ${result.detail ?? 'webkit install did not complete'}`,
    engine: 'webkit',
    engineExplanation: `requested engine webkit is not available; install ${result.status}.`,
  };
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
  /** WebKit 安装钩子仅在显式请求 webkit 且调用方提供时生效 */
  const webkitInstall = input.engine === 'webkit' ? input.webkitInstall : undefined;
  if (webkitInstall) {
    /** 安装或更新后的 WebKit 状态 */
    const installed = await ensureWebkitInstalled(webkitInstall);
    if (installed.ok) {
      return {
        decorate: engineDecorator(
          'webkit',
          `requested engine webkit is available after ${installed.status}.`,
        ),
      };
    }
    return { failure: webkitInstallFailure(installed), decorate: passthrough };
  }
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
  return { decorate: engineDecorator(selectedEngine, selection.explanation) };
}

export type {
  BrowserEnsureEngineGate,
  BrowserEnsureEngineGateInput,
  EnsureEngineFailure,
} from './browserEnsureEngineGateTypes';
export {
  resolveTernBrowserApi,
  resolveTernWireClient,
} from './browserTernAdapter';
export type {
  TernBrowserApiInput,
  TernBrowserApiResolution,
  TernWireResolution,
} from './browserTernAdapter';
