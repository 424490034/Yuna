// info 检查：托管工具安装健康（复用既有判定逻辑，适配为诊断引擎结论形状）

import type { CodeCliDoctorCheckResult } from '../../../../../shared/types/codeCli';
import type { DoctorFixContext, DoctorFixOutcome, DoctorProbeOutcome } from '../types';
import { checkManagedTools } from '../../../aiRuntime/codeCli/doctor';
import { BinaryManager } from '../../../binary/BinaryManager';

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
    const variant = toVariant(old.detail);
    // info 安装损坏/版本不一致可定向重装：逐工具提供 target，未点名时不提供一键全量修复
    const actions =
      (variant === 'broken-install' || variant === 'version-mismatch') && old.tools?.length
        ? old.tools.map((tool) => ({ kind: 'fix' as const, fixId: 'reinstall', target: tool }))
        : [];
    return {
      status: old.status,
      attribution: 'user-fixable',
      // info 旧结论的 detail 变体逐一映射到本检查目录
      detail: { variant },
      actions,
      ...shared,
    };
  }
  // info 旧结论无 skip/error 形态，此分支仅为穷尽性兜底
  return { status: 'pass', devMessage: old.message };
}

/**
 * 重装/修复单个托管二进制：安装到版本化槽位，失败时旧安装槽保留（不可回滚）
 *
 * @param ctx 修复上下文（target 为工具名）
 * @returns 修复结论
 */
async function reinstallManagedTool(ctx: DoctorFixContext): Promise<DoctorFixOutcome> {
  const target = ctx.target?.trim();
  if (!target) {
    return { status: 'failed', message: '缺少待修复工具名' };
  }
  const result = await BinaryManager.installTool(target);
  if (!result.ok) {
    return {
      status: 'failed',
      message: `${result.message ?? '重装失败'}（旧安装槽保留，不可回滚）`,
    };
  }
  return { status: 'fixed' };
}

export const managedToolsCheck = {
  id: 'runtime-managed-tools' as const,
  run: (): Promise<ManagedToolsOutcome> => checkManagedTools().then(toProbeOutcome),
  fixes: { reinstall: reinstallManagedTool },
};
