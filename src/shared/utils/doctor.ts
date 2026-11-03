// info 诊断引擎共享工具：请求守卫与 i18n key 构造（渲染层与主进程共用）

import {
  DOCTOR_CHECK_CATALOG,
  type DoctorCheckId,
  type DoctorDetailVariant,
  type DoctorFixMeta,
  type DoctorFixRequest,
} from '../types/doctor';

// info 非法输入守卫：checkId 必须存在于检查目录
export function isDoctorCheckId(value: unknown): value is DoctorCheckId {
  return typeof value === 'string' && Object.hasOwn(DOCTOR_CHECK_CATALOG, value);
}

/**
 * 修复请求守卫（不可信输入防线）：
 * checkId 存在、fixId 确实被该检查声明、targeted 修复必须携带非空 target（非 targeted 禁止携带）
 */
export function isDoctorFixRequest(value: unknown): value is DoctorFixRequest {
  if (typeof value !== 'object' || value === null) return false;
  const { runId, checkId, fixId, target } = value as Record<string, unknown>;
  if (typeof runId !== 'string' || runId.length === 0) return false;
  if (!isDoctorCheckId(checkId) || typeof fixId !== 'string') return false;
  // info 显式收窄为目录元数据类型（联合成员的 targeted 字段未必存在）
  const meta: DoctorFixMeta | undefined = DOCTOR_CHECK_CATALOG[checkId].fixes.find((fix) => fix.id === fixId);
  if (!meta) return false;
  return meta.targeted ? typeof target === 'string' && target.length > 0 : !Object.hasOwn(value, 'target');
}

// info 检查项标题的 i18n key
export function doctorCheckTitleKey<Id extends DoctorCheckId>(id: Id) {
  return `doctor.checks.${id}.title` as const;
}

// info 检查项详情变体的 i18n key
export function doctorCheckDetailKey<Id extends DoctorCheckId>(id: Id, variant: DoctorDetailVariant<Id>) {
  return `doctor.checks.${id}.detail.${variant}` as const;
}

// info 修复动作文案的 i18n key
export function doctorFixActionKey(checkId: DoctorCheckId, fixId: string) {
  return `doctor.checks.${checkId}.fix.${fixId}` as const;
}
