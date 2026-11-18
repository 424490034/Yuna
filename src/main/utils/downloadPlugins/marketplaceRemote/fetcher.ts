import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isHttpsUrl } from './schema';
import { assertPublicRemoteUrl, type ResolveHost } from './urlGuard';
import type {
  MarketplaceIndexEntry,
  MarketplacePackageRef,
} from './types';

/** 远程插件包最大字节数 */
export const MAX_REMOTE_PACKAGE_BYTES = 5 * 1024 * 1024;

/** 最大 HTTPS 重定向次数 */
export const MAX_REMOTE_PACKAGE_REDIRECTS = 5;

/** 远程插件包下载结果 */
export interface RemotePackageDownload {
  /** 临时文件路径 */
  filePath: string;
  /** 实际字节数 */
  bytes: number;
  /** SHA-256 摘要 */
  sha256: string;
}

/** 远程插件包下载参数 */
export interface DownloadRemotePackageOptions {
  /** 索引条目 */
  entry: MarketplaceIndexEntry;
  /** 暂存目录 */
  stagingDir: string;
  /** 可注入的 fetch */
  fetchImpl?: typeof fetch;
  /** 可注入的主机解析 */
  resolveHost?: ResolveHost;
  /** 下载超时（毫秒），未设置表示不限制 */
  timeoutMs?: number;
}

/** 判断是否为重定向状态 */
const isRedirect = (status: number): boolean =>
  status === 301 || status === 302 || status === 303 || status === 307 || status === 308;

/** 取消响应体 */
const cancelBody = async (response: Response): Promise<void> => {
  await response.body?.cancel().catch(() => undefined);
};

/** 创建安全文件名片段 */
const toSlug = (value: string): string => {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 48);
  return slug || 'package';
};

/**
 * 构造安全的包文件名
 * @param id 插件标识
 * @param version 插件版本
 * @param url 包地址
 * @returns 安全文件名
 */
export const buildRemotePackageFileName = (
  id: string,
  version: string,
  url: string,
): string => {
  const pathname = new URL(url).pathname.toLowerCase();
  const extension = pathname.endsWith('.yunaext') ? '.yunaext' : '.zip';
  return `${toSlug(id)}-${toSlug(version)}${extension}`;
};

/** 读取并校验响应体 */
const readAndWritePackage = async ({
  response,
  entry,
  packageRef,
  stagingDir,
}: {
  response: Response;
  entry: MarketplaceIndexEntry;
  packageRef: MarketplacePackageRef;
  stagingDir: string;
}): Promise<RemotePackageDownload> => {
  const declaredSize = packageRef.size;
  const contentLength = response.headers.get('content-length')?.trim();
  if (contentLength && /^\d+$/.test(contentLength)) {
    const declared = Number(contentLength);
    if (declared > MAX_REMOTE_PACKAGE_BYTES || declared > declaredSize) {
      await cancelBody(response);
      throw new Error('远程插件包体积超过限制');
    }
  }
  if (!response.body) {
    throw new Error('远程插件包响应为空');
  }

  const reader = response.body.getReader();
  const hash = createHash('sha256');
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
      if (total > MAX_REMOTE_PACKAGE_BYTES || total > declaredSize) {
        await reader.cancel().catch(() => undefined);
        throw new Error(
          total > MAX_REMOTE_PACKAGE_BYTES
            ? '远程插件包体积超过限制'
            : '远程插件包体积与索引不一致',
        );
      }
      const chunk = Buffer.from(value);
      hash.update(chunk);
      chunks.push(chunk);
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }

  if (total !== declaredSize) {
    throw new Error('远程插件包体积与索引不一致');
  }
  const sha256 = hash.digest('hex');
  if (sha256.toLowerCase() !== packageRef.sha256.toLowerCase()) {
    throw new Error('远程插件包摘要校验失败');
  }

  await fsp.mkdir(stagingDir, { recursive: true });
  const filePath = path.join(
    stagingDir,
    buildRemotePackageFileName(entry.id, entry.version, packageRef.url),
  );
  try {
    await fsp.writeFile(filePath, Buffer.concat(chunks, total));
  } catch (error) {
    await fsp.rm(filePath, { force: true }).catch(() => undefined);
    throw error;
  }
  return { filePath, bytes: total, sha256 };
};

/**
 * 下载并校验远程插件包
 * @param options 下载参数
 * @returns 临时文件与校验结果
 */
export const downloadRemotePackage = async ({
  entry,
  stagingDir,
  fetchImpl = fetch,
  resolveHost,
  timeoutMs = 0,
}: DownloadRemotePackageOptions): Promise<RemotePackageDownload> => {
  const packageRef = entry.package;
  if (!packageRef || !isHttpsUrl(packageRef.url)) {
    throw new Error('远程插件包地址必须使用 HTTPS');
  }
  if (
    !Number.isSafeInteger(packageRef.size) ||
    packageRef.size <= 0 ||
    packageRef.size > MAX_REMOTE_PACKAGE_BYTES
  ) {
    throw new Error('远程插件包体积超过限制');
  }

  let currentUrl = packageRef.url;
  let redirects = 0;
  while (redirects <= MAX_REMOTE_PACKAGE_REDIRECTS) {
    await assertPublicRemoteUrl(currentUrl, resolveHost);
    const response = await fetchImpl(currentUrl, {
      redirect: 'manual',
      ...(timeoutMs > 0
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : {}),
    });
    if (isRedirect(response.status)) {
      if (redirects === MAX_REMOTE_PACKAGE_REDIRECTS) {
        await cancelBody(response);
        throw new Error('远程插件包重定向次数超过限制');
      }
      const location = response.headers.get('location');
      await cancelBody(response);
      if (!location) {
        throw new Error('远程插件包重定向缺少目标地址');
      }
      currentUrl = new URL(location, currentUrl).toString();
      if (!isHttpsUrl(currentUrl)) {
        throw new Error('远程插件包重定向必须使用 HTTPS');
      }
      redirects += 1;
      continue;
    }
    if (!response.ok) {
      await cancelBody(response);
      throw new Error(`远程插件包下载失败：${response.status}`);
    }
    return readAndWritePackage({ response, entry, packageRef, stagingDir });
  }
  throw new Error('远程插件包重定向次数超过限制');
};
