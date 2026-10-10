// info 独立浏览器配置核心（主进程侧）：持久化 + 会话分区应用 + 渲染层热更新推送
// info 配置形状与渲染层 BrowserSidebarSettingsConfig 一致（UA/Accept-Language/附加请求头/
// info 追踪拦截/代理/指纹伪装），electron-store key 为 StoreStorageKey.YunaBrowserConfigStore
// info 应用链路：applyBrowserSessionConfig（session 分区）→ 写 store（窗口重放时重放生效）
// info → sendApplyConfigToBrowserWindow（已开窗口热更新）

import Store from "electron-store";
import { StoreStorageKey } from "../../../../consts";
import { resolveChromeLikeUserAgent } from "../../../../../shared/browser/chromeUserAgent";
import {
  applyBrowserSessionConfig,
  buildBrowserPartition,
} from "../../../nodeServer/server/asyncBrowser/session";
import { sendApplyConfigToBrowserWindow } from "./browserControl";

/** 指纹伪装设置（与渲染层 browserFingerprintNormalize 形状一致） */
export type BrowserFingerprintSpoofSettings = {
  platform?: string;
  /** 逗号分隔，如 `zh-CN, zh, en` */
  languages?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  screenWidth?: number;
  screenHeight?: number;
  /** availHeight = screenHeight - offset，默认 40（任务栏占位） */
  availHeightOffset?: number;
  devicePixelRatio?: number;
  colorDepth?: number;
  timezone?: string;
  /** 与 Date.prototype.getTimezoneOffset() 一致（分钟） */
  timezoneOffsetMinutes?: number;
  webglVendor?: string;
  webglRenderer?: string;
  canvasNoiseSeed?: number;
  audioNoiseSeed?: number;
  /** `default` 不改动；`block` 禁用 RTCPeerConnection */
  webrtcPolicy?: "default" | "block";
  /** 是否在存在任意伪装字段时隐藏 navigator.webdriver；未设置时为 true */
  maskWebdriver?: boolean;
};

/** 独立浏览器配置（主进程消费形状；含指纹伪装） */
export type YunaBrowserSettingsConfig = {
  userAgent: string;
  acceptLanguage: string;
  extraHeadersText: string;
  blockTrackers: boolean;
  proxyMode: "system" | "direct" | "custom";
  proxyRules: string;
  proxyBypassRules: string;
  /** 页面内指纹伪装；空对象表示全部走浏览器默认 */
  fingerprint: BrowserFingerprintSpoofSettings;
};

/** 数值清洗：超范围或非法输入返回 undefined */
const numInRange = (v: unknown, min: number, max: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) {
    return undefined;
  }
  const x = Math.floor(n);
  if (x < min || x > max) {
    return undefined;
  }
  return x;
};

/**
 * 归一化指纹伪装设置：未填写字段不产出，snake_case 与 camelCase 均兼容
 * @param raw 任意来源的指纹配置
 * @returns 仅包含合法字段的指纹对象
 */
