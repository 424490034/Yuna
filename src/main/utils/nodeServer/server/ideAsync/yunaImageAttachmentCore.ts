/**
 * yunaImageAttachmentCore — yuna IDE 独立附件原语（洋葱圈适配器实现层）。
 *
 * 与 aiRuntime 附件体系完全独立：独立存储目录（userData/yuna-ide-attachments）、
 * 独立 relPath 前缀（.yuna/ide-attachments/）、独立压缩实现；
 * 通过 imageAttachmentContract 自注册为适配器，模型请求构造经契约路由读取。
 * 压缩语义借鉴现有实现独立编写：长边 2048 上限 + 4MB 目标体积 + JPEG 质量阶梯。
 */

import { app } from 'electron';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
	registerImageAttachmentAdapter,
	type ImageAttachmentResolution,
} from '../../../aiRuntime/core/imageAttachmentContract';

/** yuna 附件 relPath 前缀（含尾斜杠；契约路由键） */
export const YUNA_IDE_ATTACHMENT_PREFIX = '.yuna/ide-attachments/';

/** yuna 附件存储目录名（userData 下） */
const YUNA_IDE_ATTACHMENT_DIR_NAME = 'yuna-ide-attachments';

/** 长边上限（px） */
const IMAGE_LONG_EDGE_CAP = 2048;

/** 目标体积上限（字节） */
const IMAGE_TARGET_BYTES = 4 * 1024 * 1024;

/** JPEG 质量起始值 / 地板值（每轮 -15） */
const JPEG_QUALITY_START = 85;
const JPEG_QUALITY_FLOOR = 40;

/** 最大压缩轮次 */
const MAX_COMPRESS_ROUNDS = 6;

/** 质量到地板后的尺寸缩减系数 */
const RESIZE_SHRINK_FACTOR = 0.75;

/** 停止缩微的最小长边 */
const MIN_LONG_EDGE = 512;

/** 支持预处理的输入格式（GIF 直通另行处理） */
const SUPPORTED_FORMATS = new Set(['png', 'jpeg', 'jpg', 'webp']);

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

/**
 * yuna 发送前图片压缩（独立实现，借鉴语义：长边 2048 上限缩放 +
 * 4MB 目标体积 + JPEG 质量阶梯；GIF 直通保动画帧；alpha 通道保 PNG）
 */
async function compressYunaImageForSend(
	raw: Buffer,
): Promise<{ ok: true; mimeType: string; buffer: Buffer } | { ok: false }> {
	if (!raw || raw.length === 0) {
		return { ok: false };
	}
	// info sharp 为重量级原生依赖：延迟加载（纯读取小图路径不经压缩时零开销）
	const sharp = (await import('sharp')).default;
	let width = 0;
	let height = 0;
	let hasAlpha = false;
	let format = '';
	try {
		const meta = await sharp(raw).metadata();
		width = meta.width ?? 0;
		height = meta.height ?? 0;
		hasAlpha = meta.hasAlpha === true;
		format = (meta.format ?? '').toLowerCase();
	} catch {
		return { ok: false };
	}
	if (!SUPPORTED_FORMATS.has(format) || width <= 0 || height <= 0) {
		return { ok: false };
	}
	// info GIF 不在预处理支持集内：压缩跳过（ok:false）→ 读取层按扩展名原样内联（保动画帧，与 legacy 语义一致）
	if (format === 'gif') {
		return { ok: false };
	}
	const longEdge = Math.max(width, height);
	const scaleDown = longEdge > IMAGE_LONG_EDGE_CAP ? IMAGE_LONG_EDGE_CAP / longEdge : 1;
	let curWidth = Math.max(1, Math.round(width * scaleDown));
	let curHeight = Math.max(1, Math.round(height * scaleDown));
	const qualities: number[] = [];
	for (let q = JPEG_QUALITY_START; q >= JPEG_QUALITY_FLOOR; q -= 15) {
		qualities.push(q);
	}
	let current = raw;
	for (let round = 0; round < MAX_COMPRESS_ROUNDS; round += 1) {
		let out: Buffer;
		try {
			const pipeline = sharp(current).resize({
				width: curWidth,
				height: curHeight,
				fit: 'inside',
				withoutEnlargement: true,
			});
			out = hasAlpha
				? await pipeline.png({ compressionLevel: 9 }).toBuffer()
				: await pipeline
						.jpeg({
							quality: qualities[Math.min(round, qualities.length - 1)],
							mozjpeg: true,
						})
						.toBuffer();
		} catch {
			return { ok: false };
		}
		if (out.length <= IMAGE_TARGET_BYTES) {
			return { ok: true, mimeType: hasAlpha ? 'image/png' : 'image/jpeg', buffer: out };
		}
		current = out;
		if (round + 1 >= qualities.length) {
			const nextLong = Math.round(Math.max(curWidth, curHeight) * RESIZE_SHRINK_FACTOR);
			if (nextLong < MIN_LONG_EDGE) {
				break;
			}
			const shrink = nextLong / Math.max(curWidth, curHeight);
			curWidth = Math.max(1, Math.round(curWidth * shrink));
			curHeight = Math.max(1, Math.round(curHeight * shrink));
		}
	}
	return { ok: false };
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

/** 从指定目录读取 yuna 附件为 dataUrl（越界守卫 + sha256 stale 判定 + 发送前压缩） */
export async function readYunaAttachmentDataUrlFrom(
	dir: string,
	relPath: string,
	expectedSha256?: string,
): Promise<ImageAttachmentResolution> {
	const target = resolveYunaAttachmentAbsPath(dir, relPath);
	if (!target) {
		return { dataUrl: null, stale: false };
	}
	try {
		const buf = await fs.readFile(target);
		// info stale 判定：附加时缓存指纹与磁盘不符 = 附件在附加后被修改
		const diskSha256 = createHash('sha256').update(buf).digest('hex');
		const stale = Boolean(expectedSha256) && expectedSha256 !== diskSha256;
		const mime = mimeFromExtension(target);
		let outBuf: Buffer = buf;
		let outMime = mime;
		const pre = await compressYunaImageForSend(buf);
		if (pre.ok) {
			outBuf = pre.buffer;
			outMime = pre.mimeType;
		}
		return {
			dataUrl: `data:${outMime};base64,${outBuf.toString('base64')}`,
			stale,
		};
	} catch {
		return { dataUrl: null, stale: false };
	}
}

// info 模块组装期自注册：yuna 前缀路由到本适配器（模型请求经契约读取 yuna 附件）
registerImageAttachmentAdapter({
	prefix: YUNA_IDE_ATTACHMENT_PREFIX,
	async resolveDataUrl(relPath: string, expectedSha256?: string): Promise<ImageAttachmentResolution> {
		return readYunaAttachmentDataUrlFrom(getYunaAttachmentDir(), relPath, expectedSha256);
	},
});
