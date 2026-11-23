/**
 * yunaImageAttachmentCore — yuna IDE 独立附件原语（洋葱圈适配器实现层）。
 *
 * 使用独立存储目录（userData/yuna-ide-attachments）与 relPath 前缀
 * （.yuna/ide-attachments/）；通过 imageAttachmentContract 自注册为适配器，
 * 模型请求构造经契约路由读取。发送前复用统一图片预处理（provider 预算 +
 * 长边缩放 + 目标体积 + JPEG 质量阶梯）。
 */

import { app } from 'electron';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
	registerImageAttachmentAdapter,
	type ImageAttachmentResolution,
	type ImageAttachmentResolveOptions,
} from '../../../aiRuntime/core/imageAttachmentContract';
import {
	attachmentDataUrlCache,
	buildAttachmentCacheKey,
	buildAttachmentProviderCacheKey,
} from '../../../aiRuntime/core/attachmentDataUrlCacheCore';
import { preprocessImageForSendOffMain } from '../../../aiRuntime/ide/chat/imagePreprocessWorker';

/** yuna 附件 relPath 前缀（含尾斜杠；契约路由键） */
export const YUNA_IDE_ATTACHMENT_PREFIX = '.yuna/ide-attachments/';

/** yuna 附件存储目录名（userData 下） */
const YUNA_IDE_ATTACHMENT_DIR_NAME = 'yuna-ide-attachments';

/** yuna 附件存储目录（userData/yuna-ide-attachments） */
export function getYunaAttachmentDir(): string {
	return path.join(app.getPath('userData'), YUNA_IDE_ATTACHMENT_DIR_NAME);
}

/** 附件文件名消毒：非法字符（非字母数字/点/中文/连字符）替换为下划线 */
export function sanitizeYunaAttachmentName(name: string): string {
	return name.replace(/[^\w.\u4e00-\u9fa5-]+/g, '_');
}

/** 构建附件虚拟 relPath：前缀 + 时间戳 + uuid 短码 + 消毒文件名 */
export function buildYunaAttachmentRelPath(name: string, ts: number, uuidShort: string): string {
	return `${YUNA_IDE_ATTACHMENT_PREFIX}${ts}-${uuidShort}-${sanitizeYunaAttachmentName(name)}`;
}

/**
 * 解析附件 relPath 为存储目录内绝对路径（越界守卫）：
 * 前缀不符 / 余段含路径分隔符（防子目录与上级引用）→ null
 */
export function resolveYunaAttachmentAbsPath(dir: string, relPath: string): string | null {
	if (!relPath.startsWith(YUNA_IDE_ATTACHMENT_PREFIX)) {
		return null;
	}
	const remainder = relPath.slice(YUNA_IDE_ATTACHMENT_PREFIX.length);
	if (!remainder || remainder.includes('/') || remainder.includes('\\')) {
		return null;
	}
	return path.join(dir, remainder);
}

/** 拷贝本地图片到 yuna 附件目录并返回虚拟 relPath（源不存在/复制失败返回 null） */
export async function copyIntoYunaAttachmentDir(dir: string, absSource: string): Promise<string | null> {
	try {
		await fs.mkdir(dir, { recursive: true });
		const stat = await fs.stat(absSource);
		if (!stat.isFile()) {
			return null;
		}
		const relPath = buildYunaAttachmentRelPath(
			path.basename(absSource),
			Date.now(),
			randomUUID().slice(0, 6),
		);
		await fs.copyFile(absSource, resolveYunaAttachmentAbsPath(dir, relPath) as string);
		return relPath;
	} catch {
		return null;
	}
}

/** 便捷入口：拷贝到默认 yuna 附件目录 */
export async function copyIntoYunaAttachments(absSource: string): Promise<string | null> {
	return copyIntoYunaAttachmentDir(getYunaAttachmentDir(), absSource);
}

/** 扩展名 → mime（未知回落 octet-stream，与既有附件语义一致） */
function mimeFromExtension(target: string): string {
	const ext = path.extname(target).slice(1).toLowerCase();
	return ext === 'jpg'
		? 'image/jpeg'
		: ['png', 'webp', 'gif'].includes(ext)
			? `image/${ext}`
			: 'application/octet-stream';
}

/** 附件文件名消毒（写盘语义）：非法字符→下划线 + 尾点/空格清洗 + 120 上限（Windows 保留名语义） */
export function sanitizeYunaAttachmentFileNameForWrite(name: string): string {
	return (
		name
			.replace(/[^\w.\u4e00-\u9fa5-]+/g, '_')
			.replace(/[. ]+$/, '')
			.slice(0, 120) || 'attachment'
	);
}

