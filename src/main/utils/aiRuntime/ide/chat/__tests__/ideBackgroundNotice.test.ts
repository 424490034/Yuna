/**
 * 后台化 notice 文案单测 — 转后台后的等待说明与截止时间语义。
 *
 * 覆盖：有截止时间时不再宣称「无截止时间」；无截止时间时保留原措辞；
 * 常驻服务形态文案独立；steer 前缀保留。
 */

import { formatIdeBackgroundNotice } from '../ideAsyncJobs';

describe('formatIdeBackgroundNotice', () => {
	it('有截止时间时不宣称「无截止时间」', () => {
		const notice = formatIdeBackgroundNotice('job_1', false, false, true);
		expect(notice).toContain('job_1');
		expect(notice).toContain('still running;');
		expect(notice).not.toContain('without timeout');
	});

	it('无截止时间时保留「无截止时间」措辞', () => {
		const notice = formatIdeBackgroundNotice('job_2', false, false, false);
		expect(notice).toContain('without timeout');
	});

	it('缺省按有截止时间处理', () => {
		expect(formatIdeBackgroundNotice('job_3', false)).not.toContain('without timeout');
	});

	it('常驻服务形态不宣称会交付结果', () => {
		const notice = formatIdeBackgroundNotice('job_4', false, true, true);
		expect(notice).toContain('long-running service');
		expect(notice).toContain('do not poll or re-run it');
	});

	it('steer 提前转后台时带原因前缀', () => {
		const notice = formatIdeBackgroundNotice('job_5', true, false, true);
		expect(notice).toContain('Backgrounded early due to a new user message.');
	});
});
