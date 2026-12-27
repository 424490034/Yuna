/**
 * GitHub Releases REST 客户端（仅覆盖发版所需接口）。
 * 使用 node:https 为每个请求建立独立连接并流式上传 1GB 级安装包，
 * 避免发版期间 git push 阻塞事件循环后复用陈旧连接导致网络请求失败。
 */
import { createReadStream, statSync } from 'node:fs';
import { request as httpsRequest, type RequestOptions } from 'node:https';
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

/** GitHub API 支持的请求方法 */
type GitHubHttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** 待流式上传的本地文件 */
interface FileUploadBody {
  /** 本地文件绝对路径 */
  filePath: string;
}

/** 单次 HTTPS 请求入参 */
interface HttpsRequestInput {
  /** HTTP 请求方法 */
  method: GitHubHttpMethod;
  /** 完整请求地址 */
  url: string;
  /** 请求头集合 */
  headers: Record<string, string>;
  /** JSON 文本或本地文件流 */
  body?: string | FileUploadBody;
  /** 套接字空闲超时毫秒数；缺省不设超时 */
  timeoutMs?: number;
}

/** 单次 HTTPS 请求响应 */
interface HttpsRequestResult {
  /** HTTP 是否成功 */
  ok: boolean;
  /** HTTP 状态码 */
  status: number;
  /** 响应原文 */
  rawText: string;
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

/** 解析响应文本：空响应返回 null，非 JSON 时保留原文 */
function parseResponseText(rawText: string): unknown {
  if (rawText.length === 0) {
    return null;
  }
  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    return rawText;
  }
}

/**
 * 发送单次 HTTPS 请求。
 * 显式使用 agent:false 禁止连接池复用，确保 git push 长时间阻塞返回后仍使用新连接。
 */
function requestHttps(input: HttpsRequestInput): Promise<HttpsRequestResult> {
  return new Promise((resolve, reject) => {
    const target = new URL(input.url);
    const options: RequestOptions = {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: `${target.pathname}${target.search}`,
      method: input.method,
      headers: input.headers,
      agent: false,
    };
    if (input.timeoutMs !== undefined) {
      options.timeout = input.timeoutMs;
    }

    // 请求只结算一次，防止超时与响应事件重复触发
    let settled = false;
    // 上传时的本地文件读取流，请求失败时需要主动销毁
    let fileStream: ReturnType<typeof createReadStream> | undefined;

    // 以单次结算方式向上抛出网络错误
    const fail = (error: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    };

    const request = httpsRequest(options, (response) => {
      const chunks: string[] = [];
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => chunks.push(chunk));
      response.on('error', (error: Error) => fail(error));
      response.on('end', () => {
        if (settled) {
          return;
        }
        settled = true;
        const status = response.statusCode ?? 0;
        resolve({
          ok: status >= 200 && status < 300,
          status,
          rawText: chunks.join(''),
        });
      });
    });

    request.on('timeout', () => {
      request.destroy(
        new Error(`请求 GitHub 超时（${input.timeoutMs ?? 0}ms）：${input.method} ${target.pathname}`),
      );
    });
    request.on('error', (error: Error) => {
      fileStream?.destroy();
      fail(error);
    });

    if (typeof input.body === 'string') {
      request.end(input.body);
      return;
    }
    if (input.body) {
      fileStream = createReadStream(input.body.filePath);
      fileStream.on('error', (error: Error) => request.destroy(error));
      fileStream.pipe(request);
      return;
    }
    request.end();
  });
}

/** 发送 JSON 请求；网络异常向上抛出，HTTP 错误留给调用方判定 */
async function requestJson(input: {
  token: string;
  method: GitHubHttpMethod;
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
  const response = await requestHttps({
    method: input.method,
    url: `${API_BASE}${input.path}`,
    headers,
    body,
    timeoutMs: 30_000,
  });
  const payload = parseResponseText(response.rawText);
  return {
    ok: response.ok,
    status: response.status,
    payload,
    detail: describeFailure(payload, response.rawText),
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
      const response = await requestHttps({
        method: 'POST',
        url: `${UPLOAD_BASE}${repositoryPath}/releases/${inputAsset.releaseId}/assets?name=${encodeURIComponent(inputAsset.name)}`,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(size),
        },
        body: { filePath: inputAsset.path },
        timeoutMs: 1_800_000,
      });
      const payload = parseResponseText(response.rawText);
      if (!response.ok) {
        throw new Error(
          `上传资产 ${inputAsset.name} 失败（HTTP ${response.status}）：${describeFailure(payload, response.rawText) || '无错误信息'}`,
        );
      }
      return parseAsset(payload);
    },
  };
}
