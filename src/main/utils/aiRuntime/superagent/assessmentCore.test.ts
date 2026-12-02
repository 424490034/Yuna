// info 五道门逐一验证：规则覆盖、方向、命中、意图证据、观察模式降级

import {
  AssessmentViolation,
  assessmentOutcome,
  directionAllowed,
  type Assessment,
  type AssessmentSettings,
} from './assessmentCore';

/** 两条启用规则 */
const settingsOf = (acceptMode: AssessmentSettings['acceptMode'] = 'auto'): AssessmentSettings => ({
  enabledRules: [{ id: 'copy' }, { id: 'visual' }],
  acceptMode,
});

/** 合法方向 */
const okDirection = {
  implementation_requested: true,
  target_basis: 'specified' as const,
  requires_design_decision: false,
  evidence: '把按钮右边距改成 8px',
};

/** 组装 accept 研判 */
const acceptOf = (overrides: Partial<Assessment> = {}): Assessment => ({
  decision: 'accept',
  ruleAssessments: [
    { rule_id: 'copy', matched: false, reason: '不涉及文案' },
    { rule_id: 'visual', matched: true, reason: '明确了间距与目标元素' },
  ],
  direction: okDirection,
  title: '修正登录按钮右边距',
  scope: '登录页提交按钮',
  reason: '明确要求实现、目标已指定、无需设计决策',
  intentEvidence: '「把提交按钮的右边距改成 8px」',
  ...overrides,
});

describe('assessment 方向判定', () => {
	it('三条件全满足才算明确', () => {
		expect(directionAllowed(okDirection)).toBe(true);
	});

	it('未要求实现 → 不明确', () => {
		expect(directionAllowed({ ...okDirection, implementation_requested: false })).toBe(false);
	});

	it('目标未定 → 不明确', () => {
		expect(directionAllowed({ ...okDirection, target_basis: 'undetermined' })).toBe(false);
	});

	it('需要设计决策 → 不明确', () => {
		expect(directionAllowed({ ...okDirection, requires_design_decision: true })).toBe(false);
	});

	it('结构不合法（null / 非对象 / 缺字段）→ 不明确', () => {
		expect(directionAllowed(null)).toBe(false);
		expect(directionAllowed('specified')).toBe(false);
		expect(directionAllowed({})).toBe(false);
	});

	it('既有标准也可作为目标依据', () => {
		expect(directionAllowed({ ...okDirection, target_basis: 'existing-standard' })).toBe(true);
	});
});

describe('assessment 门 1：规则覆盖', () => {
	it('覆盖每条启用规则恰好一次：通过', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf(), 'explicit');
		expect(outcome.kind).toBe('accept');
	});

	it('漏判一条规则 → 抛错', () => {
		const assessment = acceptOf({ ruleAssessments: [{ rule_id: 'copy', matched: true, reason: 'x' }] });
		expect(() => assessmentOutcome(assessment, settingsOf(), 'explicit')).toThrow(AssessmentViolation);
	});

	it('重复判定同一规则 → 抛错', () => {
		const assessment = acceptOf({
			ruleAssessments: [
				{ rule_id: 'copy', matched: true, reason: 'x' },
				{ rule_id: 'copy', matched: false, reason: 'y' },
			],
		});
		expect(() => assessmentOutcome(assessment, settingsOf(), 'explicit')).toThrow(AssessmentViolation);
	});

	it('判定未知规则 id → 抛错', () => {
		const assessment = acceptOf({
			ruleAssessments: [
				{ rule_id: 'copy', matched: true, reason: 'x' },
				{ rule_id: 'unknown-rule', matched: true, reason: 'y' },
			],
		});
		expect(() => assessmentOutcome(assessment, settingsOf(), 'explicit')).toThrow(AssessmentViolation);
	});
});

describe('assessment 门 2：方向明确', () => {
	it('方向不明确 → 降级 ignore（directionUnsettled）', () => {
		const outcome = assessmentOutcome(
			acceptOf({ direction: { ...okDirection, target_basis: 'undetermined' } }),
			settingsOf(),
			'explicit',
		);
		expect(outcome.kind).toBe('ignore');
		expect((outcome.reason as { code: string }).code).toBe('directionUnsettled');
	});
});

