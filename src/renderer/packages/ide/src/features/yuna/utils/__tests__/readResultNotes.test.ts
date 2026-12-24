/** read 警告行装配纯函数：真实字段展示、多警告、缺字段隐藏、去重。 */

import { defaultT } from '../../../../../../agent-chat/src/i18n';
import { buildReadNoteLines, formatReadBytes } from '../../../../../../agent-chat/src/utils/readResultNotes';

describe('formatReadBytes', () => {
	it('按 B/KB/MB 格式化真实字节数', () => {
		expect(formatReadBytes(512)).toBe('512 B');
		expect(formatReadBytes(2048)).toBe('2 KB');
		expect(formatReadBytes(1536)).toBe('1.5 KB');
		expect(formatReadBytes(2 * 1024 * 1024)).toBe('2.0 MB');
	});

	it('缺失或非法值返回空串', () => {
		expect(formatReadBytes(undefined)).toBe('');
		expect(formatReadBytes(-1)).toBe('');
		expect(formatReadBytes(Number.NaN)).toBe('');
	});
});

describe('buildReadNoteLines', () => {
	it('resolvedPath 输出头部解析路径行', () => {
		const lines = buildReadNoteLines({ resolvedPath: '/repo/src/a.ts' }, defaultT);
		expect(lines).toEqual([
			{
				key: 'resolved-path',
				text: '解析路径：/repo/src/a.ts',
				placement: 'head',
			},
		]);
	});

	it('首行超限输出尾部警告并带字节上限', () => {
		const lines = buildReadNoteLines(
			{ firstLineExceedsLimit: true, outputBytes: 2048 },
			defaultT,
		);
		expect(lines).toEqual([
			{
				key: 'first-line-exceeds',
				text: '首行超过 2 KB 上限',
				placement: 'tail',
			},
		]);
	});

	it('按行截断输出计数并追加续读偏移', () => {
		const lines = buildReadNoteLines(
			{
				truncated: true,
				truncatedBy: 'lines',
				totalLines: 500,
				outputLines: 100,
				nextOffset: 101,
			},
			defaultT,
		);
		expect(lines.map((line) => line.text)).toEqual([
			'结果已截断：显示 100/500 行',
			'从 :101- 继续读取',
		]);
	});

	it('多警告按头部在前、尾部在后的顺序输出', () => {
		const lines = buildReadNoteLines(
			{
				resolvedPath: '/repo/a.ts',
				suffixResolution: { from: 'a.ts', to: '/repo/a.ts' },
				truncated: true,
				truncatedBy: 'bytes',
				totalBytes: 2048,
				outputBytes: 1024,
				notes: ['kernel note'],
			},
			defaultT,
		);
		expect(lines.map((line) => line.placement)).toEqual(['head', 'head', 'tail', 'tail']);
		expect(lines.map((line) => line.text)).toEqual([
			'解析路径：/repo/a.ts',
			'路径已纠正：a.ts → /repo/a.ts',
			'结果已截断：显示 1 KB/2 KB',
			'kernel note',
		]);
	});

	it('重复文本去重只保留一次', () => {
		const lines = buildReadNoteLines(
			{ resolvedPath: '/repo/a.ts', notes: ['解析路径：/repo/a.ts'] },
			defaultT,
		);
		expect(lines).toHaveLength(1);
	});

	it('缺字段或无 details 时不产出任何行', () => {
		expect(buildReadNoteLines(null, defaultT)).toEqual([]);
		expect(buildReadNoteLines(undefined, defaultT)).toEqual([]);
		expect(buildReadNoteLines({}, defaultT)).toEqual([]);
		expect(buildReadNoteLines({ truncated: false }, defaultT)).toEqual([]);
	});
});
