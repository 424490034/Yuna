/**
 * 结构化提问弹窗组件测试：分支渲染、字段级错误聚焦、选项备注与旧载荷兼容。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { UserInputRequestDialog } from '../UserInputRequestDialog';
import type { AgentUserInputRequest } from '../../../types/agentSessionTypes';

/** 构造请求基线 */
function makeRequest(
	questions: AgentUserInputRequest['questions'],
): AgentUserInputRequest {
	return {
		requestId: 'ui:test:1',
		agentId: 'agent-x',
		agentTitle: 'IDE Agent',
		createdAt: 1,
		questions,
	};
}

/** 提交按钮（antd 会在两个中文字符间插入空格，用正则匹配） */
function submitButton(): HTMLElement {
	return screen.getByRole('button', { name: /继\s*续/ });
}

/** 渲染弹窗并返回容器 */
function renderDialog(
	request: AgentUserInputRequest,
	onSubmit: (submission: {
		answers: Record<string, string | string[] | number>;
		optionNotes?: { questionId: string; option: string; text: string }[];
	}) => Promise<void>,
) {
	return render(
		<I18nProvider>
			<UserInputRequestDialog request={request} onSubmit={onSubmit} />
		</I18nProvider>,
	);
}

describe('UserInputRequestDialog 扩展字段', () => {
	it('旧 questions+options 载荷仍按单选提交字符串答案', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		renderDialog(
			makeRequest([
				{
					id: 'q1',
					header: '确认',
					question: '是否继续？',
					options: [
						{ label: '继续', description: '' },
						{ label: '停止', description: '' },
					],
				},
			]),
			onSubmit,
		);
		fireEvent.click(screen.getAllByRole('radio')[0]);
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledWith({ answers: { q1: '继续' } });
		});
	});

	it('多选未选择时展示错误并聚焦首个错误项', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		const { container } = renderDialog(
			makeRequest([
				{
					id: 'multi',
					header: '多选',
					question: '选择多项',
					kind: 'multiple',
					options: [
						{ label: 'A', description: '' },
						{ label: 'B', description: '' },
					],
				},
			]),
			onSubmit,
		);
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(screen.getByRole('alert').textContent).toBe('此项为必填');
		});
		expect(onSubmit).not.toHaveBeenCalled();
		const firstField = container.querySelector('.ref-user-input-question');
		expect(firstField?.contains(document.activeElement)).toBe(true);
	});

	it('多选选择多项后以数组提交', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		renderDialog(
			makeRequest([
				{
					id: 'multi',
					header: '多选',
					question: '选择多项',
					kind: 'multiple',
					options: [
						{ label: 'A', description: '' },
						{ label: 'B', description: '' },
					],
				},
			]),
			onSubmit,
		);
		const checkboxes = screen.getAllByRole('checkbox');
		fireEvent.click(checkboxes[0]);
		fireEvent.click(checkboxes[1]);
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledWith({
				answers: { multi: ['A', 'B'] },
			});
		});
	});

	it('多行文本必填校验', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		renderDialog(
			makeRequest([
				{
					id: 'text',
					header: '说明',
					question: '补充说明',
					kind: 'text',
				},
			]),
			onSubmit,
		);
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(screen.getByRole('alert').textContent).toBe('此项为必填');
		});
		fireEvent.change(screen.getByRole('textbox'), {
			target: { value: '详细说明' },
		});
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledWith({
				answers: { text: '详细说明' },
			});
		});
	});

	it('数字字段按 min/max 校验并提交数字', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		renderDialog(
			makeRequest([
				{
					id: 'num',
					header: '数量',
					question: '需要几个',
					kind: 'number',
					validation: { min: 1, max: 9 },
				},
			]),
			onSubmit,
		);
		const numberInput = screen.getByRole('spinbutton');
		fireEvent.change(numberInput, { target: { value: '12' } });
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(screen.getByRole('alert').textContent).toBe('不能大于 9');
		});
		fireEvent.change(numberInput, { target: { value: '3' } });
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledWith({ answers: { num: 3 } });
		});
	});

	it('未选中选项的备注随答案回传', async () => {
		const onSubmit = jest.fn().mockResolvedValue(undefined);
		renderDialog(
			makeRequest([
				{
					id: 'multi',
					header: '多选',
					question: '选择多项',
					kind: 'multiple',
					allowNotes: true,
					options: [
						{ label: 'A', description: '' },
						{ label: 'B', description: '' },
					],
				},
			]),
			onSubmit,
		);
		fireEvent.click(screen.getAllByRole('checkbox')[0]);
		const noteToggles = screen.getAllByRole('button', { name: '备注' });
		fireEvent.click(noteToggles[1]);
		fireEvent.change(
			screen.getByPlaceholderText('添加说明（未选中项也可备注）'),
			{ target: { value: '对 B 的说明' } },
		);
		fireEvent.click(submitButton());
		await waitFor(() => {
			expect(onSubmit).toHaveBeenCalledWith({
				answers: { multi: ['A'] },
				optionNotes: [
					{ questionId: 'multi', option: 'B', text: '对 B 的说明' },
				],
			});
		});
	});
});
