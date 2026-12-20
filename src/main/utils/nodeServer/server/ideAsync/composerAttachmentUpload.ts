/**
 * 组合器附件流式上传：分段写入受控临时文件，完成后原子发布并签发持久身份。
 */

import fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
	buildYunaAttachmentRelPath,
	getYunaAttachmentDir,
	resolveYunaAttachmentAbsPath,
	sanitizeYunaAttachmentFileNameForWrite,
} from './yunaImageAttachmentCore';
import { issueYunaAttachmentIdentity } from './yunaComposerAttachmentRegistry';
import { probeImageMetaFromPath, type ComposerImageMetaDto } from './imageMetaUtil';

/** 组合器附件上限，与旧 base64 链路保持一致 */
export const COMPOSER_ATTACHMENT_STREAM_MAX_BYTES = 8 * 1024 * 1024;

/** 未完成上传的最长存活时间 */
const UPLOAD_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

/** 流式上传结果 */
export interface ComposerAttachmentUploadResult {
	[key: string]: unknown;
	ok: true;
	relPath: string;
	attachmentId: string;
	source: 'uploaded-attachment';
	name: string;
	imageMeta?: ComposerImageMetaDto;
}

/** 错误结果 */
export interface ComposerAttachmentUploadFailure {
	[key: string]: unknown;
	ok: false;
	error: string;
}

/** 单个上传会话 */
interface ActiveAttachmentUpload {
	fileName: string;
	tempPath: string;
	handle: FileHandle;
	totalBytes: number;
	queue: Promise<void>;
	timer: NodeJS.Timeout;
	closed: boolean;
}

/** 进程内活动上传表 */
const activeAttachmentUploads = new Map<string, ActiveAttachmentUpload>();

/** 把 IPC 传入的二进制块收敛为 Buffer */
function toBuffer(value: unknown): Buffer {
	if (typeof value === 'string') {
		return Buffer.from(value, 'base64');
	}
	if (Buffer.isBuffer(value)) return value;
	if (value instanceof ArrayBuffer) return Buffer.from(value);
	if (ArrayBuffer.isView(value)) {
		return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
	}
	if (Array.isArray(value) && value.every((item) => typeof item === 'number')) {
		return Buffer.from(value);
	}
	throw new Error('invalid-attachment-chunk');
}

/** 关闭文件句柄并移除临时文件 */
async function releaseUpload(upload: ActiveAttachmentUpload): Promise<void> {
	if (upload.closed) return;
	upload.closed = true;
	clearTimeout(upload.timer);
	try {
		await upload.handle.close();
	} catch {
		// info 句柄已关闭时保持清理幂等
	}
	try {
		await fs.rm(upload.tempPath, { force: true });
	} catch {
		// info 临时文件不存在不影响取消结果
	}
}

/** 安排一次空闲超时清理 */
function scheduleUploadTimeout(uploadId: string): NodeJS.Timeout {
	const timer = setTimeout(() => {
		const current = activeAttachmentUploads.get(uploadId);
		if (!current) return;
		activeAttachmentUploads.delete(uploadId);
		void releaseUpload(current);
	}, UPLOAD_IDLE_TIMEOUT_MS);
	timer.unref?.();
	return timer;
}

/** 取活动上传并刷新空闲超时 */
function getActiveUpload(uploadId: string): ActiveAttachmentUpload | null {
	const upload = activeAttachmentUploads.get(uploadId);
	if (!upload) return null;
	clearTimeout(upload.timer);
	upload.timer = scheduleUploadTimeout(uploadId);
	return upload;
}

/** 开始一次流式附件上传 */
export async function beginComposerAttachmentUpload(
	fileName: string,
): Promise<{ ok: true; uploadId: string }> {
	const dir = getYunaAttachmentDir();
	const incomingDir = path.join(dir, '.incoming');
	await fs.mkdir(incomingDir, { recursive: true, mode: 0o700 });
	const uploadId = randomUUID();
	const tempPath = path.join(incomingDir, `${uploadId}.part`);
	const handle = await fs.open(tempPath, 'wx', 0o600);
	const upload: ActiveAttachmentUpload = {
		fileName: sanitizeYunaAttachmentFileNameForWrite(path.basename(fileName || 'attachment')),
		tempPath,
		handle,
		totalBytes: 0,
		queue: Promise.resolve(),
		timer: setTimeout(() => undefined, UPLOAD_IDLE_TIMEOUT_MS),
		closed: false,
	};
	clearTimeout(upload.timer);
	upload.timer = scheduleUploadTimeout(uploadId);
	activeAttachmentUploads.set(uploadId, upload);
	return { ok: true, uploadId };
}

