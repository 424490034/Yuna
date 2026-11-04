// info Edge 独立浏览器 AI 配置映射
// info 职责：browser_control 的 getConfig/setConfig/resetConfig 落到 Edge 会话分区
// info 关键约束：不得使用 applyBrowserSessionConfig（会 onBeforeRequest/onBeforeSendHeaders(null)，
// info 抹掉 Edge 会话已安装的证书校验、file:// 信任根与 UA 客户端提示监听器）

import { app, session } from 'electron';
import * as fs from 'node:fs';
import path from 'node:path';
import { ensureEdgeSessionConfigured } from '../../agents/edge/edgePlaywright/edgePlaywrightWire';
import type { EdgeSessionRuntimeConfig } from '../../agents/edge/edgePlaywright/edgeSession';

/** Edge 浏览视图会话分区（与 edgeWebViewHost 保持一致） */
export const EDGE_AI_CONFIG_PARTITION = 'persist:edge-browser';

/** 配置持久化文件名 */
const EDGE_AI_CONFIG_FILE = 'edge-browser-ai-config.json';

/** AI 配置视图（对外回执形状） */
export interface EdgeBrowserAiConfig {
  /** 会话分区 */
  partition: string;
  /** 自定义 UA（空串表示权威 Chrome UA） */
  userAgent: string;
  /** Accept-Language */
  acceptLanguage: string;
  /** 附加请求头原文 */
  extraHeadersText: string;
  /** 追踪拦截开关 */
  blockTrackers: boolean;
  /** 代理模式 */
  proxyMode: 'system' | 'direct' | 'custom';
  /** 代理规则 */
  proxyRules: string;
  /** 代理绕过规则 */
  proxyBypassRules: string;
  /** 当前生效 UA */
  effectiveUserAgent: string;
  /** 默认权威 UA */
  defaultUserAgent: string;
  /** 指纹能力说明（Edge 宿主按能力边界诚实标注） */
  fingerprintCapability: {
    supported: string[];
    unsupported: string[];
  };
}

/** 默认 AI 配置 */
const DEFAULT_EDGE_AI_CONFIG: EdgeSessionRuntimeConfig = {
  userAgent: '',
  acceptLanguage: '',
  extraHeadersText: '',
  blockTrackers: false,
  proxyMode: 'system',
  proxyRules: '',
  proxyBypassRules: '',
};

/** Edge 指纹能力边界（CDP 仅能改 UA；设备指标等其余字段明确不支持） */
const FINGERPRINT_CAPABILITY = {
  supported: ['userAgent'],
  unsupported: [
    'platform',
    'languages',
    'hardwareConcurrency',
    'deviceMemory',
    'screenWidth',
    'screenHeight',
    'devicePixelRatio',
    'colorDepth',
    'timezone',
    'webglVendor',
    'webglRenderer',
    'canvasNoiseSeed',
    'audioNoiseSeed',
    'webrtcPolicy',
    'maskWebdriver',
  ],
};

/** 配置持久化路径（userData 下，跨启动保留） */
function resolveStorePath(): string {
  return path.join(app.getPath('userData'), EDGE_AI_CONFIG_FILE);
}

/** 读取磁盘配置（损坏/缺失时回退默认值） */
function readPersistedConfig(): EdgeSessionRuntimeConfig {
  try {
    const raw = fs.readFileSync(resolveStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<EdgeSessionRuntimeConfig>;
    return { ...DEFAULT_EDGE_AI_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_EDGE_AI_CONFIG };
  }
}

/** 写入磁盘配置（返回是否落盘成功，供调用方决定是否回滚运行时） */
function writePersistedConfig(config: EdgeSessionRuntimeConfig): boolean {
  try {
    const target = resolveStorePath();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(config, null, 2), 'utf8');
    return true;
  } catch {
    // info 落盘失败由调用方回滚运行时配置，保证内存与磁盘语义一致
    return false;
  }
}

/** 读取当前运行时配置快照（回滚基线；与磁盘配置可能不同步，以实际生效值为准） */
function readRuntimeConfigSnapshot(): EdgeSessionRuntimeConfig {
  const edgeSession = ensureEdgeSessionConfigured(
    session.fromPartition(EDGE_AI_CONFIG_PARTITION),
  );
  return normalizeConfig(edgeSession.getRuntimeConfig());
}

