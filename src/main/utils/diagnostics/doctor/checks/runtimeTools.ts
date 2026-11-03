// info 检查：托管工具安装健康（复用既有判定逻辑，适配为诊断引擎结论形状）

import type { CodeCliDoctorCheckResult } from '../../../../../shared/types/codeCli';
import type { DoctorProbeOutcome } from '../types';
import { checkManagedTools } from '../../../aiRuntime/codeCli/doctor';

type ManagedToolsOutcome = DoctorProbeOutcome<'runtime-managed-tools'>;

// info 旧结论变体 → 本检查目录变体（逐项显式映射，编译期兜住两侧演化不同步）
function toVariant(variant: CodeCliDoctorCheckResult['detail']): 'inventory-incomplete' | 'operation-in-flight' | 'broken-install' | 'version-mismatch' {
  switch (variant) {
    case 'inventory-incomplete':
    case 'operation-in-flight':
    case 'version-mismatch':
      return variant;
    default:
      return 'broken-install';
  }
}

// info 旧结论证据 → 引擎证据（工具健康信息可进入复制/导出视图）
function toEvidence(old: CodeCliDoctorCheckResult): ManagedToolsOutcome extends { evidence?: infer E } ? E : never {
  const toolEvidence = (old.tools ?? []).map((tool) => ({
    key: 'tool',
    value: tool,
    dataClass: 'public' as const,
  }));
  const rest = (old.evidence ?? []).map((item) => ({
    key: item.key,
    value: item.value,
    dataClass: 'public' as const,
  }));
  return [...toolEvidence, ...rest] as ManagedToolsOutcome extends { evidence?: infer E } ? E : never;
}

// info 旧结论 → 引擎结论（message 转入 devMessage，界面文案改走 i18n 详情变体）
async function toProbeOutcome(old: CodeCliDoctorCheckResult): Promise<ManagedToolsOutcome> {
  const shared = {
    devMessage: old.message,
    ...((old.tools?.length || old.evidence?.length) && { evidence: toEvidence(old) }),
  };
  if (old.status === 'pass') {
    return { status: 'pass', ...shared };
  }
  if (old.status === 'warn' || old.status === 'fail') {
    return {
      status: old.status,
      attribution: 'user-fixable',
      // info 旧结论的 detail 变体逐一映射到本检查目录
      detail: { variant: toVariant(old.detail) },
      actions: [],
      ...shared,
    };
  }
  // info 旧结论无 skip/error 形态，此分支仅为穷尽性兜底
  return { status: 'pass', devMessage: old.message };
}

export const managedToolsCheck = {
  id: 'runtime-managed-tools' as const,
  run: (): Promise<ManagedToolsOutcome> => checkManagedTools().then(toProbeOutcome),
  fixes: {},
};
