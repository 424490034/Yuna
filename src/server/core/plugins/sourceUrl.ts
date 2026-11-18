import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PluginError } from './errors';
import {
  MAX_PLUGIN_SOURCE_BYTES,
  MAX_PLUGIN_SOURCE_REDIRECTS,
  PLUGIN_SOURCE_TIMEOUT_MS,
  assertPluginSourceUrl,
  cancelSourceBody,
  isSourceRedirect,
  resolveSourceExtension,
  type PluginResolveHost,
} from './sourceUrlGuard';

/**
 * 写入受限响应体到临时文件
 * @param response 响应
 * @param filePath 目标文件
 * @param maxBytes 大小上限
 * @returns 写入字节数
 */
const writeBoundedBody = async (
  response: Response,
  filePath: string,
  maxBytes: number,
): Promise<number> => {
  const contentLength = response.headers.get('content-length')?.trim();
  if (contentLength && /^\d+$/.test(contentLength)) {
    if (Number(contentLength) > maxBytes) {
      await cancelSourceBody(response);
      throw new PluginError(
        'PLUGIN_SOURCE_TOO_LARGE',
        413,
        `插件包超过大小上限 ${maxBytes} 字节`,
      );
    }
  }
  if (!response.body) {
    throw new PluginError(
      'PLUGIN_SOURCE_DOWNLOAD_FAILED',
      502,
      '插件包响应为空',
    );
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  let finished = false;
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PluginError(
          'PLUGIN_SOURCE_TOO_LARGE',
          413,
          `插件包超过大小上限 ${maxBytes} 字节`,
        );
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (total === 0) {
    throw new PluginError('PLUGIN_SOURCE_DOWNLOAD_FAILED', 502, '插件包为空');
  }
  await fsp.writeFile(filePath, Buffer.concat(chunks, total));
  return total;
};

/** 下载参数 */
export interface DownloadPluginSourceOptions {
  /** 来源地址 */
  url: string;
  /** 临时目录 */
  directory: string;
  /** 请求实现 */
  fetchImpl?: typeof fetch;
  /** 主机解析 */
  resolveHost?: PluginResolveHost;
  /** 大小上限 */
  maxBytes?: number;
  /** 最大重定向次数 */
  maxRedirects?: number;
}

/** 下载结果 */
export interface DownloadedPluginSource {
  /** 临时文件路径 */
  filePath: string;
  /** 实际字节数 */
  bytes: number;
  /** 最终地址 */
  finalUrl: string;
}

/**
 * 下载远程插件包并校验大小与重定向
 * @param options 下载参数
 * @returns 临时文件与校验结果
 */
export const downloadPluginSourceUrl = async ({
  url,
  directory,
  fetchImpl = fetch,
  resolveHost,
  maxBytes = MAX_PLUGIN_SOURCE_BYTES,
  maxRedirects = MAX_PLUGIN_SOURCE_REDIRECTS,
}: DownloadPluginSourceOptions): Promise<DownloadedPluginSource> => {
  let current = url;
  let redirects = 0;
  for (;;) {
    const parsed = await assertPluginSourceUrl(current, resolveHost);
    let response: Response;
    try {
      response = await fetchImpl(parsed, {
        redirect: 'manual',
        signal: AbortSignal.timeout(PLUGIN_SOURCE_TIMEOUT_MS),
      });
    } catch (error) {
      throw new PluginError(
        'PLUGIN_SOURCE_DOWNLOAD_FAILED',
        502,
        `插件包下载失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    if (isSourceRedirect(response.status)) {
      if (redirects >= maxRedirects) {
        await cancelSourceBody(response);
        throw new PluginError(
          'PLUGIN_SOURCE_REDIRECT_LIMIT',
          400,
          `插件包重定向次数超过上限 ${maxRedirects}`,
        );
      }
      const location = response.headers.get('location');
      await cancelSourceBody(response);
      if (!location) {
        throw new PluginError(
          'PLUGIN_SOURCE_DOWNLOAD_FAILED',
          502,
          '插件包重定向缺少目标地址',
        );
      }
      current = new URL(location, current).toString();
      redirects += 1;
      continue;
    }
    if (!response.ok) {
      await cancelSourceBody(response);
      throw new PluginError(
        'PLUGIN_SOURCE_DOWNLOAD_FAILED',
        502,
        `插件包下载失败：HTTP ${response.status}`,
      );
    }
    await fsp.mkdir(directory, { recursive: true });
    const filePath = path.join(
      directory,
      `url-${randomUUID()}${resolveSourceExtension(parsed)}`,
    );
    try {
      const bytes = await writeBoundedBody(response, filePath, maxBytes);
      return { filePath, bytes, finalUrl: current };
    } catch (error) {
      await fsp.rm(filePath, { force: true }).catch(() => undefined);
      throw error;
    }
  }
};
