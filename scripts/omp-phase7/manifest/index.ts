import type { Phase7Domain, Phase7Residual, Phase7Unit } from '../types';
import { DOMAINS } from './domains';
import { PHASE6_UNITS } from './phase6';
import { PHASE7_WORKFLOW_UNITS } from './phase7';
import { REMAINING_UNITS } from './remaining';
import { RESIDUALS } from './residuals';

/** 去掉单元 ID 的阶段前缀。 */
function stripPrefix(id: string): string {
  const index = id.indexOf(':');
  return index >= 0 ? id.slice(index + 1) : id;
}

/** 查找重复 ID。 */
function findDuplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates];
}

/** 七期基线域定义。 */
export const PHASE7_DOMAINS: Phase7Domain[] = DOMAINS;

/** 七期基线单元清单。 */
export const PHASE7_UNITS: Phase7Unit[] = [
  ...REMAINING_UNITS,
  ...PHASE6_UNITS,
  ...PHASE7_WORKFLOW_UNITS,
];

/** 七期残余登记。 */
export const PHASE7_RESIDUALS: Phase7Residual[] = RESIDUALS;

/** 六期剩余单元 ID。 */
export const REMAINING_UNIT_IDS: string[] = REMAINING_UNITS.map((unit) => stripPrefix(unit.id));

/** 六期工作流 ID。 */
export const PHASE6_WORKFLOW_IDS: string[] = PHASE6_UNITS.map((unit) => stripPrefix(unit.id));

/** 七期工作流 ID。 */
export const PHASE7_WORKFLOW_IDS: string[] = PHASE7_WORKFLOW_UNITS.map((unit) => stripPrefix(unit.id));

/** 校验任意 manifest 数据的一致性。 */
export function validateManifestData(args: {
  units: Phase7Unit[];
  domains: Phase7Domain[];
  residuals: Phase7Residual[];
}): string[] {
  /** 校验错误列表。 */
  const errors: string[] = [];
  /** 剩余单元。 */
  const remainingUnits = args.units.filter((unit) => unit.kind === 'remaining');
  /** 六期工作流。 */
  const phase6Units = args.units.filter((unit) => unit.kind === 'phase6-workflow');
  /** 七期工作流。 */
  const phase7Units = args.units.filter((unit) => unit.kind === 'phase7-workflow');
  if (args.units.length !== 61) {
    errors.push(`单元总数应为 61，实际 ${args.units.length}`);
  }
  if (remainingUnits.length !== 25) {
    errors.push(`剩余单元应为 25，实际 ${remainingUnits.length}`);
  }
  if (phase6Units.length !== 27) {
    errors.push(`六期工作流应为 27，实际 ${phase6Units.length}`);
  }
  if (phase7Units.length !== 9) {
    errors.push(`七期工作流应为 9，实际 ${phase7Units.length}`);
  }
  /** 域权重合计。 */
  const totalWeight = args.domains.reduce((sum, domain) => sum + domain.weight, 0);
  if (totalWeight !== 100) {
    errors.push(`域权重合计应为 100，实际 ${totalWeight}`);
  }
  /** 域 ID 集合。 */
  const domainIds = new Set(args.domains.map((domain) => domain.id));
  /** 单元 ID 重复项。 */
  const duplicateUnits = findDuplicates(args.units.map((unit) => unit.id));
  if (duplicateUnits.length > 0) {
    errors.push(`单元 ID 重复: ${duplicateUnits.join(', ')}`);
  }
  /** 残余 ID 重复项。 */
  const duplicateResiduals = findDuplicates(args.residuals.map((item) => item.id));
  if (duplicateResiduals.length > 0) {
    errors.push(`残余 ID 重复: ${duplicateResiduals.join(', ')}`);
  }
  /** 残余 ID 集合。 */
  const residualIds = new Set(args.residuals.map((item) => item.id));
  for (const unit of args.units) {
    if (!domainIds.has(unit.domain)) {
      errors.push(`单元 ${unit.id} 的域 ${unit.domain} 不存在`);
    }
    if (unit.residualId && !residualIds.has(unit.residualId)) {
      errors.push(`单元 ${unit.id} 引用未知残余 ${unit.residualId}`);
    }
    if ((unit.status === 'adapted' || unit.status === 'excluded') && !unit.residualId) {
      errors.push(`单元 ${unit.id} 状态 ${unit.status} 缺少残余 ID`);
    }
  }
  for (const residual of args.residuals) {
    if (!residual.owner) {
      errors.push(`残余 ${residual.id} 缺少负责工作流`);
    }
    if (!residual.closeCondition) {
      errors.push(`残余 ${residual.id} 缺少关闭条件`);
    }
  }
  return errors;
}

/** 校验当前 manifest 内部一致性。 */
export function validateManifest(): string[] {
  return validateManifestData({
    units: PHASE7_UNITS,
    domains: PHASE7_DOMAINS,
    residuals: PHASE7_RESIDUALS,
  });
}
