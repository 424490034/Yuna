import { BrowserWindow, session } from 'electron';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import axios from 'axios';
import * as fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import type { Readable } from 'node:stream';
import type { IncomingHttpHeaders } from 'node:http';
import {
  assertToolBrowserUrlAllowed,
  assertToolNetworkAllowed,
} from '../../_shared/policyBridge';
import {
  ensureUniquePath,
  getDownloadsDirPath,
  guessFileNameFromUrl,
  pickContentDispositionFileName,
  sanitizeFileName,
} from '../downloadFile';

export type BrowserSessionState = {
  id: string;
  partition: string;
  win: BrowserWindow;
  capturing: boolean;
  requests: Map<number, CapturedItem>;
  startedAt: string | null;
  allowPrivateNetwork: boolean;
  networkListenerInstalled: boolean;
};

export type CapturedItem = {
  id: number;
  url: string;
  method: string;
  resourceType: string;
  startedAt: string;
  statusCode?: number;
  statusLine?: string;
  contentType?: string | null;
  contentLength?: number | null;
  fromCache?: boolean;
  endedAt?: string;
  error?: string;
};

export const sessions = new Map<string, BrowserSessionState>();

export function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((v) => Number(v));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1') return true;
  if (normalized.startsWith('fe80:')) return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  return false;
}

export async function ensureUrlAllowed(
  rawUrl: string,
  allowPrivateNetwork: boolean,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`无效 URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`不支持的协议: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.trim().toLowerCase();
  if (!hostname) throw new Error('URL 缺少 hostname');

  try {
    assertToolBrowserUrlAllowed(parsed.toString());
    const port =
      parsed.port.length > 0
        ? Number(parsed.port)
        : parsed.protocol === 'https:'
          ? 443
          : 80;
    assertToolNetworkAllowed(hostname, Number.isFinite(port) ? port : undefined);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(`URL/网络策略校验失败: ${message}`);
  }

  if (!allowPrivateNetwork) {
    if (hostname === 'localhost') {
      throw new Error('出于安全原因，禁止访问 localhost');
    }

    const ipType = net.isIP(hostname);
    if (ipType === 4 && isPrivateIPv4(hostname)) {
      throw new Error('出于安全原因，禁止访问内网 IPv4 地址');
    }
    if (ipType === 6 && isPrivateIPv6(hostname)) {
      throw new Error('出于安全原因，禁止访问内网 IPv6 地址');
    }

    if (ipType === 0) {
      const records = await dns.lookup(hostname, { all: true });
      for (const rec of records) {
        if (net.isIP(rec.address) === 4 && isPrivateIPv4(rec.address)) {
          throw new Error('出于安全原因，禁止访问解析到内网的域名');
        }
        if (net.isIP(rec.address) === 6 && isPrivateIPv6(rec.address)) {
          throw new Error('出于安全原因，禁止访问解析到内网的域名');
        }
      }
    }
  }

  return parsed;
}

export function getSessionOrThrow(browserId: string): BrowserSessionState {
  const s = sessions.get(browserId);
  if (!s) throw new Error(`未找到 browserId=${browserId}`);
  if (s.win.isDestroyed()) {
    sessions.delete(browserId);
    throw new Error(`browserId=${browserId} 对应窗口已销毁`);
  }
  return s;
}

export function safeRemoveNetworkListeners(s: BrowserSessionState): void {
  const ses = session.fromPartition(s.partition);
  try {
    (ses.webRequest.onBeforeRequest as unknown as (listener: null) => void)(
      null,
    );
  } catch {
    void 0;
  }
  try {
    (ses.webRequest.onCompleted as unknown as (listener: null) => void)(null);
  } catch {
    void 0;
  }
  try {
    (ses.webRequest.onErrorOccurred as unknown as (listener: null) => void)(
      null,
    );
  } catch {
    void 0;
  }
  s.networkListenerInstalled = false;
}

