/**
 * cssEncoding.test — 样式表字节编码守卫。
 *
 * 双 BOM（EF BB BF EF BB BF）会让 CSS 解析器把第二个 BOM 当作正文，
 * 导致紧随其后的首个 :root 规则整体失效（--void-* 令牌全部 undefined），
 * 表现为大量 padding/圆角与主题色丢失。此处对样式目录做机器校验。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** 样式表目录（与测试文件同级上级目录） */
const STYLE_DIR = join(__dirname, '..');

/** UTF-8 BOM 三字节序列 */
const BOM_BYTES = [0xef, 0xbb, 0xbf];

/** 目录内全部 css 文件路径 */
const cssFiles = readdirSync(STYLE_DIR)
	.filter((name) => name.endsWith('.css'))
	.map((name) => join(STYLE_DIR, name));

/** 统计字节流中 BOM 序列出现次数 */
function countBom(bytes: Buffer): number {
	let count = 0;
	for (let i = 0; i + BOM_BYTES.length <= bytes.length; i += 1) {
		if (
			bytes[i] === BOM_BYTES[0] &&
			bytes[i + 1] === BOM_BYTES[1] &&
			bytes[i + 2] === BOM_BYTES[2]
		) {
			count += 1;
		}
	}
	return count;
}

/** 判断字节是否为允许的文件起始字节（空白/可见 ASCII/单 BOM 后内容） */
function isAllowedLeadingByte(byte: number): boolean {
	return byte === 0x09 || byte === 0x0a || byte === 0x0d || (byte >= 0x20 && byte <= 0x7e);
}

/** 取出去掉单个开头 BOM 后的首个字节（无 BOM 时返回原首字节） */
function readLeadingByte(bytes: Buffer): number {
	const hasBom = countBom(bytes.subarray(0, BOM_BYTES.length)) === 1;
	if (hasBom) {
		return bytes.length > BOM_BYTES.length ? bytes[BOM_BYTES.length] : -1;
	}
	return bytes.length > 0 ? bytes[0] : -1;
}

describe('样式表编码守卫', () => {
	it('样式目录存在 css 文件', () => {
		expect(cssFiles.length).toBeGreaterThan(0);
	});

	it('index.css 位于样式目录内', () => {
		expect(cssFiles.some((file) => file.endsWith('index.css'))).toBe(true);
	});

	it.each(cssFiles)('%s 的 UTF-8 BOM 不超过 1 个', (file) => {
		const bytes = readFileSync(file);
		expect(countBom(bytes)).toBeLessThanOrEqual(1);
	});

	it.each(cssFiles)('%s 不存在连续双 BOM', (file) => {
		const bytes = readFileSync(file);
		const doubled = Buffer.concat([Buffer.from(BOM_BYTES), Buffer.from(BOM_BYTES)]);
		expect(bytes.subarray(0, doubled.length).equals(doubled)).toBe(false);
	});

	it.each(cssFiles)('%s 首字节为 BOM 或可见 ASCII/注释开头', (file) => {
		const bytes = readFileSync(file);
		expect(isAllowedLeadingByte(readLeadingByte(bytes))).toBe(true);
	});

	it('index.css 首个字符为注释起始或可见字符', () => {
		const bytes = readFileSync(join(STYLE_DIR, 'index.css'));
		const leading = readLeadingByte(bytes);
		expect(leading).toBeGreaterThanOrEqual(0x20);
		expect(leading).toBeLessThanOrEqual(0x7e);
	});
});
