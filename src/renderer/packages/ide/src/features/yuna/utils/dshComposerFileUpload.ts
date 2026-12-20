/**
 * 组合器大附件后台流式上传适配器。
 *
 * 复用官方客户端上传运行时的公共 post 传输面，把 Blob/ReadableStream 按块送主进程，
 * 避免整文件 FileReader 与 base64 双份常驻内存。
 */

import type { Context } from '@deepseek-ai/cordis';
import { bytesToBase64 } from '@deepseek-ai/dsh-util-crypto';
import { FileUploadRuntime } from '@deepseek-ai/dsh-client-file-upload/src/client/runtime.ts';
import type { ComposerImageMeta } from '../utils/composerSegments';

/** 宿主附件上传接口响应 */
export interface YunaStreamedAttachmentResult {
	ok?: boolean;
	relPath?: string;
	attachmentId?: string;
	source?: 'uploaded-attachment';
	name?: string;
	error?: string;
	imageMeta?: ComposerImageMeta;
}

/** 上传进度观察者 */
export type YunaUploadProgress = (progress: { readonly loaded: number; readonly total?: number }) => void;

/** 本地上传运行时请求与响应类型 */
type UploadRequest = Parameters<FileUploadRuntime['post']>[0];
type UploadResponse = Awaited<ReturnType<FileUploadRuntime['post']>>;

/** 最小 Cordis 上下文：运行时仅需登记服务，传输由本适配器覆盖 */
function createRuntimeContext(): Context {
	return {
		reflect: { provide: () => undefined },
		remote: {
			fileUploads: {
				upload: async () => ({ ok: false, error: { code: 'gateway/unavailable', message: 'unused', details: {} } }),
			},
		},
	} as unknown as Context;
}

/** 读取上传请求查询参数 */
function parseUploadName(requestPath: string): string {
	const queryIndex = requestPath.indexOf('?');
	if (queryIndex < 0) return 'attachment';
	return new URLSearchParams(requestPath.slice(queryIndex + 1)).get('name')?.trim() || 'attachment';
}

/** 旧 Blob 没有 arrayBuffer 时以 FileReader 读取，作为非流环境的兼容回退 */
function readBlobBytes(body: Blob): Promise<Uint8Array> {
  if (typeof body.arrayBuffer === 'function') {
    return body.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('blob-read-failed'));
    reader.readAsArrayBuffer(body);
  });
}

/** 按块读取 Blob 或 ReadableStream；缺少 Blob.stream 的旧 WebView 以有界切片回退 */
async function* readUploadChunks(
  body: UploadRequest['body'],
): AsyncGenerator<Uint8Array, void, void> {
  if (body instanceof Blob) {
    if (typeof body.stream === 'function') {
      const reader = body.stream().getReader();
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) return;
          const chunkSize = 64 * 1024;
          for (let offset = 0; offset < part.value.byteLength; offset += chunkSize) {
            yield part.value.subarray(offset, Math.min(part.value.byteLength, offset + chunkSize));
          }
        }
      } finally {
        reader.releaseLock();
      }
    }
    const bytes = await readBlobBytes(body);
    const chunkSize = 64 * 1024;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      yield bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    }
    return;
  }
  const reader = body.getReader();
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return;
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < part.value.byteLength; offset += chunkSize) {
        yield part.value.subarray(offset, Math.min(part.value.byteLength, offset + chunkSize));
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** 通过 IPC 分段传输一个 Blob 或 ReadableStream */
async function streamToHost(
	shell: NonNullable<Window['yunaShell']>,
	request: UploadRequest,
): Promise<UploadResponse> {
	const begin = (await shell.invoke('workspace:beginAttachmentUpload', {
		fileName: parseUploadName(request.path),
	})) as { ok?: boolean; uploadId?: string; error?: string };
	const uploadId = typeof begin?.uploadId === 'string' ? begin.uploadId : '';
	if (!begin?.ok || !uploadId) {
		return { status: 503, body: JSON.stringify({ ok: false, error: begin?.error || 'upload-begin-failed' }) };
	}
	const total = request.body instanceof Blob ? request.body.size : undefined;
	let loaded = 0;
	const cancel = (): void => {
		void shell.invoke('workspace:cancelAttachmentUpload', { uploadId }).catch(() => undefined);
	};
	request.signal?.addEventListener('abort', cancel, { once: true });
	try {
    for await (const chunk of readUploadChunks(request.body)) {
			if (request.signal?.aborted) {
				throw new DOMException('The operation was aborted.', 'AbortError');
			}
			const appended = (await shell.invoke('workspace:appendAttachmentUpload', {
				uploadId,
        chunkBase64: bytesToBase64(chunk),
			})) as { ok?: boolean; error?: string; receivedBytes?: number };
			if (!appended?.ok) {
				throw new Error(appended?.error || 'upload-append-failed');
			}
      loaded = typeof appended.receivedBytes === 'number' ? appended.receivedBytes : loaded + chunk.byteLength;
			request.onProgress?.({
				loaded,
				...(total === undefined ? {} : { total }),
			});
		}
		const finished = (await shell.invoke('workspace:finishAttachmentUpload', { uploadId })) as YunaStreamedAttachmentResult;
		return { status: finished?.ok ? 200 : 400, body: JSON.stringify(finished) };
	} catch (error) {
		cancel();
		return {
			status: request.signal?.aborted ? 499 : 500,
			body: JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'upload-failed' }),
		};
	} finally {
		request.signal?.removeEventListener('abort', cancel);
	}
}