export function installNetworkListeners(s: BrowserSessionState): void {
  if (s.networkListenerInstalled) return;
  const ses = session.fromPartition(s.partition);
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details) => {
    if (!s.capturing) return;
    const item: CapturedItem = {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    s.requests.set(details.id, item);
  });

  ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    if (!s.capturing) return;
    const prev = s.requests.get(details.id);
    const headers = details.responseHeaders as IncomingHttpHeaders | undefined;
    const contentTypeRaw = headers?.['content-type'];
    const contentType = Array.isArray(contentTypeRaw)
      ? (contentTypeRaw[0] ?? null)
      : (contentTypeRaw ?? null);
    const contentLengthRaw = headers?.['content-length'];
    const contentLength = Array.isArray(contentLengthRaw)
      ? Number(contentLengthRaw[0])
      : Number(contentLengthRaw);
    const normalizedLength = Number.isFinite(contentLength)
      ? contentLength
      : null;

    const item: CapturedItem = prev ?? {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    item.statusCode = details.statusCode;
    item.statusLine = details.statusLine;
    item.fromCache = details.fromCache;
    item.contentType = contentType;
    item.contentLength = normalizedLength;
    item.endedAt = new Date().toISOString();
    s.requests.set(details.id, item);
  });

  ses.webRequest.onErrorOccurred({ urls: ['*://*/*'] }, (details) => {
    if (!s.capturing) return;
    const prev = s.requests.get(details.id);
    const item: CapturedItem = prev ?? {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      startedAt: new Date().toISOString(),
    };
    item.error = details.error;
    item.endedAt = new Date().toISOString();
    s.requests.set(details.id, item);
  });

  s.networkListenerInstalled = true;
}

export async function waitForLoad(
  win: BrowserWindow,
  waitUntil: 'dom-ready' | 'load',
  timeoutMs: number,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`页面加载超时（${timeoutMs}ms）`));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      win.webContents.removeAllListeners('did-fail-load');
      win.webContents.removeAllListeners('dom-ready');
      win.webContents.removeAllListeners('did-finish-load');
    };

    win.webContents.once('did-fail-load', (_event, errorCode, errorDesc) => {
      cleanup();
      reject(new Error(`页面加载失败: ${errorCode} ${errorDesc}`));
    });

    if (waitUntil === 'dom-ready') {
      win.webContents.once('dom-ready', () => {
        cleanup();
        resolve();
      });
    } else {
      win.webContents.once('did-finish-load', () => {
        cleanup();
        resolve();
      });
    }
  });
}

export async function downloadToDownloadsDir(params: {
  url: string;
  timeoutMs: number;
  maxBytes: number;
  overwrite: boolean;
  fileName?: string;
}): Promise<{
  status: 'success';
  filePath: string;
  fileName: string;
  downloadedBytes: number;
}> {
  const downloadsDir = getDownloadsDirPath();
  await fs.mkdir(downloadsDir, { recursive: true });

  const response = await axios.get(params.url, {
    responseType: 'stream',
    timeout: params.timeoutMs,
    maxRedirects: 5,
    validateStatus: () => true,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const headers = response.headers as IncomingHttpHeaders;
  const contentLengthRaw = headers['content-length'];
  const contentLength = Array.isArray(contentLengthRaw)
    ? Number(contentLengthRaw[0])
    : Number(contentLengthRaw);
  if (Number.isFinite(contentLength) && contentLength > params.maxBytes) {
    throw new Error(`超过最大大小限制 ${params.maxBytes}`);
  }

  const guessedName =
    sanitizeFileName(params.fileName || '') ||
    pickContentDispositionFileName(headers) ||
    guessFileNameFromUrl(params.url);
  const finalPath = await ensureUniquePath(
    downloadsDir,
    guessedName,
    params.overwrite,
  );
  const tempPath = `${finalPath}.part`;

  await fs.rm(tempPath, { force: true });
  await fs.mkdir(path.dirname(finalPath), { recursive: true });

  const writer = createWriteStream(tempPath);
  const stream = response.data as unknown as Readable;
  let downloadedBytes = 0;

  await new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk: Buffer) => {
      downloadedBytes += chunk.length;
      if (downloadedBytes > params.maxBytes) {
        stream.removeAllListeners('data');
        stream.destroy(new Error(`超过最大大小限制 ${params.maxBytes}`));
        return;
      }
    });
    stream.on('error', reject);
    writer.on('error', reject);
    writer.on('finish', () => resolve());
    stream.pipe(writer);
  });

  await fs.rename(tempPath, finalPath);

  return {
    status: 'success',
    filePath: finalPath,
    fileName: path.basename(finalPath),
    downloadedBytes,
  };
}

