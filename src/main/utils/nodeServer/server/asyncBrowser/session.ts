// info Yuna 独立浏览器会话级配置应用
// info 目标 session 分区按宿主窗口隔离（persist:yuna-ide-browser-<hostKey>，与渲染层 webview partition 一致）：
// info UA/Accept-Language 经 setUserAgent，代理经 setProxy，附加请求头与追踪拦截经 webRequest

import { session } from 'electron';
import {
  resolveChromeLikeUserAgent,
  resolveSecChUaPlatform,
  resolveUserAgentBrands,
  serializeSecChUa,
} from '../../../../../shared/browser/chromeUserAgent';
import type { LogicFuncProps } from '../../router';

/** 按宿主窗口解析浏览器会话分区名（多宿主 cookie/登录态互不干扰） */
export const buildBrowserPartition = (hostKey: string): string =>
  `persist:yuna-ide-browser-${hostKey}`;

/** 追踪器域名黑名单（blockTrackers 开启时拦截） */
const TRACKER_HOSTS = [
  'google-analytics.com',
  'googletagmanager.com',
  'doubleclick.net',
  'connect.facebook.net',
  'facebook.net',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'scorecardresearch.com',
  'chartbeat.com',
  'taboola.com',
  'outbrain.com',
  'criteo.com',
  'criteo.net',
  'adservice.google.com',
  'adsystem.google.com',
  'amazon-adsystem.com',
  'quantserve.com',
  'moatads.com',
  'bluekai.com',
  'demdex.net',
  'krxd.net',
  'rlcdn.com',
  'agkn.com',
];

/** 浏览器配置（与渲染层 BrowserSidebarSettingsConfig 一致的可消费子集） */
export interface YunaBrowserSessionConfig {
  userAgent?: unknown;
  acceptLanguage?: unknown;
  extraHeadersText?: unknown;
  blockTrackers?: unknown;
  proxyMode?: unknown;
  proxyRules?: unknown;
  proxyBypassRules?: unknown;
}

/** 解析多行文本形式的附加请求头（每行 Key: Value；返回 null 表示存在非法行） */
export const parseExtraHeaders = (text: unknown): Array<[string, string]> | null => {
  if (typeof text !== 'string' || !text.trim()) {
    return [];
  }
  const out: Array<[string, string]> = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const idx = line.indexOf(':');
    if (idx <= 0) {
      return null;
    }
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (!key || !value) {
      return null;
    }
    out.push([key, value]);
  }
  return out;
};

/** 命中追踪器域名判定 */
export const isTrackerHost = (url: string): boolean => {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return TRACKER_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return false;
  }
};

/** 浏览器会话默认 UA 缓存（按分区隔离；值为权威 Chrome UA，用于“清空自定义 UA 即还原”） */
const defaultUaCacheByPartition = new Map<string, string>();