export function normalizeBrowserFingerprintSpoof(raw?: unknown): BrowserFingerprintSpoofSettings {
  if (!raw || typeof raw !== "object") {
    return {};
  }
  const o = raw as Record<string, unknown>;
  const webrtcRaw = String(o.webrtcPolicy ?? o.webrtc_policy ?? "").trim().toLowerCase();
  const webrtcPolicy = webrtcRaw === "block" ? "block" : undefined;
  const maskRaw = o.maskWebdriver ?? o.mask_webdriver;
  let maskWebdriver: boolean | undefined;
  if (maskRaw === true || maskRaw === "true") {
    maskWebdriver = true;
  } else if (maskRaw === false || maskRaw === "false") {
    maskWebdriver = false;
  }
  const platform = String(o.platform ?? "").trim();
  const languages = String(o.languages ?? o.language ?? "").trim();
  const timezone = String(o.timezone ?? "").trim();
  const webglVendor = String(o.webglVendor ?? o.webgl_vendor ?? "").trim();
  const webglRenderer = String(o.webglRenderer ?? o.webgl_renderer ?? "").trim();

  const out: BrowserFingerprintSpoofSettings = {};
  if (platform) {
    out.platform = platform;
  }
  if (languages) {
    out.languages = languages;
  }
  const hc = numInRange(o.hardwareConcurrency ?? o.hardware_concurrency, 1, 128);
  if (hc != null) {
    out.hardwareConcurrency = hc;
  }
  const dm = numInRange(o.deviceMemory ?? o.device_memory, 1, 128);
  if (dm != null) {
    out.deviceMemory = dm;
  }
  const sw = numInRange(o.screenWidth ?? o.screen_width, 320, 16384);
  if (sw != null) {
    out.screenWidth = sw;
  }
  const sh = numInRange(o.screenHeight ?? o.screen_height, 240, 16384);
  if (sh != null) {
    out.screenHeight = sh;
  }
  const aho = numInRange(o.availHeightOffset ?? o.avail_height_offset ?? o.screenAvailHeightOffset, 0, 500);
  if (aho != null) {
    out.availHeightOffset = aho;
  }
  const dpr = typeof o.devicePixelRatio === "number" ? o.devicePixelRatio : Number(o.device_pixel_ratio);
  if (Number.isFinite(dpr) && dpr >= 0.5 && dpr <= 4) {
    out.devicePixelRatio = dpr;
  }
  const cd = numInRange(o.colorDepth ?? o.color_depth, 8, 48);
  if (cd != null) {
    out.colorDepth = cd;
  }
  if (timezone) {
    out.timezone = timezone;
  }
  const tzOff = numInRange(o.timezoneOffsetMinutes ?? o.timezone_offset_minutes, -840, 840);
  if (tzOff != null) {
    out.timezoneOffsetMinutes = tzOff;
  }
  if (webglVendor) {
    out.webglVendor = webglVendor;
  }
  if (webglRenderer) {
    out.webglRenderer = webglRenderer;
  }
  const cn = numInRange(o.canvasNoiseSeed ?? o.canvas_noise_seed, 1, 0x7fffffff);
  if (cn != null) {
    out.canvasNoiseSeed = cn;
  }
  const an = numInRange(o.audioNoiseSeed ?? o.audio_noise_seed, 1, 0x7fffffff);
  if (an != null) {
    out.audioNoiseSeed = an;
  }
  if (webrtcPolicy) {
    out.webrtcPolicy = webrtcPolicy;
  }
  if (maskWebdriver !== undefined) {
    out.maskWebdriver = maskWebdriver;
  }
  return out;
}

/** 按当前 OS 生成与系统自洽的默认指纹（默认隐藏 webdriver，不阻断 WebRTC） */
export function getDefaultBrowserFingerprintForPlatform(): BrowserFingerprintSpoofSettings {
  if (process.platform === "darwin") {
    return {
      platform: "MacIntel",
      languages: "zh-CN, zh, en",
      hardwareConcurrency: 10,
      deviceMemory: 16,
      screenWidth: 1440,
      screenHeight: 900,
      availHeightOffset: 25,
      devicePixelRatio: 2,
      colorDepth: 30,
      maskWebdriver: true,
    };
  }
  if (process.platform === "linux") {
    return {
      platform: "Linux x86_64",
      languages: "zh-CN, zh, en",
      hardwareConcurrency: 8,
      deviceMemory: 8,
      screenWidth: 1920,
      screenHeight: 1080,
      availHeightOffset: 40,
      devicePixelRatio: 1,
      colorDepth: 24,
      maskWebdriver: true,
    };
  }
  return {
    platform: "Win32",
    languages: "zh-CN, zh, en",
    hardwareConcurrency: 8,
    deviceMemory: 8,
    screenWidth: 1920,
    screenHeight: 1080,
    availHeightOffset: 40,
    devicePixelRatio: 1,
    colorDepth: 24,
    maskWebdriver: true,
  };
}

/** 独立浏览器默认配置（与渲染层 DEFAULT_BROWSER_SIDEBAR_CONFIG 一致） */
export const DEFAULT_YUNA_BROWSER_CONFIG: YunaBrowserSettingsConfig = {
  userAgent: "",
  acceptLanguage: "",
  extraHeadersText: "",
  blockTrackers: true,
  proxyMode: "system",
  proxyRules: "",
  proxyBypassRules: "",
  fingerprint: getDefaultBrowserFingerprintForPlatform(),
};

/**
 * 归一化浏览器配置：缺省字段回落 base（默认配置），指纹按白名单清洗
 * @param raw 任意来源的配置输入（AI 参数 / electron-store 存量）
 * @param base 回落基准（缺省用默认配置）
 */
