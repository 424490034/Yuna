/**
 * blobRegistryCore — 内容寻址 blob 存储与外置启用判定（WS-AB AB1/AB8）。
 *
 * 职责：图片/大附件按 sha256 内容寻址落盘，持久化载荷只保留 `blob://<sha256>` 引用：
 * - 内容寻址天然去重：同内容二次写入命中同哈希文件，不重复落盘；
 * - 写入走「临时文件 + 原子改名」，哈希名文件不会被观察到半写状态；
 * - 存储目录由会话根派生（<会话根>/blobs），跨工作区/会话共享去重；
 * - 启用判定缺省关闭：关闭时所有消费方零改动（行为 bit-identical），
 *   AB7 批次仅需把设置页开关/TTL 数值接入 agent.blob 设置域。
 */

import { createHash } from 'node:crypto';
import {
	createReadStream,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

import { makeBlobRef, parseBlobRef } from './attachmentRefTextCore';
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';

/** blob 存储目录名（挂在会话根下） */
export const BLOB_STORE_DIR_NAME = 'blobs';

/** 缺省 TTL 时长（小时）：blob 在最后一次活跃引用后保留的窗口 */
export const DEFAULT_BLOB_TTL_HOURS = 168;

/** 外置启用判定解析结果 */
export interface BlobExternalizationConfig {
	/** 是否启用外置（缺省 false：关闭时行为与既有链路完全一致） */
	enabled: boolean;
	/** 引用保留窗口（小时；活跃引用续期） */
	ttlHours: number;
}

/** 启用判定入参（注入设置快照；缺省读进程内 IDE 设置存储） */
export interface ResolveBlobConfigInput {
	/** 设置快照（注入后不读真实存储，测试可覆盖） */
	settingsRoot?: Record<string, unknown>;
}

/** 读取 IDE 设置快照（缺失或异常返回空对象，判定永不抛错） */
function readSettingsRoot(): Record<string, unknown> {
	try {
		const stored = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as Record<string, unknown> | undefined;
		if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
			return {};
		}
		return stored;
	} catch {
		return {};
	}
}

/** 严格解析 agent.blob 设置域（非法值回退缺省关闭） */
function parseBlobDomain(raw: unknown): BlobExternalizationConfig {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { enabled: false, ttlHours: DEFAULT_BLOB_TTL_HOURS };
	}
	const domain = raw as { enabled?: unknown; ttlHours?: unknown };
	const enabled = domain.enabled === true;
	const ttlHours =
		typeof domain.ttlHours === 'number' && Number.isFinite(domain.ttlHours) && domain.ttlHours > 0
			? Math.floor(domain.ttlHours)
			: DEFAULT_BLOB_TTL_HOURS;
	return { enabled, ttlHours };
}

/**
 * 解析 blob 外置启用判定：agent.blob 设置域，缺省关闭（bit-identical）。
 * @param input 设置快照注入（缺省读进程内设置存储）
 * @returns 启用与否与 TTL 小时数
 */
export function resolveBlobExternalizationConfig(
	input?: ResolveBlobConfigInput,
): BlobExternalizationConfig {
	const root = input?.settingsRoot ?? readSettingsRoot();
	const agent = root.agent;
	if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
		return { enabled: false, ttlHours: DEFAULT_BLOB_TTL_HOURS };
	}
	return parseBlobDomain((agent as Record<string, unknown>).blob);
}

/** 由会话存储根派生 blob 存储目录（跨工作区共享去重） */
export function blobStoreDirForSessionsRoot(sessionsRoot: string): string {
	return join(sessionsRoot, BLOB_STORE_DIR_NAME);
}

/** blob 写入结果 */
export interface BlobPutResult {
	/** 内容哈希（64 位小写十六进制） */
	hash: string;
	/** 会话内引用串（blob://<hash>） */
	ref: string;
	/** 规范寻址路径（绝对路径） */
	path: string;
	/** 落盘字节数 */
	bytes: number;
	/** 是否命中去重（未重新写盘） */
	deduped: boolean;
}

