/**
 * guidedGoalInterviewCore 测试（SOP 提示词/五要素校验/目标结构构建）
 */

import {
  GUIDED_GOAL_INTERVIEW_PROMPT,
  GUIDED_GOAL_OBJECTIVE_SECTIONS,
  buildGuidedGoalObjective,
  hasExplicitDenylist,
  hasScopeBoundaries,
  hasStopConditions,
  hasVerificationCommand,
  isDecidableSuccessCriteria,
  isGuidedGoalObjectiveStructureComplete,
  parseAttemptCap,
  validateGuidedGoalFields,
} from '../guidedGoalInterviewCore';
import type { GuidedGoalFields } from '../guidedGoalInterviewCore';

/** 构造完全合规的五要素基线 */
function makeFields(overrides?: Partial<GuidedGoalFields>): GuidedGoalFields {
  return {
    successCriteria: '运行登录单元测试全部通过，且 pnpm build 退出码为 0',
    verification: '执行 `pnpm test src/login` 并确认退出码为 0',
    attemptCap: '最多尝试 5 次',
    boundaries: '仅允许修改 src/login 目录，禁止修改 package.json 与 src/main',
    stopConditions:
      '遇到需求歧义或高风险操作时停止并升级给用户；达到尝试上限即暂停',
    ...overrides,
  };
}

describe('GUIDED_GOAL_INTERVIEW_PROMPT', () => {
  it('包含逐轮单问与五要素钉死要求', () => {
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('每轮只提一个');
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('五要素');
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('成功判据必须二元且可判定');
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('尝试上限');
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('禁改清单');
    expect(GUIDED_GOAL_INTERVIEW_PROMPT).toContain('## Stop conditions');
  });

  it('固定章节顺序常量正确', () => {
    expect(GUIDED_GOAL_OBJECTIVE_SECTIONS).toEqual([
      '## Objective',
      '## Success criteria',
      '## Verification',
      '## Boundaries',
      '## Stop conditions',
    ]);
  });
});

describe('isDecidableSuccessCriteria', () => {
  it('识别测试/退出码/阈值等客观信号', () => {
    expect(isDecidableSuccessCriteria('所有测试通过')).toBe(true);
    expect(isDecidableSuccessCriteria('命令退出码为 0')).toBe(true);
    expect(isDecidableSuccessCriteria('coverage ≥ 85%')).toBe(true);
    expect(isDecidableSuccessCriteria('目标文件存在')).toBe(true);
  });

  it('拒绝主观或空描述', () => {
    expect(isDecidableSuccessCriteria('功能运行良好')).toBe(false);
    expect(isDecidableSuccessCriteria('done')).toBe(false);
    expect(isDecidableSuccessCriteria('   ')).toBe(false);
  });
});

describe('hasVerificationCommand', () => {
  it('识别命令与测试动作', () => {
    expect(hasVerificationCommand('执行 `pnpm test`')).toBe(true);
    expect(hasVerificationCommand('运行 npm run typecheck')).toBe(true);
  });

  it('拒绝模糊描述', () => {
    expect(hasVerificationCommand('大概看下效果')).toBe(false);
    expect(hasVerificationCommand('')).toBe(false);
  });
});

describe('parseAttemptCap', () => {
  it('解析中英文显式上限', () => {
    expect(parseAttemptCap('最多尝试 5 次')).toBe(5);
    expect(parseAttemptCap('上限 3 轮')).toBe(3);
    expect(parseAttemptCap('stop after 8 attempts')).toBe(8);
    expect(parseAttemptCap('max 2 tries')).toBe(2);
  });

  it('无显式正上限返回 null', () => {
    expect(parseAttemptCap('一直做到成功')).toBeNull();
    expect(parseAttemptCap('0 次')).toBeNull();
    expect(parseAttemptCap('')).toBeNull();
  });
});

describe('scope 与停止条件', () => {
  it('scope 需同时具备允许范围与禁改清单', () => {
    expect(hasScopeBoundaries('仅限 src/login 目录')).toBe(true);
    expect(hasScopeBoundaries('只改登录代码')).toBe(false);
    expect(hasExplicitDenylist('禁止修改 package.json')).toBe(true);
    expect(hasExplicitDenylist('修改 src/login')).toBe(false);
  });

  it('停止条件需含触发场景与停止动作', () => {
    expect(hasStopConditions('遇到歧义或风险时停止并升级')).toBe(true);
    expect(hasStopConditions('没问题就继续')).toBe(false);
    expect(hasStopConditions('')).toBe(false);
  });
});

describe('validateGuidedGoalFields', () => {
  it('合规五要素全部通过', () => {
    const result = validateGuidedGoalFields(makeFields());
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('模糊与缺失字段逐项报错', () => {
    const result = validateGuidedGoalFields(
      makeFields({
        successCriteria: '功能运行良好，代码干净',
        verification: '看看效果',
        attemptCap: '一直做到成功',
        boundaries: '只改登录相关代码',
        stopConditions: '没问题就继续',
      }),
    );
    expect(result.ok).toBe(false);
    const fields = result.errors.map((item) => item.field);
    expect(fields).toContain('successCriteria');
    expect(fields).toContain('verification');
    expect(fields).toContain('attemptCap');
    expect(fields).toContain('boundaries');
    expect(fields).toContain('stopConditions');
  });

  it('空字段统一报缺失', () => {
    const result = validateGuidedGoalFields(
      makeFields({
        successCriteria: '',
        verification: '',
        attemptCap: '',
        boundaries: '',
        stopConditions: '',
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(5);
  });
});

describe('buildGuidedGoalObjective', () => {
  it('生成固定顺序章节并并入 attempt 上限', () => {
    const objective = buildGuidedGoalObjective({
      objective: '实现登录校验',
      ...makeFields(),
    });
    expect(objective).toContain('## Objective');
    expect(objective).toContain('## Success criteria');
    expect(objective).toContain('## Verification');
    expect(objective).toContain('## Boundaries');
    expect(objective).toContain('## Stop conditions');
    expect(objective).toContain('尝试上限：最多尝试 5 次');
    expect(isGuidedGoalObjectiveStructureComplete(objective)).toBe(true);
  });

  it('章节顺序检测拒绝缺失或乱序', () => {
    expect(
      isGuidedGoalObjectiveStructureComplete('## Objective\n## Verification'),
    ).toBe(false);
    expect(
      isGuidedGoalObjectiveStructureComplete(
        '## Verification\n## Objective\n## Success criteria\n## Boundaries\n## Stop conditions',
      ),
    ).toBe(false);
  });
});
