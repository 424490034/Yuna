/**
 * extProposedApi 纯核单测：策略归一与放行表构建（清单 IO 不在本单测覆盖）。
 */
import {
	buildProposedApiGrants,
	normalizeProposedApiPolicy,
	type ProposedApiRequest,
} from './extProposedApi';

describe('normalizeProposedApiPolicy', () => {
	it('all 归一为 all', () => {
		expect(normalizeProposedApiPolicy('all')).toBe('all');
	});

	it('未知值与缺省归一为 off', () => {
		expect(normalizeProposedApiPolicy('off')).toBe('off');
		expect(normalizeProposedApiPolicy(undefined)).toBe('off');
		expect(normalizeProposedApiPolicy('weird')).toBe('off');
	});
});

describe('buildProposedApiGrants', () => {
	const requests: ProposedApiRequest[] = [
		{ id: 'GitHub.copilot-chat', proposals: ['inlineCompletionsAdditions', 'inlineCompletionsAdditions'] },
		{ id: 'vendor.ext', proposals: [] },
		{ id: '   ', proposals: ['x'] },
	];

	it('策略 off 返回空表', () => {
		expect(buildProposedApiGrants(requests, 'off')).toEqual({});
	});

	it('策略 all 逐扩展放行并去重，空申请不入表', () => {
		expect(buildProposedApiGrants(requests, 'all')).toEqual({
			'GitHub.copilot-chat': ['inlineCompletionsAdditions'],
		});
	});

	it('all 下空申请列表整体返回空表', () => {
		expect(buildProposedApiGrants([], 'all')).toEqual({});
	});
});