export function normalizeYunaBrowserConfig(
  raw?: Partial<YunaBrowserSettingsConfig> | null,
  base?: YunaBrowserSettingsConfig | null,
): YunaBrowserSettingsConfig {
  const b = base ?? DEFAULT_YUNA_BROWSER_CONFIG;
  return {
    userAgent: raw?.userAgent !== undefined ? String(raw.userAgent).trim() : b.userAgent,
    acceptLanguage:
      raw?.acceptLanguage !== undefined ? String(raw.acceptLanguage).trim() : b.acceptLanguage,
    extraHeadersText:
      raw?.extraHeadersText !== undefined
        ? String(raw.extraHeadersText).replace(/\r/g, "")
        : b.extraHeadersText,
    blockTrackers:
      raw?.blockTrackers !== undefined ? raw.blockTrackers !== false : b.blockTrackers,
    proxyMode:
      raw?.proxyMode === "direct" || raw?.proxyMode === "custom" || raw?.proxyMode === "system"
        ? raw.proxyMode
        : raw?.proxyMode === undefined
          ? b.proxyMode
          : "system",
    proxyRules: raw?.proxyRules !== undefined ? String(raw.proxyRules).trim() : b.proxyRules,
    proxyBypassRules:
      raw?.proxyBypassRules !== undefined ? String(raw.proxyBypassRules).trim() : b.proxyBypassRules,
    fingerprint:
      raw?.fingerprint !== undefined
        ? normalizeBrowserFingerprintSpoof(raw.fingerprint)
        : { ...b.fingerprint },
  };
}

/** electron-store 实例（与 asyncWindow/open 重放读取同一存储文件与 key） */
const browserConfigStore = new Store<Record<string, unknown>>({
  name: "config",
});

/** per-host 配置存储 key（按宿主窗口隔离，防多项目窗口 AI 配置串扰） */
const perHostConfigKey = (hostKey: string): string =>
  `${StoreStorageKey.YunaBrowserConfigStore}:${hostKey}`;

/** 读取指定宿主的浏览器配置：per-host key 优先，legacy 全局 key 兜底（存量配置迁移兼容） */
export function readYunaBrowserConfigForHost(hostKey?: string): YunaBrowserSettingsConfig {
  if (hostKey) {
    try {
      const perHost = browserConfigStore.get(perHostConfigKey(hostKey)) as unknown;
      if (perHost && typeof perHost === "object") {
        return normalizeYunaBrowserConfig(perHost as Partial<YunaBrowserSettingsConfig>);
      }
    } catch {
      /* per-host 读取失败回落全局 */
    }
  }
  return readYunaBrowserConfig();
}

/** 从持久化存储读取浏览器配置（legacy 全局 key；存量非法字段按归一化清洗） */
export function readYunaBrowserConfig(): YunaBrowserSettingsConfig {
  try {
    const raw = browserConfigStore.get(StoreStorageKey.YunaBrowserConfigStore) as unknown;
    if (raw && typeof raw === "object") {
      return normalizeYunaBrowserConfig(raw as Partial<YunaBrowserSettingsConfig>);
    }
  } catch {
    /* 存储不可用时回落默认配置 */
  }
  return { ...DEFAULT_YUNA_BROWSER_CONFIG };
}

/** 把完整配置写入持久化存储（hostKey 给定时写 per-host key，实现按宿主隔离） */
export function writeYunaBrowserConfigStore(
  config: YunaBrowserSettingsConfig,
  hostKey?: string,
): void {
  if (hostKey) {
    browserConfigStore.set(perHostConfigKey(hostKey), config as unknown as Record<string, unknown>);
    return;
  }
  browserConfigStore.set(StoreStorageKey.YunaBrowserConfigStore, config as unknown as Record<string, unknown>);
}

/** 配置应用结果（校验失败时附错误码与非法请求头行号） */
export type YunaBrowserConfigApplyResult =
  | { ok: true; config: YunaBrowserSettingsConfig; delivered: boolean }
  | { ok: false; error: string; line?: number };

/**
 * 把完整配置应用到宿主浏览器：session 分区应用 → 持久化 → 已开窗口热更新
 * @throws 透传 invalid-header-line / proxy-rules-required（调用方映射为诚实错误）
 */
