/**
 * cfg:// 设置写审批卡组件测试：三键（允许一次/本会话允许/拒绝）回调与请求期 loading。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { CfgApprovalCard, type CfgApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/CfgApprovalCard';

/** 构造审批 payload 基线 */
function makePayload(overrides: Partial<CfgApprovalPayload> = {}): CfgApprovalPayload {
	return {
		approvalId: 'cfg-t1-0',
		path: 'agent.xdevTools',
		previous: 'true',
		value: 'false',
		save: false,
		...overrides,
	};
}

/** 渲染审批卡（默认中文 i18n） */
function renderCard(payload: CfgApprovalPayload | null, onDecision: jest.Mock, loading?: boolean) {
	return render(
		<I18nProvider>
			<CfgApprovalCard payload={payload} onDecision={onDecision} loading={loading} />
		</I18nProvider>,
	);
}

describe('CfgApprovalCard', () => {
	it('payload 为空时不渲染', () => {
		const { container } = renderCard(null, jest.fn());
		expect(container.firstChild).toBeNull();
	});

	it('渲染三键并展示 path/previous/value 与作用域徽标', () => {
		const { getByText } = renderCard(makePayload(), jest.fn());
		expect(getByText('允许一次')).toBeTruthy();
		expect(getByText('本会话允许')).toBeTruthy();
		expect(getByText('拒绝')).toBeTruthy();
		expect(getByText(/agent\.xdevTools: true → false/)).toBeTruthy();
		expect(getByText('仅本会话')).toBeTruthy();
	});

	it('save 为真时展示持久徽标与 shadowedBy 提示', () => {
		const { getByText } = renderCard(makePayload({ save: true, shadowedBy: 'project config' }), jest.fn());
		expect(getByText('持久保存')).toBeTruthy();
		expect(getByText(/project config/)).toBeTruthy();
	});

	it('三键分别回调 once/session/deny', () => {
		const onDecision = jest.fn();
		const { getByText } = renderCard(makePayload(), onDecision);
		getByText('允许一次').click();
		getByText('本会话允许').click();
		getByText('拒绝').click();
		expect(onDecision.mock.calls.map((call) => call[0])).toEqual(['once', 'session', 'deny']);
	});

	it('loading 为真时禁用全部按钮', () => {
		const { getByText } = renderCard(makePayload(), jest.fn(), true);
		for (const label of ['允许一次', '本会话允许', '拒绝']) {
			expect((getByText(label) as HTMLButtonElement).disabled).toBe(true);
		}
	});
});