/** 使用官方上传运行时承载本地上传传输 */
class YunaBackgroundFileUploadRuntime extends FileUploadRuntime {
	/** 创建仅用于本地上传的运行时 */
	constructor() {
		super(createRuntimeContext());
	}

	/** 覆盖传输面：把响应体统一还原为上传接口文本协议 */
	override async post(request: UploadRequest): Promise<UploadResponse> {
		const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
		if (!shell) {
			return { status: 503, body: JSON.stringify({ ok: false, error: 'shell-unavailable' }) };
		}
		return streamToHost(shell, request);
	}
}

/** 进程内上传运行时 */
let uploadRuntimeSingleton: YunaBackgroundFileUploadRuntime | null = null;

/** 读取或创建上传运行时 */
function getUploadRuntime(): YunaBackgroundFileUploadRuntime {
	uploadRuntimeSingleton ??= new YunaBackgroundFileUploadRuntime();
	return uploadRuntimeSingleton;
}

/**
 * 上传一个组合器文件：Blob 直接流式传输，不经过 FileReader 与 base64。
 * @param file 浏览器文件对象
 * @param options 取消信号与进度观察者
 * @returns 主进程附件结果
 */
export async function uploadComposerAttachmentData(
	data: Blob | ReadableStream<Uint8Array> | Uint8Array,
	name: string,
	options: { signal?: AbortSignal; onProgress?: YunaUploadProgress } = {},
): Promise<YunaStreamedAttachmentResult> {
	const query = new URLSearchParams({ name: name.trim() || 'attachment' });
	const body = data instanceof Uint8Array ? new Blob([Uint8Array.from(data)]) : data;
	const response = await getUploadRuntime().post({
		path: `workspace:uploadAttachment?${query.toString()}`,
		body,
		...(options.signal ? { signal: options.signal } : {}),
		...(options.onProgress ? { onProgress: options.onProgress } : {}),
	});
	try {
		const parsed = JSON.parse(response.body) as unknown;
		if (!parsed || typeof parsed !== 'object') {
			return { ok: false, error: 'invalid-upload-response' };
		}
		return parsed as YunaStreamedAttachmentResult;
	} catch {
		return { ok: false, error: `http-${response.status}` };
	}
}

/** 上传组合器 File 对象 */
export function uploadComposerAttachmentFile(
	file: File,
	options: { signal?: AbortSignal; onProgress?: YunaUploadProgress } = {},
): Promise<YunaStreamedAttachmentResult> {
	return uploadComposerAttachmentData(file, file.name, options);
}
