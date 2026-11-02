// info 检查：Claude Code 登录态（复用既有判定逻辑，适配为诊断引擎结论形状）

import type { DoctorProbeOutcome } from '../types';
import { checkClaudeCodeLogin } from '../../../aiRuntime/codeCli/doctor';

type ClaudeLoginOutcome = DoctorProbeOutcome<'runtime-claude-login'>;

// info 旧结论 → 引擎结论（message 转入 devMessage，界面文案改走 i18n 详情变体）
async function toProbeOutcome(
  old: Awaited<ReturnType<typeof checkClaudeCodeLogin>>,
): Promise<ClaudeLoginOutcome> {
  const shared = {
    devMessage: old.message,
    ...((old.evidence?.length || old.tools?.length) && {
      evidence: [
        ...(old.tools ?? []).map((tool) => ({ key: 'tool', value: tool, dataClass: 'public' as const })),
        ...(old.evidence ?? []).map((item) => ({ key: item.key, value: item.value, dataClass: 'public' as const })),
      ],
    }),
  };
  if (old.status === 'pass') {
    return { status: 'pass', ...shared };
  }
  if (old.status === 'warn' || old.status === 'fail') {
    return {
      status: old.status,
      attribution: 'user-fixable',
      // info 旧结论变体唯一映射：not-logged-in（未登录是本检查唯一告警形态）
      detail: { variant: 'not-logged-in' },
      actions: [],
      ...shared,
    };
  }
  // info 旧结论无 skip/error 形态，此分支仅为穷尽性兜底
  return { status: 'pass', devMessage: old.message };
}

export const claudeLoginCheck = {
  id: 'runtime-claude-login' as const,
  run: (): Promise<ClaudeLoginOutcome> => checkClaudeCodeLogin().then(toProbeOutcome),
  fixes: {},
};