describe('assessment 门 3：至少命中一条规则', () => {
	it('全部未命中 → 降级 ignore（noRuleMatched）', () => {
		const outcome = assessmentOutcome(
			acceptOf({
				ruleAssessments: [
					{ rule_id: 'copy', matched: false, reason: 'x' },
					{ rule_id: 'visual', matched: false, reason: 'y' },
				],
			}),
			settingsOf(),
			'explicit',
		);
		expect(outcome.kind).toBe('ignore');
		expect((outcome.reason as { code: string }).code).toBe('noRuleMatched');
	});
});

describe('assessment 门 4：意图证据', () => {
	it('accept 缺意图证据 → 抛错', () => {
		expect(() =>
			assessmentOutcome(acceptOf({ intentEvidence: undefined }), settingsOf(), 'explicit'),
		).toThrow(AssessmentViolation);
	});

	it('非 accept 不要求意图证据', () => {
		const outcome = assessmentOutcome(
			acceptOf({ decision: 'ignore', intentEvidence: undefined }),
			settingsOf(),
			'explicit',
		);
		expect(outcome.kind).toBe('ignore');
	});
});

describe('assessment 门 5：观察模式降级', () => {
	it('推断候选 + observe 模式 → 降级 ignore 并标 would_accept', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf('observe'), 'inferred');
		expect(outcome.kind).toBe('ignore');
		expect(outcome.audit.wouldAccept).toBe(true);
		expect(outcome.audit.proposal?.title).toBe('修正登录按钮右边距');
		expect((outcome.reason as { code: string }).code).toBe('observed');
	});

	it('推断候选 + off 模式 → 同样不实际接单', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf('off'), 'inferred');
		expect(outcome.kind).toBe('ignore');
		expect(outcome.audit.wouldAccept).toBe(true);
	});

	it('推断候选 + auto 模式 → 实际接单', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf('auto'), 'inferred');
		expect(outcome.kind).toBe('accept');
		expect(outcome.rules).toEqual(['visual']);
	});

	it('明确请求在 observe 模式下仍正常接单', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf('observe'), 'explicit');
		expect(outcome.kind).toBe('accept');
	});
});

describe('assessment 结果结构', () => {
	it('accept 携带标题、范围、命中规则与审计', () => {
		const outcome = assessmentOutcome(
			acceptOf({ acknowledgement: '收到，开始处理' }),
			settingsOf(),
			'explicit',
		);
		expect(outcome.title).toBe('修正登录按钮右边距');
		expect(outcome.scope).toBe('登录页提交按钮');
		expect(outcome.rules).toEqual(['visual']);
		expect(outcome.acknowledgement).toBe('收到，开始处理');
		expect(outcome.audit.matches).toEqual([{ rule_id: 'visual', reason: '明确了间距与目标元素' }]);
		expect(outcome.audit.intentEvidence).toContain('8px');
	});

	it('unavailable 原样透传并携带审计', () => {
		const outcome = assessmentOutcome(
			acceptOf({ decision: 'unavailable', reason: '无法判断目标元素' }),
			settingsOf(),
			'inferred',
		);
		expect(outcome.kind).toBe('unavailable');
		expect(outcome.reason).toEqual({ code: 'said', values: { text: '无法判断目标元素' } });
		expect(outcome.audit.ruleAssessments).toHaveLength(2);
	});

	it('未给 worktreeName 时结果不带 name 字段', () => {
		const outcome = assessmentOutcome(acceptOf(), settingsOf(), 'explicit');
		expect(outcome.name).toBeUndefined();
	});

	it('给了 worktreeName 时带 name 字段', () => {
		const outcome = assessmentOutcome(acceptOf({ worktreeName: 'fix-login-margin' }), settingsOf(), 'explicit');
		expect(outcome.name).toBe('fix-login-margin');
	});
});
