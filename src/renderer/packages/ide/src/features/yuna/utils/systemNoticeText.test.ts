import { collapseNoticeWhitespace, stripSystemNoticeEnvelope, summarizeSystemNotice } from '../../../../../agent-chat/src/utils/systemNoticeText';

describe('stripSystemNoticeEnvelope', () => {
	it('剥离系统通知信封，保留信封内正文', () => {
		expect(stripSystemNoticeEnvelope('<system-notice>\n后台任务已结束。\n</system-notice>')).toBe(
			'后台任务已结束。',
		);
	});

	it('保留信封外的真实输出正文', () => {
		const text = '<system-notice>后台任务已结束。</system-notice>\n\n命令输出文本';
		expect(stripSystemNoticeEnvelope(text)).toBe('后台任务已结束。\n\n命令输出文本');
	});

	it('无信封时原样返回并统一换行', () => {
		expect(stripSystemNoticeEnvelope('第一行\r\n第二行')).toBe('第一行\n第二行');
	});
});

describe('collapseNoticeWhitespace / summarizeSystemNotice', () => {
	it('压缩多行空白为单行', () => {
		expect(collapseNoticeWhitespace('第一行\n\n  第二行\t第三行')).toBe('第一行 第二行 第三行');
	});

	it('摘要先剥离信封再压缩空白', () => {
		const text = '<system-notice>\n任务完成\n</system-notice>';
		expect(summarizeSystemNotice(text)).toBe('任务完成');
	});

	it('超长摘要按字符预算截断并追加省略号', () => {
		const summary = summarizeSystemNotice('a'.repeat(200), 10);
		expect(summary).toBe(`${'a'.repeat(9)}…`);
	});
});