/** 归一化配置字段（null/undefined 落回默认值） */
function normalizeConfig(
  raw: Partial<EdgeSessionRuntimeConfig>,
): EdgeSessionRuntimeConfig {
  const mode = raw.proxyMode;
  return {
    userAgent: typeof raw.userAgent === 'string' ? raw.userAgent : '',
    acceptLanguage:
      typeof raw.acceptLanguage === 'string' ? raw.acceptLanguage : '',
    extraHeadersText:
      typeof raw.extraHeadersText === 'string'
        ? raw.extraHeadersText.replace(/\r/g, '')
        : '',
    blockTrackers: raw.blockTrackers === true,
    proxyMode:
      mode === 'direct' || mode === 'custom' || mode === 'system'
        ? mode
        : 'system',
    proxyRules: typeof raw.proxyRules === 'string' ? raw.proxyRules : '',
    proxyBypassRules:
      typeof raw.proxyBypassRules === 'string' ? raw.proxyBypassRules : '',
  };
}

/** 组装对外配置回执 */
function buildConfigPayload(
  config: EdgeSessionRuntimeConfig,
  defaultUserAgent: string,
): EdgeBrowserAiConfig {
  const normalized = normalizeConfig(config);
  return {
    partition: EDGE_AI_CONFIG_PARTITION,
    userAgent: normalized.userAgent ?? '',
    acceptLanguage: normalized.acceptLanguage ?? '',
    extraHeadersText: normalized.extraHeadersText ?? '',
    blockTrackers: normalized.blockTrackers === true,
    proxyMode: normalized.proxyMode ?? 'system',
    proxyRules: normalized.proxyRules ?? '',
    proxyBypassRules: normalized.proxyBypassRules ?? '',
    effectiveUserAgent:
      (normalized.userAgent ?? '').trim() || defaultUserAgent,
    defaultUserAgent,
    fingerprintCapability: FINGERPRINT_CAPABILITY,
  };
}

/** 应用配置到 Edge 会话分区 */
async function applyConfig(
  config: EdgeSessionRuntimeConfig,
): Promise<{ ok: true; defaultUserAgent: string } | { ok: false; error: string }> {
  const edgeSession = ensureEdgeSessionConfigured(
    session.fromPartition(EDGE_AI_CONFIG_PARTITION),
  );
  const applied = await edgeSession.applyRuntimeConfig(config);
  if (!applied.ok) {
    return applied;
  }
  return {
    ok: true,
    defaultUserAgent: edgeSession.getRuntimeConfig().defaultUserAgent,
  };
}

/** 读取当前配置（不回写磁盘，纯读语义） */
export function readEdgeBrowserAiConfig(): EdgeBrowserAiConfig {
  const edgeSession = ensureEdgeSessionConfigured(
    session.fromPartition(EDGE_AI_CONFIG_PARTITION),
  );
  const runtime = edgeSession.getRuntimeConfig();
  return buildConfigPayload(readPersistedConfig(), runtime.defaultUserAgent);
}

/**
 * 增量应用配置（合并当前持久化配置；非法请求头/缺代理规则诚实失败）
 * 落盘失败时回滚运行时配置并返回 config-persist-failed，避免「重启后配置回退」的静默不一致
 */
export async function applyEdgeBrowserConfigPatch(
  patch: Partial<EdgeSessionRuntimeConfig>,
): Promise<
  | { ok: true; config: EdgeBrowserAiConfig }
  | { ok: false; error: string }
> {
  const previous = readRuntimeConfigSnapshot();
  const current = readPersistedConfig();
  const merged = normalizeConfig({ ...current, ...patch });
  const applied = await applyConfig(merged);
  if (!applied.ok) {
    return applied;
  }
  if (!writePersistedConfig(merged)) {
    await applyConfig(previous);
    return { ok: false, error: 'config-persist-failed' };
  }
  return {
    ok: true,
    config: buildConfigPayload(merged, applied.defaultUserAgent),
  };
}

/** 恢复默认配置（清空 UA/语言/请求头/代理/追踪拦截；落盘失败同样回滚运行时） */
export async function resetEdgeBrowserAiConfig(): Promise<
  { ok: true; config: EdgeBrowserAiConfig } | { ok: false; error: string }
> {
  const previous = readRuntimeConfigSnapshot();
  const defaults = { ...DEFAULT_EDGE_AI_CONFIG };
  const applied = await applyConfig(defaults);
  if (!applied.ok) {
    return applied;
  }
  if (!writePersistedConfig(defaults)) {
    await applyConfig(previous);
    return { ok: false, error: 'config-persist-failed' };
  }
  return {
    ok: true,
    config: buildConfigPayload(defaults, applied.defaultUserAgent),
  };
}

/** 启动/开窗时重放已持久化配置（会话分区初始化后调用，保证配置立即生效） */
export async function replayPersistedEdgeBrowserConfig(): Promise<void> {
  const persisted = readPersistedConfig();
  await applyConfig(persisted);
}
