/**
 * 数值字段控件测试：合法提交、非法内联提示、恢复默认与未设置档位。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { AGENT_NUMERIC_FIELD_SPECS } from '../../../../../../../agent-chat/src/utils/agentNumericFieldValidation';
import {
	parseMaxToolRoundsOptionValue,
	resolveMaxToolRoundsOptionValue,
} from '../../../../../../../agent-chat/src/utils/maxToolRoundsSetting';
import { AgentNumericInputField } from '../../../../../../../agent-chat/src/components/settings/AgentNumericSettingField';
import { AgentNumericSelectField } from '../../../../../../../agent-chat/src/components/settings/AgentNumericSelectField';

const serviceSpec = AGENT_NUMERIC_FIELD_SPECS.serviceRegistryLimit;
const toolApprovalSpec = AGENT_NUMERIC_FIELD_SPECS.toolApprovalIdleTimeoutMs;
const maxToolRoundsSpec = AGENT_NUMERIC_FIELD_SPECS.maxToolRounds;
const workpoolSpec = AGENT_NUMERIC_FIELD_SPECS.workpoolMaxConcurrency;
const providerSpec = AGENT_NUMERIC_FIELD_SPECS.providerMaxConcurrency;

/** 渲染文本输入字段 */
function renderInput(value: number | undefined, onCommit: jest.Mock): HTMLInputElement {
	render(
		<I18nProvider>
			<AgentNumericInputField
				label="常驻服务条目上限"
				description="同一工作区内可同时登记的常驻服务数量上限。"
				spec={serviceSpec}
				value={value}
				onCommit={onCommit}
			/>
		</I18nProvider>,
	);
	return screen.getByLabelText('常驻服务条目上限') as HTMLInputElement;
}

describe('AgentNumericInputField', () => {
	it('未设置时展示默认值', () => {
		const onCommit = jest.fn();
		const input = renderInput(undefined, onCommit);
		expect(input.value).toBe('16');
	});

	it('合法输入提交且不显示错误', () => {
		const onCommit = jest.fn();
		const input = renderInput(16, onCommit);
		fireEvent.change(input, { target: { value: '32' } });
		expect(onCommit).toHaveBeenCalledWith(32);
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
	});

	it('空串显示内联错误且不提交', () => {
		const onCommit = jest.fn();
		const input = renderInput(16, onCommit);
		fireEvent.change(input, { target: { value: '' } });
		expect(screen.getByRole('alert')).toHaveTextContent('请输入有效数字');
		expect(onCommit).not.toHaveBeenCalled();
	});

	it('负数显示范围错误且不提交', () => {
		const onCommit = jest.fn();
		const input = renderInput(16, onCommit);
		fireEvent.change(input, { target: { value: '-3' } });
		expect(screen.getByRole('alert')).toHaveTextContent('超出允许范围');
		expect(onCommit).not.toHaveBeenCalled();
	});

	it('超过上限显示范围错误且不提交', () => {
		const onCommit = jest.fn();
		const input = renderInput(16, onCommit);
		fireEvent.change(input, { target: { value: '65' } });
		expect(screen.getByRole('alert')).toHaveTextContent('超出允许范围');
		expect(onCommit).not.toHaveBeenCalled();
	});

	it('非法输入后恢复默认清除错误并提交默认值', () => {
		const onCommit = jest.fn();
		const input = renderInput(16, onCommit);
		fireEvent.change(input, { target: { value: '0' } });
		expect(screen.getByRole('alert')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '恢复默认值：常驻服务条目上限' }));
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(onCommit).toHaveBeenCalledWith(16);
		expect(input.value).toBe('16');
	});
});

describe('AgentNumericSelectField', () => {
	it('选择合法档位提交数值', () => {
		const onCommit = jest.fn();
		render(
			<I18nProvider>
				<AgentNumericSelectField
					label="工具审批空闲超时"
					spec={toolApprovalSpec}
					value={0}
					options={[
						{ value: '0', label: '关闭' },
						{ value: '60000', label: '60 秒' },
					]}
					onCommit={onCommit}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: '工具审批空闲超时' }));
		fireEvent.click(screen.getByRole('option', { name: '60 秒' }));
		expect(onCommit).toHaveBeenCalledWith(60000);
	});

	it('恢复默认提交字段默认值', () => {
		const onCommit = jest.fn();
		render(
			<I18nProvider>
				<AgentNumericSelectField
					label="工具审批空闲超时"
					spec={toolApprovalSpec}
					value={60000}
					options={[
						{ value: '0', label: '关闭' },
						{ value: '60000', label: '60 秒' },
					]}
					onCommit={onCommit}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: '恢复默认值：工具审批空闲超时' }));
		expect(onCommit).toHaveBeenCalledWith(0);
	});

	it('未设置档位恢复时提交 undefined', () => {
		const onCommit = jest.fn();
		render(
			<I18nProvider>
				<AgentNumericSelectField
					label="单轮最大工具步数"
					spec={maxToolRoundsSpec}
					value={80}
					options={[
						{ value: 'default', label: '默认（50 步）' },
						{ value: '0', label: '不限制' },
						{ value: '80', label: '80' },
					]}
					onCommit={onCommit}
					resetToUnset
					resolveOptionValue={resolveMaxToolRoundsOptionValue}
					parseOptionValue={parseMaxToolRoundsOptionValue}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: '恢复默认值：单轮最大工具步数' }));
		expect(onCommit).toHaveBeenCalledWith(undefined);
	});

	it('workpool 并发上限恢复默认提交 4', () => {
		const onCommit = jest.fn();
		render(
			<I18nProvider>
				<AgentNumericSelectField
					label="workpool 并发上限"
					spec={workpoolSpec}
					value={8}
					options={[
						{ value: '4', label: '4' },
						{ value: '8', label: '8' },
					]}
					onCommit={onCommit}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: '恢复默认值：workpool 并发上限' }));
		expect(onCommit).toHaveBeenCalledWith(4);
	});

	it('provider 并发上限恢复默认提交 4', () => {
		const onCommit = jest.fn();
		render(
			<I18nProvider>
				<AgentNumericSelectField
					label="provider 并发上限"
					spec={providerSpec}
					value={0}
					options={[
						{ value: '0', label: '不限' },
						{ value: '4', label: '4' },
					]}
					onCommit={onCommit}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: '恢复默认值：provider 并发上限' }));
		expect(onCommit).toHaveBeenCalledWith(4);
	});
});
