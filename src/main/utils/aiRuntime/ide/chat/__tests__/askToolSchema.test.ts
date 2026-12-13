/**
 * ask 工具契约与图片解析测试：结果文本、输入校验、数据 URL 与 SVG 清洗。
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	ASK_HEADLESS_MESSAGE,
	ASK_NO_NAMED_CONTROLS_ERROR,
	ASK_SPLIT_RADIO_ERROR,
	askInputSchema,
	findSplitRadioFieldsets,
	formatAskResult,
} from '../askToolSchema';
import { resolveAskFormMedia } from '../askFormMedia';
import { parseAskForm } from '../../../../../../shared/ide/askForm/parse';

describe('askToolSchema', () => {
	it('接受 HTML 表单字符串并拒绝空值', () => {
		expect(askInputSchema.safeParse({ html: '<form></form>' }).success).toBe(true);
		expect(askInputSchema.safeParse({ html: '' }).success).toBe(false);
		expect(askInputSchema.safeParse({ html: 1 }).success).toBe(false);
	});

	it('结果文本包含数据、备注与超时/取消标记', () => {
		expect(
			formatAskResult({
				data: { db: 'sqlite', tags: ['a'] },
				optionNotes: [
					{ name: 'db', question: '数据库', option: 'SQLite', value: 'sqlite', text: '本地文件' },
				],
			}),
		).toBe(
			'User answers:\n' +
				JSON.stringify({ db: 'sqlite', tags: ['a'] }, null, 2) +
				'\nOption notes:\n- 数据库: SQLite [db="sqlite"] — 本地文件',
		);
		expect(
			formatAskResult({ data: { a: 'b' }, timedOut: true }).startsWith(
				"No answer before the timeout; submitted the form's current values:",
			),
		).toBe(true);
		expect(formatAskResult({ data: {}, aborted: true })).toBe(
			'Ask cancelled by the user.',
		);
	});

	it('无命名字段时给出明确错误文案', () => {
		expect(ASK_NO_NAMED_CONTROLS_ERROR).toContain('no named controls');
		expect(ASK_HEADLESS_MESSAGE).toContain('No user can answer here');
	});
});

describe('ask split-radio validation', () => {
	it('same fieldset with different radio names is rejected before waiting', () => {
		const html =
			'<form><fieldset><legend>Pick</legend>' +
			'<label><input type="radio" name="a" value="1"> one</label>' +
			'<label><input type="radio" name="b" value="2"> two</label>' +
			'</fieldset></form>';
		const parsed = askInputSchema.safeParse({ html });
		expect(parsed.success).toBe(false);
		if (!parsed.success) {
			expect(parsed.error.issues.some((issue) => issue.message.includes(ASK_SPLIT_RADIO_ERROR))).toBe(true);
		}
		expect(findSplitRadioFieldsets(html)).toEqual([{ legend: 'Pick', names: ['a', 'b'] }]);
	});

	it('separate fieldsets keep their own radio names', () => {
		const html =
			'<form>' +
			'<fieldset><legend>First</legend><input type="radio" name="a" value="1"><input type="radio" name="a" value="2"></fieldset>' +
			'<fieldset><legend>Second</legend><input type="radio" name="b" value="1"><input type="radio" name="b" value="2"></fieldset>' +
			'</form>';
		expect(askInputSchema.safeParse({ html }).success).toBe(true);
		expect(findSplitRadioFieldsets(html)).toEqual([]);
	});
});

describe('resolveAskFormMedia', () => {
	it('把本地图片与内联 SVG 解析成数据 URL', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-media-'));
		const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		await fs.writeFile(path.join(dir, 'a.png'), png);
		const form = parseAskForm(`
			<form>
				<img src="a.png" alt="图">
				<svg viewBox="0 0 10 10"><script>alert(1)</script><circle r="2" onclick="x()" /></svg>
			</form>
		`);
		const resolved = await resolveAskFormMedia(form, { cwd: dir });
		const blocks = resolved.sections[0]?.blocks ?? [];
		const image = blocks.find((block) => block.kind === 'image');
		const svg = blocks.find((block) => block.kind === 'svg');
		expect(image?.kind === 'image' && image.src.startsWith('data:image/png;base64,')).toBe(true);
		expect(svg?.kind === 'svg' && svg.dataUrl?.startsWith('data:image/svg+xml;base64,')).toBe(true);
		expect(svg?.kind === 'svg' && svg.dataUrl).toBeTruthy();
		const decoded = Buffer.from(
			String(svg?.kind === 'svg' ? svg.dataUrl : '').split(',')[1] ?? '',
			'base64',
		).toString('utf8');
		expect(decoded).not.toContain('<script');
		expect(decoded).not.toContain('onclick');
		await fs.rm(dir, { recursive: true, force: true });
	});

	it('保留 SVG 渐变/裁剪/滤镜的驼峰标签名', async () => {
		const form = parseAskForm(
			'<form><svg viewBox="0 0 20 20">' +
				'<defs><linearGradient id="g"><stop offset="0"/></linearGradient>' +
				'<clipPath id="c"><rect width="10" height="10"/></clipPath>' +
				'<filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs>' +
				'<rect fill="url(#g)" clip-path="url(#c)" filter="url(#f)"/></svg></form>',
		);
		const resolved = await resolveAskFormMedia(form, { cwd: process.cwd() });
		const svg = resolved.sections[0]?.blocks.find((block) => block.kind === 'svg');
		const decoded = Buffer.from(
			String(svg?.kind === 'svg' ? svg.dataUrl : '').split(',')[1] ?? '',
			'base64',
		).toString('utf8');
		expect(decoded).toContain('<linearGradient');
		expect(decoded).toContain('<clipPath');
		expect(decoded).toContain('<feGaussianBlur');
	});

	it('非法图片保留区块并写入错误', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-media-'));
		await fs.writeFile(path.join(dir, 'a.txt'), 'not an image');
		const form = parseAskForm('<form><img src="a.txt" alt="坏图"></form>');
		const resolved = await resolveAskFormMedia(form, { cwd: dir });
		const image = resolved.sections[0]?.blocks[0];
		expect(image?.kind === 'image' && image.error).toBeTruthy();
		await fs.rm(dir, { recursive: true, force: true });
	});
});
