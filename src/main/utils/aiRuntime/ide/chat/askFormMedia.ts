/**
 * ask 表单图片解析：把 `<img src>` 与内联 `<svg>` 统一解析成可直接渲染的数据 URL。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FormBlock, HtmlForm } from '../../../../../shared/ide/askForm/types';

/** 单张图片最大字节数 */
export const MAX_ASK_IMAGE_BYTES = 10 * 1024 * 1024;

/** 单张表单图片总量上限（防止 gate 快照被 base64 撑大） */
export const MAX_ASK_FORM_MEDIA_BYTES = 8 * 1024 * 1024;

/** 远程图片超时 */
const FETCH_TIMEOUT_MS = 10_000;

/** 支持的图片 MIME */
type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/svg+xml';

/** 解析表单中的图片与 SVG；失败时保留区块并写入 error */
export async function resolveAskFormMedia(
	form: HtmlForm,
	options: { cwd: string; signal?: AbortSignal },
): Promise<HtmlForm> {
	const budget = { remaining: MAX_ASK_FORM_MEDIA_BYTES };
	const sections = await Promise.all(
		form.sections.map(async (section) => ({
			...section,
			blocks: await resolveBlocks(section.blocks, options, budget),
		})),
	);
	return { ...form, sections };
}

/** 解析单个区块列表 */
async function resolveBlocks(
	blocks: FormBlock[],
	options: { cwd: string; signal?: AbortSignal },
	budget: { remaining: number },
): Promise<FormBlock[]> {
	const out: FormBlock[] = [];
	for (const block of blocks) {
		if (block.kind === 'image') {
			out.push(await resolveImageBlock(block, options, budget));
			continue;
		}
		if (block.kind === 'svg') {
			out.push(resolveSvgBlock(block, budget));
			continue;
		}
		out.push(block);
	}
	return out;
}

/** 解析 `<img>` 区块 */
async function resolveImageBlock(
	block: Extract<FormBlock, { kind: 'image' }>,
	options: { cwd: string; signal?: AbortSignal },
	budget: { remaining: number },
): Promise<FormBlock> {
	try {
		const media = await loadImage(block.src, options);
		if (media.bytes.byteLength > budget.remaining) {
			throw new Error('total media budget exceeded');
		}
		budget.remaining -= media.bytes.byteLength;
		return { ...block, src: toDataUrl(media.bytes, media.mime) };
	} catch (error) {
		return { ...block, error: errorMessage(error) };
	}
}

/** 解析内联 `<svg>` 区块（清洗后转数据 URL） */
function resolveSvgBlock(
	block: Extract<FormBlock, { kind: 'svg' }>,
	budget: { remaining: number },
): FormBlock {
	const markup = sanitizeSvg(block.markup);
	if (!markup) {
		return { ...block, error: 'invalid svg' };
	}
	const bytes = new TextEncoder().encode(markup);
	if (bytes.byteLength > MAX_ASK_IMAGE_BYTES || bytes.byteLength > budget.remaining) {
		return { ...block, error: 'media too large' };
	}
	budget.remaining -= bytes.byteLength;
	return { ...block, dataUrl: toDataUrl(bytes, 'image/svg+xml') };
}

/** 读取图片字节与 MIME */
async function loadImage(
	src: string,
	options: { cwd: string; signal?: AbortSignal },
): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
	const bytes = await readSource(src, options);
	if (bytes.byteLength > MAX_ASK_IMAGE_BYTES) {
		throw new Error(`larger than ${MAX_ASK_IMAGE_BYTES >> 20} MiB`);
	}
	const mime = detectMime(bytes, src);
	if (!mime) {
		throw new Error('not a PNG, JPEG, GIF, WebP or SVG image');
	}
	return { bytes, mime };
}

/** 按来源读取字节 */
async function readSource(
	src: string,
	options: { cwd: string; signal?: AbortSignal },
): Promise<Uint8Array> {
	if (/^data:/i.test(src)) {
		return decodeDataUri(src);
	}
	if (/^https?:\/\//i.test(src)) {
		const signal = options.signal
			? AbortSignal.any([options.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)])
			: AbortSignal.timeout(FETCH_TIMEOUT_MS);
		const response = await fetch(src, { signal });
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		const declared = Number(response.headers.get('content-length') ?? 0);
		if (declared > MAX_ASK_IMAGE_BYTES) {
			throw new Error(`larger than ${MAX_ASK_IMAGE_BYTES >> 20} MiB`);
		}
		return new Uint8Array(await response.arrayBuffer());
	}
	const file = /^file:/i.test(src) ? fileURLToPath(src) : resolvePath(src, options.cwd);
	const stat = await fs.stat(file);
	if (stat.size > MAX_ASK_IMAGE_BYTES) {
		throw new Error(`larger than ${MAX_ASK_IMAGE_BYTES >> 20} MiB`);
	}
	return new Uint8Array(await fs.readFile(file));
}

/** 解析相对路径、绝对路径与 `~/` */
function resolvePath(src: string, cwd: string): string {
	if (src === '~' || src.startsWith('~/')) {
		return path.join(os.homedir(), src.slice(1));
	}
	return path.resolve(cwd, src);
}

/** 解码 data URI */
function decodeDataUri(uri: string): Uint8Array {
	const comma = uri.indexOf(',');
	if (comma === -1) {
		throw new Error('malformed data: URI');
	}
	const header = uri.slice(5, comma);
	const payload = uri.slice(comma + 1);
	if (/;base64$/i.test(header)) {
		return new Uint8Array(Buffer.from(payload.replace(/\s+/g, ''), 'base64'));
	}
	return new TextEncoder().encode(decodeURIComponent(payload));
}

/** 按魔数识别图片 MIME，SVG 走文本特征 */
function detectMime(bytes: Uint8Array, src: string): ImageMime | null {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	) {
		return 'image/png';
	}
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}
	if (
		bytes.length >= 6 &&
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46
	) {
		return 'image/gif';
	}
	if (
		bytes.length >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}
	const text = new TextDecoder().decode(bytes.subarray(0, 4096));
	if (/<svg[\s>]/i.test(text)) {
		return 'image/svg+xml';
	}
	if (/\.svg(?:$|[?#])/i.test(src)) {
		return 'image/svg+xml';
	}
	return null;
}

/** 字节转 base64 数据 URL */
function toDataUrl(bytes: Uint8Array, mime: ImageMime): string {
	return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/** 清洗 SVG：去掉脚本、foreignObject、事件属性与 javascript 链接 */
function sanitizeSvg(markup: string): string {
	return markup
		.replace(/<script[\s\S]*?<\/script>/gi, '')
		.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
		.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
		.replace(
			/\b(href|xlink:href)\s*=\s*("|')\s*javascript:[^"']*\2/gi,
			'',
		)
		.replace(/^\s+|\s+$/g, '');
}

/** 归一化错误文案 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
