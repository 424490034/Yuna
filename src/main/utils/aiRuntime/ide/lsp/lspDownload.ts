/**
 * lspDownload — 语言服务器包的下载、校验与磁盘预检。
 *
 * 下载一律先落临时文件，校验通过后由调用方原子改名，失败时清理临时产物。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import axios from 'axios';
import { resolveDownloadProxy } from '../../core/downloadProxyStore';
import { resolveDownloadProxyFetch } from '../../core/downloadProxyFetch';
import { downloadToFile } from '../../inference/resilientDownload';
import { hashFileSha256OffMain } from '../downloads/downloadHashWorkerClient';

/** 传输层空闲超时（毫秒；大文件下载整体耗时不受限，仅防连接挂死） */
const TRANSFER_IDLE_TIMEOUT_MS = 120_000;

/** 元数据请求超时（毫秒） */
const METADATA_TIMEOUT_MS = 30_000;

/** 下载进度 */
export interface DownloadProgress {
	/** 已接收字节 */
	received: number;
	/** 总字节（服务端未给 content-length 时为 0） */
	total: number;
}

/** 下载文件到指定路径（流式落盘；HTTP 非 2xx 抛错） */
export async function downloadFile(
	url: string,
	destPath: string,
	onProgress?: (progress: DownloadProgress) => void
): Promise<void> {
	await fsp.mkdir(path.dirname(destPath), { recursive: true });
	// info Electron 运行时优先走下载中心；失败再回退原有代理/axios 链路
	const inElectron = Boolean(
		(process as unknown as { versions?: { electron?: string } }).versions?.electron,
	);
	if (inElectron) {
		try {
			await downloadToFile({
				urls: [url],
				dest: destPath,
				onProgress: (progress) =>
					onProgress?.({
						received: progress.loaded,
						total: progress.total ?? 0,
					}),
			});
			return;
		} catch {
			// info 下载中心不可用或镜像失败，继续原有链路
		}
	}
	// info 下载代理启用时统一走代理 fetch（Electron session 支持 http/https/socks 与绕过规则）
	const proxy = resolveDownloadProxy();
	if (proxy.enabled && proxy.url) {
		await downloadViaProxyFetch(url, destPath, onProgress);
		return;
	}
	// info 未启用代理时保留 Node http(s) 栈（axios）：Node 内置 fetch（undici）对部分下载源
	// info （实测 download.eclipse.org）会拿到响应头后读取 body 永久挂起，0 字节且不报错
	const response = await axios.get(url, {
		responseType: 'stream',
		maxRedirects: 5,
		timeout: TRANSFER_IDLE_TIMEOUT_MS,
		validateStatus: () => true,
	});
	if (response.status < 200 || response.status >= 300 || !response.data) {
		throw new Error(`下载失败（HTTP ${response.status}）：${url}`);
	}
	const contentLengthRaw = response.headers['content-length'];
	const total = Number(Array.isArray(contentLengthRaw) ? contentLengthRaw[0] : contentLengthRaw) || 0;
	let received = 0;
	const counter = new Transform({
		/** 统计字节并透传 */
		transform(chunk: Buffer, _encoding, callback) {
			received += chunk.length;
			onProgress?.({ received, total });
			callback(null, chunk);
		},
	});
	await pipeline(response.data as Readable, counter, fs.createWriteStream(destPath));
}

/** 经本地下载代理 fetch 流式落盘（空闲超时中止，进度实时上报） */
async function downloadViaProxyFetch(
	url: string,
	destPath: string,
	onProgress?: (progress: DownloadProgress) => void
): Promise<void> {
	const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
	const controller = new AbortController();
	let idleTimer: ReturnType<typeof setTimeout> | null = null;
	// info 无数据超时复位（大文件整体耗时不受限，仅防连接挂死）
	const touch = (): void => {
		if (idleTimer) clearTimeout(idleTimer);
		idleTimer = setTimeout(
			() => controller.abort(new Error('download idle timeout')),
			TRANSFER_IDLE_TIMEOUT_MS
		);
	};
	touch();
	try {
		const response = await fetchImpl(url, { signal: controller.signal });
		if (response.status < 200 || response.status >= 300 || !response.body) {
			throw new Error(`下载失败（HTTP ${response.status}）：${url}`);
		}
		const contentLengthRaw = response.headers.get('content-length');
		const total = Number(contentLengthRaw) || 0;
		let received = 0;
		const counter = new Transform({
			/** 统计字节、复位空闲超时并透传 */
			transform(chunk: Buffer, _encoding, callback) {
				received += chunk.length;
				onProgress?.({ received, total });
				touch();
				callback(null, chunk);
			},
		});
		const body = Readable.fromWeb(
			response.body as unknown as NodeWebReadableStream<Uint8Array>
		);
		await pipeline(body, counter, fs.createWriteStream(destPath));
	} finally {
		if (idleTimer) clearTimeout(idleTimer);
	}
}