/** registry 构造入参 */
export interface BlobRegistryOptions {
	/** blob 存储目录（绝对路径） */
	dir: string;
}

/**
 * 内容寻址 blob 存储：sha256 摘要为文件名，字节内容为文件体。
 * 无进程内索引——去重与存在性直接以文件系统为准，跨进程一致。
 */
export class BlobRegistry {
	private readonly dir: string;

	constructor(options: BlobRegistryOptions) {
		this.dir = options.dir;
	}

	/** 规范寻址路径（入参哈希已先经协议校验） */
	private pathOf(hash: string): string {
		return join(this.dir, hash);
	}

	/** 哈希合法性校验（目录逃逸防护：非法哈希一律按缺失处理） */
	private static isValidHash(hash: string): boolean {
		return parseBlobRef(makeBlobRef(hash)) !== null;
	}

	/** 计算字节内容的 sha256 摘要 */
	private static hashOf(data: Buffer): string {
		return createHash('sha256').update(data).digest('hex');
	}

	/**
	 * 原子写入：临时文件 + 改名；改名失败时目标若已完整存在（并发写入方先到）
	 * 视为成功，否则上抛。
	 */
	private writeAtomic(target: string, data: Buffer): void {
		mkdirSync(this.dir, { recursive: true });
		const tempPath = `${target}.${process.pid}.tmp`;
		writeFileSync(tempPath, data);
		try {
			renameSync(tempPath, target);
		} catch (error) {
			if (statSync(target, { throwIfNoEntry: false })?.size !== data.length) {
				rmSync(tempPath, { force: true });
				throw error;
			}
		}
	}

	/** 通用写入：去重命中只续期不写盘 */
	private put(data: Buffer): BlobPutResult | null {
		if (data.length === 0) {
			return null;
		}
		const hash = BlobRegistry.hashOf(data);
		const target = this.pathOf(hash);
		const existing = statSync(target, { throwIfNoEntry: false });
		if (existing && existing.size === data.length) {
			// info 内容寻址命中：同长度文件即视为同内容，仅续期不重写
			this.touch(hash);
			return { hash, ref: makeBlobRef(hash), path: target, bytes: data.length, deduped: true };
		}
		try {
			this.writeAtomic(target, data);
		} catch {
			return null;
		}
		return { hash, ref: makeBlobRef(hash), path: target, bytes: data.length, deduped: false };
	}

	/**
	 * 写入 base64 内容（按解码后的原始字节寻址）。
	 * @param rawBase64 base64 原文（非法或为空返回 null）
	 * @returns 写入结果；失败返回 null
	 */
	putBase64(rawBase64: string): BlobPutResult | null {
		if (!rawBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(rawBase64)) {
			return null;
		}
		return this.put(Buffer.from(rawBase64, 'base64'));
	}

	/**
	 * 写入 data URL 完整原文（utf8 字节寻址；发送路径可无损还原原串）。
	 * @param dataUrl data:image/...;base64,... 完整串
	 */
	putDataUrl(dataUrl: string): BlobPutResult | null {
		if (!dataUrl.startsWith('data:image/')) {
			return null;
		}
		return this.put(Buffer.from(dataUrl, 'utf8'));
	}

	/**
	 * 写入原始字节内容。
	 * @param data 字节内容（空 buffer 返回 null）
	 */
	putBytes(data: Buffer): BlobPutResult | null {
		return this.put(data);
	}

	/** 按哈希读取字节内容（缺失/读取失败返回 null） */
	get(hash: string): Buffer | null {
		if (!BlobRegistry.isValidHash(hash)) {
			return null;
		}
		try {
			return readFileSync(this.pathOf(hash));
		} catch {
			return null;
		}
	}

	/**
	 * 按哈希异步流式读取字节内容（不整块读入内存）。
	 * @param hash 内容哈希
	 * @returns 可读流；缺失/非法哈希返回 null
	 */
	async getStream(hash: string): Promise<Readable | null> {
		if (!BlobRegistry.isValidHash(hash)) {
			return null;
		}
		const target = this.pathOf(hash);
		const info = statSync(target, { throwIfNoEntry: false });
		if (!info || !info.isFile()) {
			return null;
		}
		return createReadStream(target);
	}

