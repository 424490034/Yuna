/**
 * 分享包上传服务
 *
 * 口径：
 * - 本地落点固定在应用数据目录的分享子目录，文件名取校验和前缀；
 * - gist 走 GitHub API，断网与拒绝明确区分并在核心层回退本地；
 * - 令牌只作为请求头参与内存调用，不写日志、不回显。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { uploadSharePackage } from './shareUploadCore';
import {
  ShareGistUploadError,
  type ShareUploadInput,
  type ShareUploadResult,
} from './shareUploadTypes';

/** 服务依赖 */
export interface ShareUploadServiceOptions {
  /** 应用数据目录 */
  dataDirectory: string;
  /** 读取安全存储中的 gist 令牌 */
  readGistToken(): Promise<string | undefined>;
  /** 网络实现（测试注入） */
  fetchImpl?: typeof fetch;
  /** GitHub API 根地址（测试注入） */
  gistApiUrl?: string;
}

/** 分享包本地目录名 */
const SHARE_DIR_NAME = 'yuna-shares';

/** gist 文件名 */
const GIST_FILE_NAME = 'session.yshare.txt';

/** 网络请求超时（毫秒） */
const UPLOAD_TIMEOUT_MS = 15_000;

/** 默认 GitHub gist API */
const DEFAULT_GIST_API = 'https://api.github.com/gists';

/** 校验可用的 gist 页面地址 */
function asGistUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  return /^https:\/\/gist\.github\.com\/[^\s]+$/.test(value) ? value : undefined;
}

/**
 * 创建分享包上传服务
 *
 * @param options 服务依赖
 * @returns 上传入口
 */
export function createShareUploadService(options: ShareUploadServiceOptions): {
  upload(input: ShareUploadInput): Promise<ShareUploadResult>;
} {
  const shareDirectory = path.join(options.dataDirectory, SHARE_DIR_NAME);
  const fetchImpl = options.fetchImpl ?? fetch;
  const apiUrl = options.gistApiUrl ?? DEFAULT_GIST_API;
  return {
    async upload(input: ShareUploadInput): Promise<ShareUploadResult> {
      return uploadSharePackage(input, {
        async writeLocal({ checksum, text }): Promise<string> {
          const file = path.join(shareDirectory, `${checksum.slice(0, 32)}.yshare`);
          await fs.mkdir(shareDirectory, { recursive: true });
          await fs.writeFile(file, text, 'utf8');
          return file;
        },
        async uploadGist({ token, text }): Promise<string> {
          let response: Response;
          try {
            response = await fetchImpl(apiUrl, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/vnd.github+json',
                'Content-Type': 'application/json',
                'X-GitHub-Api-Version': '2022-11-28',
              },
              body: JSON.stringify({
                description: 'yuna session share',
                public: false,
                files: { [GIST_FILE_NAME]: { content: text } },
              }),
              signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
            });
          } catch (error) {
            const detail = error instanceof Error ? error.message : '网络请求失败';
            throw new ShareGistUploadError('network', detail);
          }
          if (!response.ok) {
            throw new ShareGistUploadError('rejected', `HTTP ${response.status}`);
          }
          const body: unknown = await response.json().catch(() => null);
          const url = body && typeof body === 'object'
            ? asGistUrl((body as { html_url?: unknown }).html_url)
            : undefined;
          if (!url) {
            throw new ShareGistUploadError('rejected', '响应缺少 gist 地址');
          }
          return url;
        },
        async readGistToken(): Promise<string | undefined> {
          return options.readGistToken();
        },
      });
    },
  };
}
