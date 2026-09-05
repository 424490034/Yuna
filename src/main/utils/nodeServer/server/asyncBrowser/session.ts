// info Async 独立浏览器会话级配置应用
// info 目标 session 分区 persist:async-ide-browser（与渲染层 webview partition 一致）：
// info UA/Accept-Language 经 setUserAgent，代理经 setProxy，附加请求头与追踪拦截经 webRequest

import { session } from 'electron';
import type { LogicFuncProps } from '../../router';

/** 与渲染层 browser:getConfig 返回的 partition 保持一致 */
export const ASYNC_BROWSER_PARTITION = 'persist:async-ide-browser';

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

/** 浏览器配置（与渲染层 BrowserSidebarSettingsConfig 对齐的可消费子集） */
export interface AsyncBrowserSessionConfig {
  userAgent?: unknown;
  acceptLanguage?: unknown;
  extraHeadersText?: unknown;
  blockTrackers?: unknown;
  proxyMode?: unknown;
  proxyRules?: unknown;
  proxyBypassRules?: unknown;
}

/** 解析多行文本形式的附加请求头（每行 Key: Value） */
const parseExtraHeaders = (text: unknown): Array<[string, string]> => {
  if (typeof text !== 'string' || !text.trim()) {
    return [];
  }
  const out: Array<[string, string]> = [];
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) {
      continue;
    }
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key && value) {
      out.push([key, value]);
    }
  }
  return out;
};

/** 命中追踪器域名判定 */
const isTrackerHost = (url: string): boolean => {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return TRACKER_HOSTS.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return false;
  }
};

/** 浏览器会话默认 UA 缓存（主进程生命周期内首次 apply 前必为真实默认值，用于“清空即还原”） */
let defaultUaCache: string | null = null;

/** 应用配置到浏览器会话分区 */
export const applyBrowserSessionConfig = async (config: AsyncBrowserSessionConfig): Promise<void> => {
  const ses = session.fromPartition(ASYNC_BROWSER_PARTITION);

  // info UA / Accept-Language：默认 UA 取自首次访问时的缓存，保证清空自定义 UA 后可还原
  if (defaultUaCache === null) {
    defaultUaCache = ses.getUserAgent();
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

  // info 附加请求头 + Accept-Language 实际注入
  const extraHeaders = parseExtraHeaders(config.extraHeadersText);
  ses.webRequest.onBeforeSendHeaders(null);
  ses.webRequest.onBeforeSendHeaders(urlFilter, (details, callback) => {
    const requestHeaders = { ...details.requestHeaders };
    if (acceptLanguage) {
      requestHeaders['Accept-Language'] = acceptLanguage;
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

export type AsyncBrowserSessionReq = {
  action?: 'apply';
  config?: AsyncBrowserSessionConfig;
};

export type AsyncBrowserSessionResp = {
  ok: boolean;
  error?: string;
};

type Props = LogicFuncProps<AsyncBrowserSessionReq, AsyncBrowserSessionResp>;

/** /async/browser/session 入口 */
export default async function (props: Props): Promise<AsyncBrowserSessionResp> {
  const body = props?.requestBody?.body ?? {};
  if (body.action !== 'apply') {
    return { ok: false, error: 'invalid-action' };
  }
  try {
    const callerWinId = typeof body.asyncWinId === 'string' ? body.asyncWinId : '';
    if (!callerWinId) {
      return { ok: false, error: 'invalid-params' };
    }
    await applyBrowserSessionConfig(body.config ?? {});
    // info 配置热更新：向已打开的独立浏览器窗口推送 applyConfig（跨窗口同步，electron-store 写入不触发 storage 事件）
    const control = await import('../../../aiRuntime/ide/browser/browserControl');
    const hostKey = (
      await import('../../../routerWin/ide/asyncAppWindow')
    ).resolveAsyncWindowHostId(callerWinId);
    if (hostKey) {
      control.sendApplyConfigToBrowserWindow(
        hostKey,
        body.config ?? {},
      );
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `apply-failed: ${(error as Error).message}` };
  }
}
