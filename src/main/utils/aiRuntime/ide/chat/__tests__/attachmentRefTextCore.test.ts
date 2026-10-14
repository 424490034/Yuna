/**
 * attachmentRefTextCore 测试 — 附件虚拟路径 token 清理（TDD）。
 *
 * 覆盖：wire `@path` 移除 / 裸路径移除 / 多附件 / 未命中不改动 / 空入参短路 / 空白折叠。
 */

import { isVirtualAttachmentRef, stripInlineImageRefTokens } from '../attachmentRefTextCore';

describe('stripInlineImageRefTokens', () => {
	it('移除 wire `@path` token 并保留正文', () => {
		const text = '@.yuna/ide-attachments/1-abc-shot.png 看下这个界面';
		expect(
			stripInlineImageRefTokens(text, ['.yuna/ide-attachments/1-abc-shot.png']),
		).toBe('看下这个界面');
	});

	it('移除无 @ 前缀的裸路径 token', () => {
		const text = '分析 .yuna/ide-attachments/2-def.png 里的按钮';
		expect(
			stripInlineImageRefTokens(text, ['.yuna/ide-attachments/2-def.png']),
		).toBe('分析 里的按钮');
	});

	it('多附件：全部已内联引用被移除', () => {
		const text =
			'@.yuna/ide-attachments/a.png @.yuna/ide-attachments/b.png 对比两张图';
		expect(
			stripInlineImageRefTokens(text, [
				'.yuna/ide-attachments/a.png',
				'.yuna/ide-attachments/b.png',
			]),
		).toBe('对比两张图');
	});

	it('未命中（relPaths 不含文本中的路径）时原样返回', () => {
		const text = '@.yuna/ide-attachments/a.png 正文';
		expect(stripInlineImageRefTokens(text, ['.yuna/ide-attachments/other.png'])).toBe(text);
	});

	it('空文本或空 relPaths 短路返回', () => {
		expect(stripInlineImageRefTokens('', ['.yuna/ide-attachments/a.png'])).toBe('');
		expect(stripInlineImageRefTokens('正文', [])).toBe('正文');
	});

	it('折叠 token 遗留的多余空白（行内双空格 / 行尾空格）', () => {
		const text = '开头   @.yuna/ide-attachments/a.png  \n下一行';
		expect(stripInlineImageRefTokens(text, ['.yuna/ide-attachments/a.png'])).toBe(
			'开头\n下一行',
		);
	});
});

describe('isVirtualAttachmentRef', () => {
	it('命中 IDE 附件前缀与 legacy 附件前缀', () => {
		expect(isVirtualAttachmentRef('.yuna/ide-attachments/a.png')).toBe(true);
		expect(isVirtualAttachmentRef('.yuna/attachments/b.txt')).toBe(true);
	});

	it('工作区真实路径与空串不视为虚拟附件', () => {
		expect(isVirtualAttachmentRef('src/a.ts')).toBe(false);
		expect(isVirtualAttachmentRef('')).toBe(false);
		expect(isVirtualAttachmentRef('.yuna/other/x')).toBe(false);
	});
});