/** 写 buffer 为 yuna 附件（粘贴/上传 base64 路径），返回虚拟 relPath */
export async function writeYunaAttachmentBuffer(dir: string, buf: Buffer, fileName: string): Promise<string> {
	await fs.mkdir(dir, { recursive: true });
	const relPath = buildYunaAttachmentRelPath(
		sanitizeYunaAttachmentFileNameForWrite(fileName),
		Date.now(),
		randomUUID().slice(0, 6),
	);
	await fs.writeFile(resolveYunaAttachmentAbsPath(dir, relPath) as string, buf);
	return relPath;
}

/** 拷贝拖拽文件进 yuna 附件目录，返回虚拟 relPath（isFile 预检由调用方承担） */
export async function copyYunaDroppedFile(dir: string, fullPath: string): Promise<string> {
	await fs.mkdir(dir, { recursive: true });
	const relPath = buildYunaAttachmentRelPath(
		sanitizeYunaAttachmentFileNameForWrite(path.basename(fullPath)),
		Date.now(),
		randomUUID().slice(0, 6),
	);
	await fs.copyFile(fullPath, resolveYunaAttachmentAbsPath(dir, relPath) as string);
	return relPath;
}

/**
 * 从指定目录读取 yuna 附件为 dataUrl（越界守卫 + sha256 stale 判定 + 发送前压缩）。
 *
 * 每轮模型请求都会读取附件：按 relPath/mtime/size/provider 命中 LRU 时直接复用
 * 已压缩 dataUrl，跳过读盘、sha256 与 sharp 重编码；磁盘变化由 mtime/size 键入自然失效。
 */
export async function readYunaAttachmentDataUrlFrom(
	dir: string,
	relPath: string,
	expectedSha256?: string,
	options?: ImageAttachmentResolveOptions,
): Promise<ImageAttachmentResolution> {
	const target = resolveYunaAttachmentAbsPath(dir, relPath);
	if (!target) {
		return { dataUrl: null, stale: false };
	}
	try {
		const stat = await fs.stat(target);
		if (!stat.isFile()) {
			return { dataUrl: null, stale: false };
		}
		const providerKey = buildAttachmentProviderCacheKey(options?.providerIdentity);
		const cacheKey = buildAttachmentCacheKey({
			relPath,
			mtimeMs: stat.mtimeMs,
			size: stat.size,
			providerKey,
		});
		const cached = attachmentDataUrlCache.get(cacheKey);
		// info 期望指纹与缓存不符视为附件内容已变化：回读磁盘取当前图像，避免交付旧图
		if (cached && (!expectedSha256 || expectedSha256 === cached.diskSha256)) {
			return { dataUrl: cached.dataUrl, stale: false };
		}
		const buf = await fs.readFile(target);
		// info stale 判定：附加时缓存指纹与磁盘不符 = 附件在附加后被修改
		const diskSha256 = createHash('sha256').update(buf).digest('hex');
		const stale = Boolean(expectedSha256) && expectedSha256 !== diskSha256;
		const mime = mimeFromExtension(target);
		let outBuf: Buffer = buf;
		let outMime = mime;
		// info 发送前按本轮 provider 预算降采样（worker 优先，失败回退主进程）；失败回退原图尽力交付
		const pre = await preprocessImageForSendOffMain(buf, {
			...(options?.providerIdentity
				? { providerIdentity: options.providerIdentity }
				: {}),
		});
		if (pre.ok) {
			outBuf = pre.buffer;
			outMime = pre.mimeType;
		}
		const dataUrl = `data:${outMime};base64,${outBuf.toString('base64')}`;
		attachmentDataUrlCache.set({
			key: cacheKey,
			dataUrl,
			diskSha256,
			mtimeMs: stat.mtimeMs,
			size: stat.size,
			byteLength: dataUrl.length,
		});
		return { dataUrl, stale };
	} catch {
		return { dataUrl: null, stale: false };
	}
}

// info 模块组装期自注册：yuna 前缀路由到本适配器（模型请求经契约读取 yuna 附件）
registerImageAttachmentAdapter({
	prefix: YUNA_IDE_ATTACHMENT_PREFIX,
	async resolveDataUrl(
		relPath: string,
		expectedSha256?: string,
		options?: ImageAttachmentResolveOptions,
	): Promise<ImageAttachmentResolution> {
		return readYunaAttachmentDataUrlFrom(
			getYunaAttachmentDir(),
			relPath,
			expectedSha256,
			options,
		);
	},
});
