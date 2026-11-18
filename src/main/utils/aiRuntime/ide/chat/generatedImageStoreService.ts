/**
 * generatedImageStoreService — 生成图片落盘服务层。
 *
 * 职责：下载远程生成结果或解码 base64，按文件头识别格式后原子写入目标目录；
 * 失败按类别返回可读说明，不留下半成品文件。
 */

import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import * as path from 'node:path';

import {
  buildGeneratedImageFileName,
  GENERATED_IMAGE_MAX_BYTES,
  parseGeneratedImageSource,
  sniffGeneratedImageBytes,
} from './generatedImageStoreCore';

/** 下载函数（测试可注入） */
export type GeneratedImageFetch = (url: string, init?: RequestInit) => Promise<Response>;

/** 落盘入参 */
export interface PersistGeneratedImageInput {
  /** 来源（data URL / base64 / http(s) 地址） */
  source: string;
  /** 目标目录 */
  dir: string;
  /** 名称种子（缺省 generated-image） */
  id?: string;
  /** 字节上限 */
  maxBytes?: number;
  /** 下载超时（毫秒） */
  timeoutMs?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 下载实现（测试注入） */
  fetchImpl?: GeneratedImageFetch;
}

/** 落盘成功 */
export interface PersistGeneratedImageSuccess {
  /** 是否成功 */
  ok: true;
  /** 文件绝对路径 */
  path: string;
  /** 文件头识别出的 MIME */
  mimeType: string;
  /** 字节数 */
  bytes: number;
}

/** 落盘失败类别 */
export type PersistGeneratedImageErrorKind =
  | 'empty'
  | 'too-large'
  | 'unsupported-format'
  | 'fetch-failed'
  | 'write-failed';

/** 落盘失败 */
export interface PersistGeneratedImageFailure {
  /** 是否成功 */
  ok: false;
  /** 失败类别 */
  kind: PersistGeneratedImageErrorKind;
  /** 可读说明 */
  detail: string;
}

/** 落盘结果 */
export type PersistGeneratedImageResult =
  | PersistGeneratedImageSuccess
  | PersistGeneratedImageFailure;

/** 默认下载超时（30 秒） */
const DEFAULT_TIMEOUT_MS = 30_000;

/** 判断是否远程地址 */
function isRemoteSource(source: string): boolean {
  return /^https?:\/\//i.test(source.trim());
}

/** 下载远程图片字节 */
async function downloadImage(
  input: PersistGeneratedImageInput,
  maxBytes: number,
): Promise<{ ok: true; data: Buffer } | PersistGeneratedImageFailure> {
  const fetchImpl = input.fetchImpl ?? ((url: string, init?: RequestInit) => fetch(url, init));
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  // info 超时与外部取消都转为中止信号，避免下载悬挂占用生成结果落盘
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = (): void => controller.abort();
  input.signal?.addEventListener('abort', onAbort, { once: true });
  /** 释放超时与取消监听 */
  const cleanup = (): void => {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', onAbort);
  };
  let response: Response;
  try {
    response = await fetchImpl(input.source.trim(), { signal: controller.signal });
  } catch (error) {
    cleanup();
    return {
      ok: false,
      kind: 'fetch-failed',
      detail: controller.signal.aborted
        ? `生成图片下载超时或已取消（${timeoutMs}ms）`
        : `生成图片下载失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (!response.ok) {
    cleanup();
    return {
      ok: false,
      kind: 'fetch-failed',
      detail: `生成图片下载失败：HTTP ${response.status}`,
    };
  }
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    cleanup();
    return {
      ok: false,
      kind: 'too-large',
      detail: `生成图片 ${declared} 字节超过上限 ${maxBytes} 字节`,
    };
  }
  try {
    const data = Buffer.from(await response.arrayBuffer());
    cleanup();
    return { ok: true, data };
  } catch (error) {
    cleanup();
    return {
      ok: false,
      kind: 'fetch-failed',
      detail: `生成图片读取失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * 落盘生成图片
 *
 * @param input 落盘入参
 * @returns 落盘结果
 */
export async function persistGeneratedImage(
  input: PersistGeneratedImageInput,
): Promise<PersistGeneratedImageResult> {
  const maxBytes = input.maxBytes ?? GENERATED_IMAGE_MAX_BYTES;
  if (input.signal?.aborted) {
    return { ok: false, kind: 'fetch-failed', detail: '生成图片落盘已取消' };
  }
  const parsed = isRemoteSource(input.source)
    ? await downloadImage(input, maxBytes).then((downloaded) =>
        downloaded.ok ? sniffGeneratedImageBytes(downloaded.data, { maxBytes }) : downloaded,
      )
    : parseGeneratedImageSource(input.source, { maxBytes });
  if (!parsed.ok) {
    return { ok: false, kind: parsed.kind, detail: parsed.detail };
  }

  const fileName = buildGeneratedImageFileName(input.id ?? 'generated-image', parsed.mimeType);
  const filePath = path.join(input.dir, fileName);
  const tempPath = path.join(input.dir, `.${fileName}.tmp-${randomUUID()}`);
  try {
    await mkdir(input.dir, { recursive: true });
    await writeFile(tempPath, parsed.data);
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    return {
      ok: false,
      kind: 'write-failed',
      detail: `生成图片写入失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return { ok: true, path: filePath, mimeType: parsed.mimeType, bytes: parsed.data.length };
}
