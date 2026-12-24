/**
 * useToolApprovalKeyboard：输入法组合期间不触发拒绝/允许
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { useToolApprovalKeyboard } from '../../../../../../agent-chat/src/hooks/useToolApprovalKeyboard';

/** 审批卡键位探针属性 */
interface HarnessProps {
	/** 拒绝回调 */
	onDeny: jest.Mock;
	/** 拒绝并回传说明回调 */
	onDenyWithMessage: jest.Mock;
	/** 允许回调 */
	onAllow?: jest.Mock;
}

/** 审批卡键位探针：挂载键盘 hook 并渲染说明草稿输入框 */
function Harness({ onDeny, onDenyWithMessage, onAllow = jest.fn() }: HarnessProps) {
	// info 保护窗口已过（armedAt 取 0），组合输入门控是本用例关注点
	const armedAtRef = useRef(0);
	useToolApprovalKeyboard({
		active: true,
		armedAtRef,
		actionsDisabled: false,
		draft: '需要说明',
		sessionScope: false,
		onAllow,
		onDeny,
		onDenyWithMessage,
		runAction: (action) => {
			void action();
		},
		resetIdleTimeout: jest.fn(),
	});
	return <textarea aria-label="审批说明" />;
}

describe('useToolApprovalKeyboard 组合输入门控', () => {
	it('组合输入中的 Enter/Esc 不触发拒绝，组合结束后 Enter 正常拒绝并回传说明', () => {
		const onDeny = jest.fn();
		const onDenyWithMessage = jest.fn();
		render(<Harness onDeny={onDeny} onDenyWithMessage={onDenyWithMessage} />);
		const textarea = screen.getByLabelText('审批说明');

		fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
		fireEvent.keyDown(textarea, { key: 'Escape', isComposing: true });
		expect(onDenyWithMessage).not.toHaveBeenCalled();
		expect(onDeny).not.toHaveBeenCalled();

		fireEvent.keyDown(textarea, { key: 'Enter' });
		expect(onDenyWithMessage).toHaveBeenCalledWith('需要说明');

		fireEvent.keyDown(textarea, { key: 'Escape' });
		expect(onDeny).toHaveBeenCalledTimes(1);
	});
});