/** 应用配置到浏览器会话分区 */
export const applyBrowserSessionConfig = async (
  config: YunaBrowserSessionConfig,
  partition: string,
): Promise<void> => {
  // info 权威校验：附加请求头非法行与自定义代理缺规则直接抛错（调用方回传 UI，不静默降级）
  const validatedHeaders = parseExtraHeaders(config.extraHeadersText);
  if (validatedHeaders === null) {
    throw new Error('invalid-header-line');
  }
  if (
    config.proxyMode === 'custom' &&
    !(typeof config.proxyRules === 'string' && config.proxyRules.trim())
  ) {
    throw new Error('proxy-rules-required');
  }

  const ses = session.fromPartition(partition);

  // info UA / Accept-Language：默认 UA 使用权威 Chrome UA（与 Sec-CH-UA 自洽，去除 Electron 指纹），
  // info 保留按分区缓存语义：清空自定义 UA 后仍还原为权威 Chrome UA
  let defaultUaCache = defaultUaCacheByPartition.get(partition) ?? null;
  if (defaultUaCache === null) {
    defaultUaCache = resolveChromeLikeUserAgent();
    defaultUaCacheByPartition.set(partition, defaultUaCache);
  }
  const ua =
    typeof config.userAgent === 'string' && config.userAgent.trim()
      ? config.userAgent.trim()
      : defaultUaCache;
  const acceptLanguage =
    typeof config.acceptLanguage === 'string' && config.acceptLanguage.trim()
      ? config.acceptLanguage.trim()
      : undefined;
  ses.setUserAgent(ua, acceptLanguage);

  // info 代理：system / direct / fixed_servers 三档
  const proxyMode = typeof config.proxyMode === 'string' ? config.proxyMode : 'system';
  if (proxyMode === 'direct') {
    await ses.setProxy({ mode: 'direct' });
  } else if (proxyMode === 'custom' && typeof config.proxyRules === 'string' && config.proxyRules.trim()) {
    await ses.setProxy({
      mode: 'fixed_servers',
      proxyRules: config.proxyRules.trim(),
      proxyBypassRules:
        typeof config.proxyBypassRules === 'string' && config.proxyBypassRules.trim()
          ? config.proxyBypassRules.trim()
          : undefined,
    });
  } else {
    await ses.setProxy({ mode: 'system' });
  }

  const urlFilter = { urls: ['*://*/*'] };

  // info UA 客户端提示：生效 UA 为权威 Chrome UA 时注入一致的 Sec-CH-UA*（单监听器语义，
  // info 必须合并在本回调内，禁止另行注册覆盖）；用户自定义 UA 时不注入避免冲突
  const usingDefaultUa = ua === defaultUaCache;
  const secChUaValue = usingDefaultUa ? serializeSecChUa(resolveUserAgentBrands()) : '';
  const secChUaPlatformValue = usingDefaultUa ? `"${resolveSecChUaPlatform()}"` : '';

  // info 附加请求头 + Accept-Language 实际注入
  const extraHeaders = validatedHeaders;
  ses.webRequest.onBeforeSendHeaders(null);
  ses.webRequest.onBeforeSendHeaders(urlFilter, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders };
    if (acceptLanguage) {
      requestHeaders['Accept-Language'] = acceptLanguage;
    }
    if (secChUaValue) {
      requestHeaders['Sec-CH-UA'] = secChUaValue;
      requestHeaders['Sec-CH-UA-Mobile'] = '?0';
      requestHeaders['Sec-CH-UA-Platform'] = secChUaPlatformValue;
    }
    for (const [key, value] of extraHeaders) {
      requestHeaders[key] = value;
    }
    callback({ requestHeaders });
  });

  // info 追踪拦截
  ses.webRequest.onBeforeRequest(null);
  if (config.blockTrackers === true) {
    ses.webRequest.onBeforeRequest(urlFilter, (details, callback) => {
      if (isTrackerHost(details.url)) {
        callback({ cancel: true });
        return;
      }
      callback({});
    });
  }
};

export type YunaBrowserSessionReq = {
  action?: 'apply';
  config?: YunaBrowserSessionConfig;
};

export type YunaBrowserSessionResp = {
  ok: boolean;
  error?: string;
};

type Props = LogicFuncProps<YunaBrowserSessionReq, YunaBrowserSessionResp>;

/** /yuna/browser/session 入口 */
export default async function (props: Props): Promise<YunaBrowserSessionResp> {
  const body = props?.requestBody?.body ?? {};
  if (body.action !== 'apply') {
    return { ok: false, error: 'invalid-action' };
  }
  try {
    const callerWinId = typeof body.yunaWinId === 'string' ? body.yunaWinId : '';
    if (!callerWinId) {
      return { ok: false, error: 'invalid-params' };
    }
    // info 分区按宿主隔离：宿主解析失败时以调用方自身为宿主兜底
    const factory = await import('../../../routerWin/ide/yunaAppWindow');
    const hostKey = factory.resolveYunaWindowHostId(callerWinId) ?? callerWinId;
    await applyBrowserSessionConfig(body.config ?? {}, buildBrowserPartition(hostKey));
    // info 配置热更新：向已打开的独立浏览器窗口推送 applyConfig（跨窗口同步，electron-store 写入不触发 storage 事件）
    const control = await import('../../../aiRuntime/ide/browser/browserControl');
    control.sendApplyConfigToBrowserWindow(
      hostKey,
      body.config ?? {},
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `apply-failed: ${(error as Error).message}` };
  }
}
