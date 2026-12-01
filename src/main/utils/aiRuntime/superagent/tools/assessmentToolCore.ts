// info orchestrator_eval_decide 的入参 schema：模型产出的结构性断言
// info 与 assessmentOutcome 的五道门分工明确：本层只挡形状（枚举/长度/去重），语义门在内核

import { z } from 'zod';

/** 单条规则判定 */
const ruleAssessmentSchema = z.strictObject({
  rule_id: z.string().min(1),
  matched: z.boolean(),
  reason: z.string().min(1).max(500),
});

/** 方向判定 */
const directionSchema = z.strictObject({
  implementation_requested: z.boolean(),
  target_basis: z.enum(['specified', 'existing-standard', 'undetermined']),
  requires_design_decision: z.boolean(),
  evidence: z.string().min(1).max(700),
});

/** 工作目录名：1~4 个小写英文词 */
export const worktreeNameSchema = z
  .string()
  .max(32)
  .regex(/^[a-z]+(?:-[a-z0-9]+){0,3}$/, 'Use 1-4 short English words in lowercase kebab-case, at most 32 characters');

/** 判定入参 schema */
export const assessmentSchema = z
  .strictObject({
    trigger_id: z.string().min(1),
    decision: z.enum(['accept', 'ignore', 'unavailable']),
    ruleAssessments: z
      .array(ruleAssessmentSchema)
      .refine(
        (items) => new Set(items.map((item) => item.rule_id)).size === items.length,
        'Duplicate rule assessment IDs',
      ),
    direction: directionSchema,
    title: z.string().min(1).max(160),
    scope: z.string().max(1500),
    reason: z.string().min(1).max(500),
    intentEvidence: z.string().trim().min(1).max(700).nullish(),
    acknowledgement: z.string().trim().min(1).max(200).nullish(),
    worktreeName: worktreeNameSchema.optional(),
  })
  .refine(
    (value) =>
      value.decision !== 'accept' ||
      value.direction.implementation_requested !== true ||
      value.direction.target_basis === 'undetermined' ||
      value.direction.requires_design_decision === true ||
      !value.ruleAssessments.some((rule) => rule.matched) ||
      Boolean(value.worktreeName),
    { message: 'Accepted work requires a short English worktreeName', path: ['worktreeName'] },
  );
