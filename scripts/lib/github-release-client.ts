/**
 * GitHub Releases REST 客户端（仅覆盖发版所需接口）。
 * 使用 Node 内置 fetch 与 openAsBlob，以 Blob 方式上传 1GB 级安装包。
 */
import { openAsBlob, statSync } from 'node:fs';
import type {
  GitHubReleaseAsset,
  GitHubReleaseInfo,
  GitHubRepository,
  ReleaseApi,
} from './release-win-core';

/** GitHub REST API 基址 */
const API_BASE = 'https://api.github.com';

/** GitHub 资产上传 API 基址 */
const UPLOAD_BASE = 'https://uploads.github.com';

/** GitHub API 版本请求头值 */
const GITHUB_API_VERSION = '2022-11-28';

/** 发版脚本统一 User-Agent */
const USER_AGENT = 'yuna-release-win';

/** 普通 JSON 请求的结果 */
interface GitHubJsonResult {
  /** HTTP 是否成功 */
  ok: boolean;
  /** HTTP 状态码 */
  status: number;
  /** 已解析响应体（JSON 失败时保留文本） */
  payload: unknown;
  /** 可读错误详情 */
  detail: string;
}

/** 发版所需客户端：在 ReleaseApi 之外提供写权限预检 */
export interface GitHubReleaseClient extends ReleaseApi {
  /** 校验 token 能访问仓库并具有写权限 */
  verifyAccess(): Promise<void>;
}

/** 将未知值收窄为对象记录 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 提取 GitHub 错误消息，缺失时截取响应原文 */
function describeFailure(payload: unknown, rawText: string): string {
  const record = asRecord(payload);
  if (record && typeof record.message === 'string' && record.message.length > 0) {
    return record.message;
  }
  return rawText.slice(0, 300);
}

/** 解析 GitHub 资产载荷 */
function parseAsset(payload: unknown): GitHubReleaseAsset {
  const record = asRecord(payload);
  if (!record || typeof record.id !== 'number' || typeof record.name !== 'string') {
    throw new Error('GitHub API 返回的 release 资产结构非法');
  }
  return { id: record.id, name: record.name };
}

/** 解析 GitHub release 载荷 */
function parseRelease(payload: unknown): GitHubReleaseInfo {
  const record = asRecord(payload);
  if (
    !record ||
    typeof record.id !== 'number' ||
    typeof record.html_url !== 'string' ||
    !Array.isArray(record.assets)
  ) {
    throw new Error('GitHub API 返回的 release 结构非法');
  }
  return {
    id: record.id,
    htmlUrl: record.html_url,
    body: typeof record.body === 'string' ? record.body : '',
    assets: record.assets.map((asset) => parseAsset(asset)),
  };
}

/** 发送 JSON 请求；网络异常向上抛出，HTTP 错误留给调用方判定 */
async function requestJson(input: {
  token: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
}): Promise<GitHubJsonResult> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${input.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': USER_AGENT,
  };
  let body: string | undefined;
  if (input.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(input.body);
  }
  const response = await fetch(`${API_BASE}${input.path}`, {
    method: input.method,
    headers,
    body,
    signal: AbortSignal.timeout(30_000),
  });
  const rawText = await response.text();
  let payload: unknown = null;
  if (rawText.length > 0) {
    try {
      payload = JSON.parse(rawText) as unknown;
    } catch {
      payload = rawText;
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    payload,
    detail: describeFailure(payload, rawText),
  };
}

/** 断言 JSON 请求成功并返回载荷；失败时抛出带操作名的可读错误 */
function requireSuccess(result: GitHubJsonResult, action: string): unknown {
  if (!result.ok) {
    throw new Error(`GitHub API ${action}失败（HTTP ${result.status}）：${result.detail || '无错误信息'}`);
  }
  return result.payload;
}

/** 创建 GitHub Releases 客户端 */
export function createGitHubReleaseClient(input: {
  token: string;
  repository: GitHubRepository;
}): GitHubReleaseClient {
  const { token, repository } = input;
  const repositoryPath = `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`;

  return {
    async verifyAccess(): Promise<void> {
      const payload = requireSuccess(
        await requestJson({ token, method: 'GET', path: repositoryPath }),
        '校验仓库访问权限',
      );
      const permissions = asRecord(asRecord(payload)?.permissions);
      if (permissions && permissions.push === false) {
        throw new Error('GitHub token 缺少该仓库的写权限（permissions.push=false）');
      }
    },

    async getReleaseByTag(tag: string): Promise<GitHubReleaseInfo | null> {
      const result = await requestJson({
        token,
        method: 'GET',
        path: `${repositoryPath}/releases/tags/${encodeURIComponent(tag)}`,
      });
      if (result.status === 404) {
        return null;
      }
      return parseRelease(requireSuccess(result, `查询 ${tag} 的 release `));
    },

    async createRelease(inputRelease: {
      tag: string;
      targetCommitish: string;
      body: string;
    }): Promise<GitHubReleaseInfo> {
      const payload = requireSuccess(
        await requestJson({
          token,
          method: 'POST',
          path: `${repositoryPath}/releases`,
          body: {
            tag_name: inputRelease.tag,
            target_commitish: inputRelease.targetCommitish,
            name: inputRelease.tag,
            body: inputRelease.body,
            draft: false,
            prerelease: false,
          },
        }),
        `创建 release ${inputRelease.tag} `,
      );
      return parseRelease(payload);
    },

    async updateRelease(inputRelease: {
      releaseId: number;
      body: string;
    }): Promise<GitHubReleaseInfo> {
      const payload = requireSuccess(
        await requestJson({
          token,
          method: 'PATCH',
          path: `${repositoryPath}/releases/${inputRelease.releaseId}`,
          body: {
            body: inputRelease.body,
          },
        }),
        `更新 release ${inputRelease.releaseId} 的发版文档`,
      );
      return parseRelease(payload);
    },

    async deleteAsset(assetId: number): Promise<void> {
      const result = await requestJson({
        token,
        method: 'DELETE',
        path: `${repositoryPath}/releases/assets/${assetId}`,
      });
      if (result.status === 404) {
        return;
      }
      requireSuccess(result, `删除资产 ${assetId} `);
    },

    async uploadAsset(inputAsset: {
      releaseId: number;
      name: string;
      path: string;
    }): Promise<GitHubReleaseAsset> {
      const size = statSync(inputAsset.path).size;
      const blob = await openAsBlob(inputAsset.path, { type: 'application/octet-stream' });
      const response = await fetch(
        `${UPLOAD_BASE}${repositoryPath}/releases/${inputAsset.releaseId}/assets?name=${encodeURIComponent(inputAsset.name)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': GITHUB_API_VERSION,
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(size),
          },
          body: blob,
        },
      );
      const rawText = await response.text();
      let payload: unknown = null;
      if (rawText.length > 0) {
        try {
          payload = JSON.parse(rawText) as unknown;
        } catch {
          payload = rawText;
        }
      }
      if (!response.ok) {
        throw new Error(
          `上传资产 ${inputAsset.name} 失败（HTTP ${response.status}）：${describeFailure(payload, rawText) || '无错误信息'}`,
        );
      }
      return parseAsset(payload);
    },
  };
}
