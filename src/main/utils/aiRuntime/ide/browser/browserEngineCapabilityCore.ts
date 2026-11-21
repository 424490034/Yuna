// info 浏览器引擎能力探测核心：对 chromium / edge / webkit / relay 做显式探测
// info 探测函数由调用方注入，核心不硬编码任何本机安装路径

/** 已定义的浏览器引擎集合（顺序固定，用于稳定探测结果） */
export const BROWSER_ENGINE_KINDS = ['chromium', 'edge', 'webkit', 'relay'] as const;

/** 浏览器引擎类型 */
export type BrowserEngineKind = (typeof BROWSER_ENGINE_KINDS)[number];

/** 能力不可用原因分类 */
export type BrowserEngineProbeFailure =
  | 'probe-failed'
  | 'probe-not-configured'
  | 'probe-reported-unavailable';

/** 单个引擎探测结果（reason 为可诊断细节） */
export interface BrowserEngineProbeResult {
  /** 是否可用 */
  available: boolean;
  /** 不可用细节（可用时忽略） */
  reason?: string;
  /** 引擎版本 */
  version?: string;
  /** 引擎可执行文件路径 */
  executablePath?: string;
}

/** 单个引擎探测函数 */
export type BrowserEngineProbe = (
  engine: BrowserEngineKind,
) => BrowserEngineProbeResult | Promise<BrowserEngineProbeResult>;

/** 探测输入：缺失的探测器按未配置处理 */
export interface BrowserEngineProbeInputs {
  /** 按引擎注入的探测器 */
  probes: Partial<Record<BrowserEngineKind, BrowserEngineProbe>>;
}

/** 单个引擎的最终能力快照 */
export interface BrowserEngineCapability {
  /** 引擎 */
  engine: BrowserEngineKind;
  /** 是否可用 */
  available: boolean;
  /** 不可用原因分类 */
  failure?: BrowserEngineProbeFailure;
  /** 可诊断细节 */
  detail?: string;
  /** 引擎版本 */
  version?: string;
  /** 可执行文件路径 */
  executablePath?: string;
}

/** 全部引擎的能力快照 */
export interface BrowserEngineCapabilitySnapshot {
  /** 按固定顺序排列的能力列表 */
  capabilities: BrowserEngineCapability[];
  /** 按引擎索引的能力 */
  byEngine: Record<BrowserEngineKind, BrowserEngineCapability>;
}

/** 把探测结果归一为能力快照 */
function toCapability(
  engine: BrowserEngineKind,
  result: BrowserEngineProbeResult,
): BrowserEngineCapability {
  if (result.available) {
    return {
      engine,
      available: true,
      ...(result.version ? { version: result.version } : {}),
      ...(result.executablePath
        ? { executablePath: result.executablePath }
        : {}),
    };
  }
  return {
    engine,
    available: false,
    failure: 'probe-reported-unavailable',
    detail: result.reason?.trim() || `${engine}-unavailable`,
  };
}

/** 执行单个引擎探测并把异常归入 probe-failed */
async function probeOne(
  engine: BrowserEngineKind,
  probe: BrowserEngineProbe | undefined,
): Promise<BrowserEngineCapability> {
  if (!probe) {
    return {
      engine,
      available: false,
      failure: 'probe-not-configured',
      detail: `${engine}-probe-not-configured`,
    };
  }
  try {
    return toCapability(engine, await probe(engine));
  } catch (error) {
    return {
      engine,
      available: false,
      failure: 'probe-failed',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 按固定顺序探测全部浏览器引擎能力 */
export async function probeBrowserEngineCapabilities(
  inputs: BrowserEngineProbeInputs,
): Promise<BrowserEngineCapabilitySnapshot> {
  const capabilities: BrowserEngineCapability[] = [];
  for (const engine of BROWSER_ENGINE_KINDS) {
    capabilities.push(await probeOne(engine, inputs.probes[engine]));
  }
  /** 从已探测结果中取出指定引擎（缺失即视为实现错误） */
  const pick = (engine: BrowserEngineKind): BrowserEngineCapability => {
    const capability = capabilities.find((item) => item.engine === engine);
    if (!capability) {
      throw new Error(`missing capability for ${engine}`);
    }
    return capability;
  };
  const byEngine: Record<BrowserEngineKind, BrowserEngineCapability> = {
    chromium: pick('chromium'),
    edge: pick('edge'),
    webkit: pick('webkit'),
    relay: pick('relay'),
  };
  return { capabilities, byEngine };
}
