/**
 * 语音资源下载：写入 `<dest>.part`，校验大小与 sha256 后改名到目标位置；HF 文件信息与 whisper.cpp 发布资产挑选。
 */
import { createHash } from 'node:crypto';
import { createWriteStream, promises as fs } from 'node:fs';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HF_ORIGIN, toHfMirrorUrl } from './hfMirror';

// 下载选项
export interface DownloadOptions {
  url: string;
  dest: string;
  // 期望的 sha256（小写 hex）
  sha256?: string | null;
  size?: number | null;
  onProgress?: (done: number, total: number | null) => void;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

// 下载一个文件
export async function downloadFile(o: DownloadOptions): Promise<void> {
  const f = o.fetch ?? fetch;
  const res = await f(o.url, { signal: o.signal, headers: { 'User-Agent': 'local-llm' } });
  if (!res.ok || !res.body) throw new Error(`Download failed: ${res.status} ${res.statusText}`.trim());
  const total = Number(res.headers.get('content-length')) || o.size || null;
  const part = `${o.dest}.part`;
  const hash = createHash('sha256');
  let done = 0;
  let last = 0;
  const counter = new TransformCounter((chunk) => {
    hash.update(chunk);
    done += chunk.length;
    if (Date.now() - last > 250) {
      last = Date.now();
      o.onProgress?.(done, total);
    }
  });
  try {
    await pipeline(
      Readable.fromWeb(
        res.body as unknown as import('node:stream/web').ReadableStream,
      ),
      counter,
      createWriteStream(part),
      { signal: o.signal },
    );
    if (o.size && done !== o.size) {
      throw new Error(`The download is ${done} bytes, not the expected ${o.size}.`);
    }
    const got = hash.digest('hex');
    if (o.sha256 && got !== o.sha256.toLowerCase()) {
      throw new Error('The download does not match its checksum; it was deleted.');
    }
    await fs.rename(part, o.dest);
    o.onProgress?.(done, total);
  } catch (error) {
    await fs.rm(part, { force: true }).catch(() => undefined);
    throw error;
  }
}

// 计数并计算哈希的 Transform
class TransformCounter extends Transform {
  constructor(private readonly see: (chunk: Buffer) => void) {
    super();
  }
  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback): void {
    this.see(chunk);
    cb(null, chunk);
  }
}

// HF 文件的 URL、sha256 与大小（从重定向的 x-linked-etag / x-linked-size 头读）
export async function hfFileInfo(
  repo: string,
  file: string,
  f: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ url: string; sha256: string | null; size: number | null }> {
  const pathPart = file.split('/').map(encodeURIComponent).join('/');
  const url = `${HF_ORIGIN}/${repo}/resolve/main/${pathPart}`;
  const probe = (target: string): Promise<Response> =>
    f(target, {
      method: 'HEAD',
      redirect: 'manual',
      signal,
      headers: { 'User-Agent': 'local-llm' },
    });
  let res: Response;
  try {
    res = await probe(url);
    // 主域拿不到元信息时回退镜像域
    if (!res.headers.get('x-linked-etag') && !res.headers.get('x-linked-size') && !res.ok) {
      const mirror = toHfMirrorUrl(url);
      if (mirror !== url) {
        res = await probe(mirror);
        return buildInfo(mirror, res);
      }
    }
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    const mirror = toHfMirrorUrl(url);
    if (mirror === url) {
      throw error;
    }
    res = await probe(mirror);
    return buildInfo(mirror, res);
  }
  return buildInfo(url, res);
}

// 从响应头提取文件元信息
function buildInfo(url: string, res: Response): { url: string; sha256: string | null; size: number | null } {
  const etag = (res.headers.get('x-linked-etag') ?? '').replace(/"/g, '');
  const size = Number(res.headers.get('x-linked-size')) || null;
  return { url, sha256: /^[0-9a-f]{64}$/i.test(etag) ? etag.toLowerCase() : null, size };
}

// 发布资产
export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
  sha256: string | null;
}

// 挑选 whisper.cpp 的 Windows 发布资产（CUDA 或 CPU）
export function pickWhisperAsset(
  assets: { name: string; browser_download_url: string; size: number; digest?: string | null }[],
  gpu: boolean,
): ReleaseAsset | null {
  const cpu = (n: string): boolean => /^whisper-bin-x64\.zip$/i.test(n);
  const cuda = (n: string): boolean => /^whisper-cublas-[\d.]+-bin-x64\.zip$/i.test(n);
  const list = assets.filter((a) => (gpu ? cuda(a.name) : cpu(a.name)));
  list.sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  const a = list[0];
  if (!a) return null;
  const digest = (a.digest ?? '').replace(/^sha256:/i, '');
  return {
    name: a.name,
    url: a.browser_download_url,
    size: a.size,
    sha256: /^[0-9a-f]{64}$/i.test(digest) ? digest.toLowerCase() : null,
  };
}

// 解析 GitHub release 网页的 expanded_assets 列表（API 限流或返回无资产时兜底）
export function parseWhisperExpandedAssets(html: string, gpu: boolean, tag: string): ReleaseAsset | null {
  const tagClean = tag.replace(/[^\w.-]/g, '');
  if (!tagClean) return null;
  const cpu = (n: string): boolean => /^whisper-bin-x64\.zip$/i.test(n);
  const cuda = (n: string): boolean => /^whisper-cublas-[\d.]+-bin-x64\.zip$/i.test(n);
  const names: string[] = [];
  const re = /href="([^"]+\.zip)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const name = m[1].split('/').pop() ?? '';
    if ((gpu ? cuda(name) : cpu(name)) && !names.includes(name)) names.push(name);
  }
  if (!names.length) return null;
  const name = names[0];
  return {
    name,
    url: `https://github.com/ggml-org/whisper.cpp/releases/download/${encodeURIComponent(tagClean)}/${encodeURIComponent(name)}`,
    size: 0,
    sha256: null,
  };
}