const applyFullConfigForHost = async (
  hostKey: string,
  config: YunaBrowserSettingsConfig,
): Promise<YunaBrowserConfigApplyResult> => {
  const partition = buildBrowserPartition(hostKey);
  try {
    await applyBrowserSessionConfig(config, partition);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "invalid-header-line") {
      return { ok: false, error: "invalid-header-line" };
    }
    if (message === "proxy-rules-required") {
      return { ok: false, error: "proxy-rules-required" };
    }
    return { ok: false, error: `apply-failed: ${message}` };
  }
  writeYunaBrowserConfigStore(config, hostKey);
  const delivered = sendApplyConfigToBrowserWindow(hostKey, config);
  return { ok: true, config, delivered };
};

/**
 * 在当前配置基础上应用增量补丁（仅补丁中显式给出的字段生效；指纹按合并后归一化）
 * @param hostKey 宿主窗口 id
 * @param patch 增量配置（字段均可选；fingerprint 为整体合并对象）
 */
export const applyYunaBrowserConfigPatch = async (
  hostKey: string,
  patch: {
    userAgent?: string;
    acceptLanguage?: string;
    extraHeadersText?: string;
    blockTrackers?: boolean;
    proxyMode?: string;
    proxyRules?: string;
    proxyBypassRules?: string;
    fingerprint?: Record<string, unknown>;
  },
): Promise<YunaBrowserConfigApplyResult> => {
  const current = readYunaBrowserConfigForHost(hostKey);
  const merged: Partial<YunaBrowserSettingsConfig> = {};
  if (patch.userAgent !== undefined) {
    merged.userAgent = patch.userAgent;
  }
  if (patch.acceptLanguage !== undefined) {
    merged.acceptLanguage = patch.acceptLanguage;
  }
  if (patch.extraHeadersText !== undefined) {
    merged.extraHeadersText = patch.extraHeadersText.replace(/\r/g, "");
  }
  if (patch.blockTrackers !== undefined) {
    merged.blockTrackers = patch.blockTrackers === true;
  }
  if (patch.proxyMode !== undefined) {
    merged.proxyMode =
      patch.proxyMode === "direct" || patch.proxyMode === "custom" || patch.proxyMode === "system"
        ? patch.proxyMode
        : current.proxyMode;
  }
  if (patch.proxyRules !== undefined) {
    merged.proxyRules = patch.proxyRules;
  }
  if (patch.proxyBypassRules !== undefined) {
    merged.proxyBypassRules = patch.proxyBypassRules;
  }
  if (patch.fingerprint !== undefined) {
    // info 指纹语义（toolExecutor setConfig）：空对象/null = 全量清空伪装；
    // info 非空对象与现值合并归一化
    merged.fingerprint = normalizeBrowserFingerprintSpoof(
      patch.fingerprint && Object.keys(patch.fingerprint).length > 0
        ? { ...current.fingerprint, ...patch.fingerprint }
        : {},
    );
  }
  const next = normalizeYunaBrowserConfig(merged, current);
  return await applyFullConfigForHost(hostKey, next);
};

/** 恢复默认浏览器配置（清空 UA/代理/请求头/指纹等全部自定义项） */
export const resetYunaBrowserConfigForHost = async (
  hostKey: string,
): Promise<YunaBrowserConfigApplyResult> => {
  const next = {
    ...DEFAULT_YUNA_BROWSER_CONFIG,
    fingerprint: { ...DEFAULT_YUNA_BROWSER_CONFIG.fingerprint },
  };
  return await applyFullConfigForHost(hostKey, next);
};

/**
 * 打开浏览器窗口前重放该宿主已持久化的会话配置到会话分区
 * （UA/Accept-Language/附加请求头/代理/追踪拦截；窗口重开后配置立即生效）
 * @param hostKey 宿主窗口 id
 */
export const replayPersistedBrowserConfigForHost = async (hostKey: string): Promise<void> => {
  const config = readYunaBrowserConfigForHost(hostKey);
  await applyBrowserSessionConfig(config, buildBrowserPartition(hostKey));
};

/**
 * 读取宿主浏览器配置载荷（get_config 工具返回结构）
 * @returns 分区名 + 归一化配置 + 分区当前生效 UA
 */
export const readYunaBrowserConfigPayload = async (
  hostKey: string,
): Promise<{ partition: string; config: YunaBrowserSettingsConfig; defaultUserAgent: string }> => {
  const partition = buildBrowserPartition(hostKey);
  // info 默认 UA 使用权威 Chrome UA（与 session 层回落一致，避免向渲染层下发 Electron 指纹 UA）
  const defaultUserAgent = resolveChromeLikeUserAgent();
  return {
    partition,
    config: readYunaBrowserConfigForHost(hostKey),
    defaultUserAgent,
  };
};