/** 追加一个二进制块；同一上传的写入串行化 */
export async function appendComposerAttachmentUpload(
	uploadId: string,
	chunkValue: unknown,
): Promise<{ ok: true; receivedBytes: number } | ComposerAttachmentUploadFailure> {
	const upload = getActiveUpload(uploadId);
	if (!upload) return { ok: false, error: 'upload-not-found' };
	let chunk: Buffer;
	try {
		chunk = toBuffer(chunkValue);
	} catch {
		return { ok: false, error: 'invalid-attachment-chunk' };
	}
	if (upload.totalBytes + chunk.length > COMPOSER_ATTACHMENT_STREAM_MAX_BYTES) {
		activeAttachmentUploads.delete(uploadId);
		await releaseUpload(upload);
		return { ok: false, error: 'too-large' };
	}
	upload.queue = upload.queue.then(async () => {
		if (upload.closed) throw new Error('upload-not-found');
		let offset = 0;
		while (offset < chunk.length) {
			const { bytesWritten } = await upload.handle.write(chunk, offset, chunk.length - offset);
			if (bytesWritten <= 0) throw new Error('attachment-write-failed');
			offset += bytesWritten;
		}
		upload.totalBytes += chunk.length;
	});
	try {
		await upload.queue;
	} catch (error) {
		activeAttachmentUploads.delete(uploadId);
		await releaseUpload(upload);
		return { ok: false, error: error instanceof Error ? error.message : 'attachment-write-failed' };
	}
	return { ok: true, receivedBytes: upload.totalBytes };
}

/** 完成流式上传，把临时文件发布为附件并签发身份 */
export async function finishComposerAttachmentUpload(
	uploadId: string,
): Promise<ComposerAttachmentUploadResult | ComposerAttachmentUploadFailure> {
	const upload = activeAttachmentUploads.get(uploadId);
	if (!upload) return { ok: false, error: 'upload-not-found' };
	activeAttachmentUploads.delete(uploadId);
	try {
		await upload.queue;
		clearTimeout(upload.timer);
		upload.closed = true;
		await upload.handle.close();
		if (upload.totalBytes === 0) {
			await fs.rm(upload.tempPath, { force: true });
			return { ok: false, error: 'empty' };
		}
		const dir = getYunaAttachmentDir();
		const relPath = buildYunaAttachmentRelPath(upload.fileName, Date.now(), randomUUID().slice(0, 6));
		const finalPath = resolveYunaAttachmentAbsPath(dir, relPath);
		if (!finalPath) {
			await fs.rm(upload.tempPath, { force: true });
			return { ok: false, error: 'attachment-path-invalid' };
		}
		await fs.rename(upload.tempPath, finalPath);
		const identity = await issueYunaAttachmentIdentity(dir, relPath, upload.fileName);
		const imageMeta = await probeImageMetaFromPath(finalPath, relPath);
		return {
			ok: true,
			relPath,
			...identity,
			...(imageMeta ? { imageMeta } : {}),
		};
	} catch (error) {
		try {
			upload.closed = true;
			await upload.handle.close();
		} catch {
			// info 已关闭句柄保持幂等
		}
		await fs.rm(upload.tempPath, { force: true }).catch(() => undefined);
		return { ok: false, error: error instanceof Error ? error.message : 'attachment-save-failed' };
	}
}

/** 取消上传并删除临时文件 */
export async function cancelComposerAttachmentUpload(uploadId: string): Promise<{ ok: true }> {
	const upload = activeAttachmentUploads.get(uploadId);
	if (!upload) return { ok: true };
	activeAttachmentUploads.delete(uploadId);
	await upload.queue.catch(() => undefined);
	await releaseUpload(upload);
	return { ok: true };
}

/** 测试隔离：释放全部未完成上传 */
export async function resetComposerAttachmentUploadsForTest(): Promise<void> {
	const uploads = [...activeAttachmentUploads.values()];
	activeAttachmentUploads.clear();
	await Promise.all(uploads.map((upload) => releaseUpload(upload)));
}
