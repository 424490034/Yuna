/**
 * 行为设置数值字段校验核测试：边界、NaN、空串、负数、超上限与清洗。
 */

import {
	AGENT_NUMERIC_FIELD_SPECS,
	resolveAgentNumericFieldValue,
	sanitizeAgentNumericFieldValue,
	sanitizeAgentNumericFields,
	validateAgentNumericInput,
	validateAgentNumericValue,
} from '../../../../../../agent-chat/src/utils/agentNumericFieldValidation';
import type { AgentCustomization } from '../../../../../../agent-chat/src/types/agentSettingsTypes';

const serviceSpec = AGENT_NUMERIC_FIELD_SPECS.serviceRegistryLimit;
const providerSpec = AGENT_NUMERIC_FIELD_SPECS.providerMaxConcurrency;

describe('validateAgentNumericInput', () => {
	it('空串返回 empty', () => {
		expect(validateAgentNumericInput('', serviceSpec)).toEqual({ ok: false, error: 'empty' });
		expect(validateAgentNumericInput('   ', serviceSpec)).toEqual({ ok: false, error: 'empty' });
	});

	it('非数字返回 not-number', () => {
		expect(validateAgentNumericInput('abc', serviceSpec)).toEqual({ ok: false, error: 'not-number' });
	});

	it('NaN 返回 not-number', () => {
		expect(validateAgentNumericInput('NaN', serviceSpec)).toEqual({ ok: false, error: 'not-number' });
	});

	it('负数低于下限返回 out-of-range', () => {
		expect(validateAgentNumericInput('-3', serviceSpec)).toEqual({ ok: false, error: 'out-of-range' });
	});

	it('超过上限返回 out-of-range', () => {
		expect(validateAgentNumericInput('65', serviceSpec)).toEqual({ ok: false, error: 'out-of-range' });
	});

	it('小数返回 not-integer', () => {
		expect(validateAgentNumericInput('1.5', serviceSpec)).toEqual({ ok: false, error: 'not-integer' });
	});

	it('边界值通过', () => {
		expect(validateAgentNumericInput('1', serviceSpec)).toEqual({ ok: true, value: 1 });
		expect(validateAgentNumericInput('64', serviceSpec)).toEqual({ ok: true, value: 64 });
	});

	it('允许 0 的字段通过 0', () => {
		expect(validateAgentNumericInput('0', providerSpec)).toEqual({ ok: true, value: 0 });
	});
});

describe('validateAgentNumericValue', () => {
	it('数字输入按约束校验', () => {
		expect(validateAgentNumericValue(16, serviceSpec)).toEqual({ ok: true, value: 16 });
		expect(validateAgentNumericValue(0, serviceSpec)).toEqual({ ok: false, error: 'out-of-range' });
	});

	it('非数字类型返回 not-number', () => {
		expect(validateAgentNumericValue(null, serviceSpec)).toEqual({ ok: false, error: 'not-number' });
		expect(validateAgentNumericValue({}, serviceSpec)).toEqual({ ok: false, error: 'not-number' });
	});
});

describe('resolveAgentNumericFieldValue', () => {
	it('未设置走默认值', () => {
		expect(resolveAgentNumericFieldValue(undefined, serviceSpec)).toEqual({
			value: 16,
			source: 'default',
		});
	});

	it('合法值原样返回', () => {
		expect(resolveAgentNumericFieldValue(32, serviceSpec)).toEqual({ value: 32, source: 'value' });
	});

	it('非法值回退默认并标记 invalid', () => {
		expect(resolveAgentNumericFieldValue(0, serviceSpec)).toEqual({ value: 16, source: 'invalid' });
		expect(resolveAgentNumericFieldValue(65, serviceSpec)).toEqual({ value: 16, source: 'invalid' });
	});
});

describe('sanitizeAgentNumericFieldValue', () => {
	it('保留未设置态', () => {
		expect(sanitizeAgentNumericFieldValue(undefined, serviceSpec)).toBeUndefined();
	});

	it('合法值原样返回（含允许的 0）', () => {
		expect(sanitizeAgentNumericFieldValue(16, serviceSpec)).toBe(16);
		expect(sanitizeAgentNumericFieldValue(0, providerSpec)).toBe(0);
	});

	it('非法值清洗为未设置态', () => {
		expect(sanitizeAgentNumericFieldValue(-1, serviceSpec)).toBeUndefined();
		expect(sanitizeAgentNumericFieldValue('abc', serviceSpec)).toBeUndefined();
	});
});

describe('sanitizeAgentNumericFields', () => {
	it('保留合法并发上限，provider 的 0（不限）不被清洗', () => {
		const next = sanitizeAgentNumericFields({
			workpoolMaxConcurrency: 8,
			providerMaxConcurrency: 0,
		} as AgentCustomization);
		expect(next.workpoolMaxConcurrency).toBe(8);
		expect(next.providerMaxConcurrency).toBe(0);
	});

	it('非法值统一清洗为未设置态', () => {
		const next = sanitizeAgentNumericFields({
			workpoolMaxConcurrency: 0,
			providerMaxConcurrency: 999,
			maxToolRounds: -1,
			roundHardTimeoutMs: 'abc',
			toolApprovalIdleTimeoutMs: 1.5,
			askTimeoutSeconds: 99999,
			serviceRegistryLimit: 0,
		} as unknown as AgentCustomization);
		expect(next.workpoolMaxConcurrency).toBeUndefined();
		expect(next.providerMaxConcurrency).toBeUndefined();
		expect(next.maxToolRounds).toBeUndefined();
		expect(next.roundHardTimeoutMs).toBeUndefined();
		expect(next.toolApprovalIdleTimeoutMs).toBeUndefined();
		expect(next.askTimeoutSeconds).toBeUndefined();
		expect(next.serviceRegistryLimit).toBeUndefined();
	});

	it('旧配置仅含部分字段时保留合法值，缺失字段保持未设置', () => {
		const next = sanitizeAgentNumericFields({
			workpoolMaxConcurrency: 6,
		} as AgentCustomization);
		expect(next.workpoolMaxConcurrency).toBe(6);
		expect(next.providerMaxConcurrency).toBeUndefined();
		expect(next.maxToolRounds).toBeUndefined();
	});
});
