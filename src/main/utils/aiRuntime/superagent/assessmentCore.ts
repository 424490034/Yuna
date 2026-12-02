// info assessment 校验：模型判定 → 引擎结果的五道硬门
// info 门 1/4 抛错（调用方违约），门 2/3/5 降级（返回 ignore），accept 才需要 intent_evidence
// info 纯函数：不读写存储、不调模型

import type { SaReason } from '../../../../shared/ide/superagent/codes';

/** 单条规则判定 */
export interface RuleAssessment {
  /** 规则 id */
  rule_id: string;
  /** 是否命中 */
  matched: boolean;
  /** 判定理由 */
  reason: string;
}

/** 方向判定（三元：是否要求实现 / 目标是否已定 / 是否需要设计决策） */
export interface AdmissionDirection {
  /** 确实要求实现 */
  implementation_requested: boolean;
  /** 目标依据：指定 / 既有标准 / 未定 */
  target_basis: 'specified' | 'existing-standard' | 'undetermined';
  /** 是否仍需产品/设计决策 */
  requires_design_decision: boolean;
  /** 判定依据摘录 */
  evidence: string;
}

/** 模型产出的研判结果 */
export interface Assessment {
  /** 顶层决定 */
  decision: 'accept' | 'ignore' | 'unavailable';
  /** 逐规则判定：必须覆盖每条 enabled 规则恰好一次 */
  ruleAssessments: RuleAssessment[];
  /** 方向判定 */
  direction: unknown;
  /** 工单标题 */
  title: string;
  /** 工作范围 */
  scope: string;
  /** 判定理由 */
  reason: string;
  /** 意图证据（accept 必填） */
  intentEvidence?: string | null;
  /** 确认语（发给用户的回执） */
  acknowledgement?: string | null;
  /** 工作目录名 */
  worktreeName?: string;
}

/** 审计数据（随 Decision 落库，供面板逐规则展示） */
export interface AssessmentAudit {
  /** 命中的规则 */
  matches: Array<{ rule_id: string; reason: string }>;
  /** 逐规则判定 */
  ruleAssessments: RuleAssessment[];
  /** 方向判定 */
  direction: unknown;
  /** 意图证据 */
  intentEvidence?: string;
  /** 观察模式下的「本可接单」提案 */
  wouldAccept?: true;
  /** 观察模式下的提案内容 */
  proposal?: { title: string; scope: string; worktreeName?: string };
}

/** 引擎侧的研判结果 */
export interface AssessmentOutcome {
  /** 决定类型 */
  kind: 'accept' | 'ignore' | 'unavailable';
  /** 审计数据 */
  audit: AssessmentAudit;
  /** 判定理由（accept/ignore 必填，unavailable 可无） */
  reason?: SaReason | SaReason[];
  /** 工单标题（accept 必填） */
  title?: string;
  /** 工作范围（accept 必填） */
  scope?: string;
  /** 确认语（accept 可选） */
  acknowledgement?: string;
  /** 命中的规则 id（accept 必填） */
  rules?: string[];
  /** 工作目录名（accept 可选） */
  name?: string;
}

/** 校验依赖的最小配置面 */
export interface AssessmentSettings {
  /** 启用中的规则（顺序无关） */
  enabledRules: Array<{ id: string }>;
  /** 接受模式三档 */
  acceptMode: 'off' | 'observe' | 'auto';
}

/** assessment 校验拒绝（模型产出的结构违约） */
export class AssessmentViolation extends Error {
  constructor(readonly code: 'ruleCoverage' | 'missingIntentEvidence') {
    super(
      code === 'ruleCoverage'
        ? 'Exactly one assessment for every enabled rule is required; disabled, unknown or missing rule IDs are not allowed'
        : 'Acceptance requires intent_evidence',
    );
    this.name = 'AssessmentViolation';
  }
}

/**
 * 判断方向是否明确可执行。
 * info 三条件全部满足才算明确：确实要求实现、目标已定、无需设计决策。
 * @param value 原始方向判定
 * @returns 是否可执行
 */
export function directionAllowed(value: unknown): value is AdmissionDirection {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const direction = value as Partial<AdmissionDirection>;
  return (
    direction.implementation_requested === true &&
    direction.target_basis !== undefined &&
    direction.target_basis !== 'undetermined' &&
    direction.requires_design_decision === false
  );
}

/**
 * 校验并转换模型研判结果为引擎结果。
 * @param assessment 模型产出
 * @param settings 校验配置
 * @param strength 该候选的准入强度
 * @returns 引擎侧结果
 * @throws AssessmentViolation 规则覆盖不全或 accept 缺意图证据
 */
export function assessmentOutcome(
  assessment: Assessment,
  settings: AssessmentSettings,
  strength: 'explicit' | 'inferred',
): AssessmentOutcome {
  const enabled = settings.enabledRules;
  const judged = assessment.ruleAssessments;
  const ids = new Set(judged.map((item) => item.rule_id));

  // info 门 1：每条 enabled 规则恰好判定一次（不允许多、漏、未知）
  if (judged.length !== enabled.length || ids.size !== judged.length || enabled.some((rule) => !ids.has(rule.id))) {
    throw new AssessmentViolation('ruleCoverage');
  }

  const matches = judged
    .filter((item) => item.matched)
    .map(({ rule_id, reason }) => ({ rule_id, reason }));
  const audit: AssessmentAudit = {
    matches,
    ruleAssessments: judged,
    direction: assessment.direction,
    ...(assessment.intentEvidence ? { intentEvidence: assessment.intentEvidence } : {}),
  };

  // info 非 accept 直接透传（ignore / unavailable 不做后续硬门）
  if (assessment.decision !== 'accept') {
    return { kind: assessment.decision, reason: { code: 'said', values: { text: assessment.reason } }, audit };
  }

  // info 门 2：方向不明确 → 降级 ignore
  if (!directionAllowed(assessment.direction)) {
    return { kind: 'ignore', audit, reason: { code: 'directionUnsettled' } };
  }

  // info 门 3：没有命中任何规则 → 降级 ignore
  if (!matches.length) {
    return { kind: 'ignore', audit, reason: { code: 'noRuleMatched' } };
  }

  // info 门 4：accept 必须给意图证据（模型违约，抛错交调用方处理）
  if (!assessment.intentEvidence) {
    throw new AssessmentViolation('missingIntentEvidence');
  }

  const { title, scope, worktreeName: name } = assessment;

  // info 门 5：推断候选在非 auto 模式下只记录「本可接单」，不实际接单
  if (strength === 'inferred' && settings.acceptMode !== 'auto') {
    return {
      kind: 'ignore',
      audit: {
        ...audit,
        wouldAccept: true,
        proposal: { title, scope, ...(name ? { worktreeName: name } : {}) },
      },
      reason: { code: 'observed', values: { text: assessment.reason } },
    };
  }

  return {
    kind: 'accept',
    title,
    scope,
    reason: { code: 'said', values: { text: assessment.reason } },
    ...(assessment.acknowledgement ? { acknowledgement: assessment.acknowledgement } : {}),
    rules: matches.map((match) => match.rule_id),
    audit,
    ...(name ? { name } : {}),
  };
}