/** 计算文件 SHA-256（小写十六进制；大文件下沉 worker，避免主线程整读阻塞） */
export async function sha256OfFile(filePath: string): Promise<string> {
	return (await hashFileSha256OffMain(filePath)).toLowerCase();
}

/** 从校验文件内容中取首个十六进制串（官方 .sha256 形如 `<hex>  <filename>`） */
export function parseChecksumText(text: string): string | null {
	const match = text.match(/[0-9a-f]{64}/i);
	return match ? match[0].toLowerCase() : null;
}

/** 拉取并解析校验值（失败返回 null，由调用方决定是否强制校验） */
export async function fetchChecksum(url: string): Promise<string | null> {
	// info 代理启用时用代理 fetch 拉取校验值（与下载同链路，避免一半通一半不通）
	const proxy = resolveDownloadProxy();
	if (proxy.enabled && proxy.url) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), METADATA_TIMEOUT_MS);
		try {
			const fetchImpl = await resolveDownloadProxyFetch(globalThis.fetch);
			const response = await fetchImpl(url, { signal: controller.signal });
			if (response.status < 200 || response.status >= 300) {
				return null;
			}
			return parseChecksumText(await response.text());
		} catch {
			return null;
		} finally {
			clearTimeout(timer);
		}
	}
	try {
		// info 同 downloadFile：改用 axios，避免 Node fetch 在部分下载源上读取 body 挂起
		const response = await axios.get(url, {
			responseType: 'text',
			maxRedirects: 5,
			timeout: METADATA_TIMEOUT_MS,
			validateStatus: () => true,
		});
		if (response.status < 200 || response.status >= 300) {
			return null;
		}
		return parseChecksumText(typeof response.data === 'string' ? response.data : String(response.data ?? ''));
	} catch {
		return null;
	}
}

/**
 * 校验文件摘要；不一致时抛错（含两侧摘要便于排查）。
 * 完整性校验按设计不做缓存：内容变化可能不改变 mtime+size，缓存会掩盖校验失败。
 */
export async function verifyChecksum(filePath: string, expectedHex: string): Promise<void> {
	const actual = await sha256OfFile(filePath);
	if (actual !== expectedHex.toLowerCase()) {
		throw new Error(`完整性校验失败：期望 ${expectedHex}，实际 ${actual}`);
	}
}

/** 磁盘空间预检结果 */
export interface DiskSpaceCheck {
	/** 是否满足 */
	ok: boolean;
	/** 可用字节（无法获取时为 null） */
	available: number | null;
	/** 不满足时的说明 */
	reason?: string;
}

/** 磁盘空间预检（无法获取可用空间时放行，交由下载失败兜底） */
export async function checkDiskSpace(dir: string, requiredBytes: number): Promise<DiskSpaceCheck> {
	try {
		await fsp.mkdir(dir, { recursive: true });
		const stats = await fsp.statfs(dir);
		const available = Number(stats.bavail) * Number(stats.bsize);
		if (available < requiredBytes) {
			return {
				ok: false,
				available,
				reason: `磁盘可用空间不足：需要约 ${Math.ceil(requiredBytes / 1024 / 1024)}MB，当前可用 ${Math.floor(available / 1024 / 1024)}MB`,
			};
		}
		return { ok: true, available };
	} catch {
		return { ok: true, available: null };
	}
}

/** 尽力删除路径（不存在或占用时静默忽略） */
export async function removeQuietly(target: string): Promise<void> {
	try {
		await fsp.rm(target, { recursive: true, force: true });
	} catch {
		// info 清理失败不影响主流程，残留由下次安装覆盖
	}
}
