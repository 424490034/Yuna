/**
 * ACP 权限选项作用域与顺序纯函数测试：
 * 选项统一为「允许在前、拒绝在后，单次优先于始终」；
 * 未知 kind 保持原顺序并排在已知项之后；作用域按 kind 映射。
 */
jest.mock('antd', () => ({
	App: { useApp: () => ({ message: { error: jest.fn() } }) },
}));
jest.mock('../../../../../../../agent-chat/src/apis/codeCliAcp', () => ({
	useCodeCliAcpPermissionConfirm: () => [{}, jest.fn()],
}));
jest.mock('../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
	getAcpVisibleThreadId: () => null,
	useAcpVisibleDraft: () => null,
}));

import {
	orderAcpPermissionOptions,
	resolveAcpPermissionScope,
} from '../../../../../../../agent-chat/src/components/panel/AgentChatAcpPermissionCard';

/** 构造权限选项基线 */
function option(optionId: string, kind: string): { optionId: string; name: string; kind: string } {
	return { optionId, name: optionId, kind };
}

describe('ACP 权限选项作用域与顺序', () => {
	it('按允许在前、单次优先于始终稳定排序', () => {
		const input = [
			option('d', 'reject_always'),
			option('c', 'reject_once'),
			option('b', 'allow_always'),
			option('a', 'allow_once'),
		];
		expect(orderAcpPermissionOptions(input).map((item) => item.optionId)).toEqual([
			'a',
			'b',
			'c',
			'd',
		]);
	});

	it('未知 kind 保持原顺序并排在已知项之后', () => {
		const input = [option('x', 'custom_kind'), option('c', 'reject_once'), option('y', 'other')];
		expect(orderAcpPermissionOptions(input).map((item) => item.optionId)).toEqual([
			'c',
			'x',
			'y',
		]);
	});

	it('作用域映射：单次 / 始终 / 未知', () => {
		expect(resolveAcpPermissionScope('allow_once')).toBe('once');
		expect(resolveAcpPermissionScope('reject_once')).toBe('once');
		expect(resolveAcpPermissionScope('allow_always')).toBe('always');
		expect(resolveAcpPermissionScope('reject_always')).toBe('always');
		expect(resolveAcpPermissionScope('custom_kind')).toBeUndefined();
	});
});
