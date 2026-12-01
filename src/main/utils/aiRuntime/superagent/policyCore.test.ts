// info Policy 版本化单测：同配置同 hash、规则/模式/白名单变化都会改版本、影响分析只覆盖活工单

import {
  POLICY_REVISION,
  mandateHolds,
  policyEffects,
  policyVersion,
  type PolicyTicketView,
  type PolicyVersionInput,
} from './policyCore';

/** 组装配置 */
const policyOf = (overrides: Partial<PolicyVersionInput> = {}): PolicyVersionInput => ({
	rules: [
		{ id: 'copy', name: '文案修正', enabled: true, instruction: '修正错别字' },
		{ id: 'visual', name: '视觉修正', enabled: true, instruction: '修正间距' },
	],
	acceptMode: 'observe',
	sources: { github: { allowed: [{ id: 'alice' }], admission: {} } },
	...overrides,
});

/** 组装工单视图 */
const ticketOf = (overrides: Partial<PolicyTicketView> = {}): PolicyTicketView => ({
	id: 'T-1',
	strength: 'explicit',
	rules: ['visual'],
	actor: { source: 'github', id: 'alice' },
	...overrides,
});

describe('policyVersion', () => {
	it('同配置同 hash（可重复计算）', () => {
		expect(policyVersion(policyOf())).toBe(policyVersion(policyOf()));
	});

	it('规则顺序不同但集合相同 → 同 hash', () => {
		const reversed = policyOf({
			rules: [
				{ id: 'visual', name: '视觉修正', enabled: true, instruction: '修正间距' },
				{ id: 'copy', name: '文案修正', enabled: true, instruction: '修正错别字' },
			],
		});
		expect(policyVersion(reversed)).toBe(policyVersion(policyOf()));
	});

	it('改规则指令 → hash 变化', () => {
		const changed = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: true, instruction: '改后的指令' },
				{ id: 'visual', name: '视觉修正', enabled: true, instruction: '修正间距' },
			],
		});
		expect(policyVersion(changed)).not.toBe(policyVersion(policyOf()));
	});

	it('停用规则 → hash 变化', () => {
		const changed = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: false, instruction: '修正错别字' },
				{ id: 'visual', name: '视觉修正', enabled: true, instruction: '修正间距' },
			],
		});
		expect(policyVersion(changed)).not.toBe(policyVersion(policyOf()));
	});

	it('改接受模式 → hash 变化', () => {
		expect(policyVersion(policyOf({ acceptMode: 'auto' }))).not.toBe(policyVersion(policyOf()));
	});

	it('改白名单 → hash 变化', () => {
		const changed = policyOf({ sources: { github: { allowed: [{ id: 'alice' }, { id: 'bob' }] } } });
		expect(policyVersion(changed)).not.toBe(policyVersion(policyOf()));
	});

	it('版本号带修订前缀（结构性变更可追踪）', () => {
		expect(POLICY_REVISION).toBe('mandate-v1');
		expect(policyVersion(policyOf())).toMatch(/^[0-9a-f]{32}$/);
	});
});

describe('policyEffects', () => {
	it('规则指令变更 → 通知该工单', () => {
		const after = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: true, instruction: '修正错别字' },
				{ id: 'visual', name: '视觉修正（改）', enabled: true, instruction: '修正间距与对齐' },
			],
		});
		const effects = policyEffects([ticketOf()], policyOf(), after);
		expect(effects.get('T-1')?.rules).toEqual([
			{ id: 'visual', name: '视觉修正（改）', change: 'changed', instruction: '修正间距与对齐' },
		]);
	});

	it('规则被停用 → 标记 disabled', () => {
		const after = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: true, instruction: '修正错别字' },
				{ id: 'visual', name: '视觉修正', enabled: false, instruction: '修正间距' },
			],
		});
		const effects = policyEffects([ticketOf()], policyOf(), after);
		expect(effects.get('T-1')?.rules?.[0]).toEqual({ id: 'visual', name: '视觉修正', change: 'disabled' });
	});

	it('请求者被移出白名单 → requesterAllowed=false', () => {
		const after = policyOf({ sources: { github: { allowed: [] } } });
		const effects = policyEffects([ticketOf()], policyOf(), after);
		expect(effects.get('T-1')?.requesterAllowed).toBe(false);
		expect(effects.get('T-1')?.requester).toEqual({ source: 'github', id: 'alice' });
	});

	it('接受模式离开 auto → 推断工单标记 proactive=false，明确工单不受影响', () => {
		const before = policyOf({ acceptMode: 'auto' });
		const after = policyOf({ acceptMode: 'observe' });
		const effects = policyEffects(
			[ticketOf({ id: 'T-inferred', strength: 'inferred' }), ticketOf({ id: 'T-explicit', strength: 'explicit' })],
			before,
			after,
		);
		expect(effects.get('T-inferred')?.proactive).toBe(false);
		expect(effects.has('T-explicit')).toBe(false);
	});

	it('已结束工单不参与影响分析', () => {
		const after = policyOf({ sources: { github: { allowed: [] } } });
		const effects = policyEffects([ticketOf({ ended: { at: 'x' } })], policyOf(), after);
		expect(effects.size).toBe(0);
	});

	it('无变化的配置不产生任何影响', () => {
		expect(policyEffects([ticketOf()], policyOf(), policyOf()).size).toBe(0);
	});

	it('未依据任何规则的工单不受规则变化影响', () => {
		const after = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: false, instruction: '修正错别字' },
				{ id: 'visual', name: '视觉修正', enabled: true, instruction: '修正间距' },
			],
		});
		const effects = policyEffects([ticketOf({ rules: [] })], policyOf(), after);
		expect(effects.size).toBe(0);
	});
});

describe('mandateHolds（恢复前重新校验）', () => {
	it('白名单与规则都在 → 仍成立', () => {
		expect(mandateHolds(ticketOf(), policyOf())).toBe(true);
	});

	it('请求者不在白名单 → 不成立', () => {
		expect(mandateHolds(ticketOf(), policyOf({ sources: { github: { allowed: [] } } }))).toBe(false);
	});

	it('依据的规则被停用 → 不成立', () => {
		const policy = policyOf({
			rules: [
				{ id: 'copy', name: '文案修正', enabled: true, instruction: '修正错别字' },
				{ id: 'visual', name: '视觉修正', enabled: false, instruction: '修正间距' },
			],
		});
		expect(mandateHolds(ticketOf(), policy)).toBe(false);
	});

	it('推断授权在非 auto 模式下不成立；明确授权仍成立', () => {
		const policy = policyOf({ acceptMode: 'observe' });
		expect(mandateHolds(ticketOf({ strength: 'inferred' }), policy)).toBe(false);
		expect(mandateHolds(ticketOf({ strength: 'explicit' }), policy)).toBe(true);
	});

	it('推断授权在 auto 模式下成立', () => {
		expect(mandateHolds(ticketOf({ strength: 'inferred' }), policyOf({ acceptMode: 'auto' }))).toBe(true);
	});
});
