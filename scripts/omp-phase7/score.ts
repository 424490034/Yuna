import type {
  Phase7Domain,
  Phase7Unit,
  ScoreCounts,
  ScoreSummary,
  UnitAssessment,
  UnitScanResult,
} from './types';

/** 评估单个单元。 */
export function assessUnit(unit: Phase7Unit, scan: UnitScanResult): UnitAssessment {
  /** 判定原因。 */
  const reasons: string[] = [];
  if (unit.status === 'excluded') {
    if (!unit.residualId) {
      reasons.push('excluded 缺少残余 ID');
      return { unitId: unit.id, status: 'partial', delivered: false, reasons };
    }
    return { unitId: unit.id, status: 'excluded', delivered: false, reasons };
  }
  if (unit.status === 'partial') {
    reasons.push('manifest 标记为 partial');
    return { unitId: unit.id, status: 'partial', delivered: false, reasons };
  }
  if (unit.status === 'planned') {
    reasons.push('manifest 标记为 planned');
    return { unitId: unit.id, status: 'planned', delivered: false, reasons };
  }
  if (unit.localCandidates.length === 0) {
    reasons.push('尚无本仓候选落点');
    return { unitId: unit.id, status: 'planned', delivered: false, reasons };
  }
  if (scan.localMissing.length > 0 || scan.localFound.length === 0) {
    reasons.push('本仓候选不完整');
    return { unitId: unit.id, status: 'partial', delivered: false, reasons };
  }
  if (scan.evidenceOk.length === 0) {
    reasons.push('缺少非空证据');
    return { unitId: unit.id, status: 'partial', delivered: false, reasons };
  }
  if (unit.status === 'adapted') {
    if (!unit.residualId) {
      reasons.push('adapted 缺少残余 ID');
      return { unitId: unit.id, status: 'partial', delivered: false, reasons };
    }
    return { unitId: unit.id, status: 'adapted', delivered: true, reasons };
  }
  return { unitId: unit.id, status: 'implemented', delivered: true, reasons };
}

/** 汇总状态计数。 */
function countStatuses(assessments: UnitAssessment[], units: Phase7Unit[]): ScoreCounts {
  /** 计数结果。 */
  const counts: ScoreCounts = {
    total: units.length,
    remaining: units.filter((unit) => unit.kind === 'remaining').length,
    delivered: 0,
    implemented: 0,
    adapted: 0,
    partial: 0,
    planned: 0,
    excluded: 0,
  };
  for (const assessment of assessments) {
    if (assessment.delivered) {
      counts.delivered += 1;
    }
    counts[assessment.status] += 1;
  }
  return counts;
}

/** 计算总分。 */
export function scoreReport(args: {
  units: Phase7Unit[];
  scans: UnitScanResult[];
  domains: Phase7Domain[];
}): ScoreSummary {
  /** 域权重合计。 */
  const totalWeight = args.domains.reduce((sum, domain) => sum + domain.weight, 0);
  if (totalWeight !== 100) {
    throw new Error(`域权重合计应为 100，实际 ${totalWeight}`);
  }
  /** 扫描结果索引。 */
  const scanMap = new Map(args.scans.map((scan) => [scan.unitId, scan]));
  /** 单元评估。 */
  const assessments = args.units.map((unit) => {
    /** 当前单元的扫描结果。 */
    const scan = scanMap.get(unit.id);
    if (!scan) {
      throw new Error(`缺少单元扫描结果: ${unit.id}`);
    }
    return assessUnit(unit, scan);
  });
  /** 状态计数。 */
  const counts = countStatuses(assessments, args.units);
  /** 剩余单元评估。 */
  const remainingUnits = args.units.filter((unit) => unit.kind === 'remaining');
  /** 剩余单元已处置数。 */
  const remainingDisposed = assessments.filter(
    (assessment) =>
      remainingUnits.some((unit) => unit.id === assessment.unitId) &&
      assessment.status !== undefined,
  ).length;
  /** 域计分。 */
  const domains = args.domains.map((domain) => ({
    id: domain.id,
    weight: domain.weight,
    currentPercent: domain.baselinePercent,
    targetPercent: domain.targetPercent,
    currentScore: (domain.weight * domain.baselinePercent) / 100,
    targetScore: (domain.weight * domain.targetPercent) / 100,
  }));
  /** 当前加权分。 */
  const weightedScore = domains.reduce((sum, domain) => sum + domain.currentScore, 0);
  /** 目标加权分。 */
  const targetScore = domains.reduce((sum, domain) => sum + domain.targetScore, 0);
  return {
    counts,
    dispositionRate: counts.total === 0 ? 1 : assessments.length / counts.total,
    remainingDispositionRate:
      remainingUnits.length === 0 ? 1 : remainingDisposed / remainingUnits.length,
    deliveryRate: counts.total === 0 ? 0 : counts.delivered / counts.total,
    weightedScore,
    targetScore,
    targetGap: targetScore - weightedScore,
    scoreBasis: 'estimated-baseline',
    domains,
    assessments,
  };
}