	/**
	 * 导入已校验的外部文件（同长度内容寻址命中即去重，否则流式复制后原子改名）。
	 * @param hash 期望的内容哈希（调用方已完成摘要校验）
	 * @param sourceFile 源文件路径
	 * @returns 写入结果；非法哈希/复制失败返回 null
	 */
	async importVerifiedFile(hash: string, sourceFile: string): Promise<BlobPutResult | null> {
		if (!BlobRegistry.isValidHash(hash)) {
			return null;
		}
		const sourceInfo = statSync(sourceFile, { throwIfNoEntry: false });
		if (!sourceInfo || !sourceInfo.isFile() || sourceInfo.size === 0) {
			return null;
		}
		const target = this.pathOf(hash);
		const existing = statSync(target, { throwIfNoEntry: false });
		if (existing && existing.size === sourceInfo.size) {
			// info 内容寻址命中：同长度文件即视为同内容，仅续期
			this.touch(hash);
			return {
				hash,
				ref: makeBlobRef(hash),
				path: target,
				bytes: sourceInfo.size,
				deduped: true,
			};
		}
		const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
		try {
			await mkdir(this.dir, { recursive: true });
			await copyFile(sourceFile, tempPath);
			try {
				await rename(tempPath, target);
			} catch (error) {
				// info 并发写入方先到且目标完整存在时视为成功
				const after = statSync(target, { throwIfNoEntry: false });
				if (after?.size !== sourceInfo.size) {
					await rm(tempPath, { force: true }).catch(() => undefined);
					throw error;
				}
				await rm(tempPath, { force: true }).catch(() => undefined);
			}
		} catch {
			await rm(tempPath, { force: true }).catch(() => undefined);
			return null;
		}
		return {
			hash,
			ref: makeBlobRef(hash),
			path: target,
			bytes: sourceInfo.size,
			deduped: false,
		};
	}

	/** 是否存在该哈希的 blob */
	has(hash: string): boolean {
		if (!BlobRegistry.isValidHash(hash)) {
			return false;
		}
		return statSync(this.pathOf(hash), { throwIfNoEntry: false }) !== undefined;
	}

	/** 落盘字节数（缺失返回 null） */
	sizeOf(hash: string): number | null {
		if (!BlobRegistry.isValidHash(hash)) {
			return null;
		}
		return statSync(this.pathOf(hash), { throwIfNoEntry: false })?.size ?? null;
	}

	/** 落盘修改时间（毫秒；缺失返回 null，TTL 窗口判定数据源） */
	mtimeOf(hash: string): number | null {
		if (!BlobRegistry.isValidHash(hash)) {
			return null;
		}
		return statSync(this.pathOf(hash), { throwIfNoEntry: false })?.mtimeMs ?? null;
	}

	/** 续期：刷新 blob 文件 mtime 为当前时刻（TTL 服务窗口的活跃引用判定基础） */
	touch(hash: string): void {
		this.touchAt(hash, Date.now());
	}

	/**
	 * 续期到指定时刻（TTL 服务注入时钟使用）。
	 * @param hash 内容哈希
	 * @param timeMs 目标 mtime（毫秒）
	 */
	touchAt(hash: string, timeMs: number): void {
		if (!BlobRegistry.isValidHash(hash)) {
			return;
		}
		try {
			const stamp = new Date(timeMs);
			utimesSync(this.pathOf(hash), stamp, stamp);
		} catch {
			// info 续期失败不阻断（文件可能已被清扫）
		}
	}

	/** 删除指定 blob 文件（TTL 清扫与测试使用） */
	delete(hash: string): void {
		if (!BlobRegistry.isValidHash(hash)) {
			return;
		}
		rmSync(this.pathOf(hash), { force: true });
	}

	/** 目录内合法哈希命中的 blob 清单（TTL 清扫的数据源） */
	listHashes(): string[] {
		let names: string[];
		try {
			names = readdirSync(this.dir);
		} catch {
			return [];
		}
		return names.filter((name) => BlobRegistry.isValidHash(name));
	}
}
