import type {
  PerformanceStatus,
  Phase7Residual,
  Phase7Unit,
  ProbeReport,
  ReportUnit,
  ScoreSummary,
  UnitScanResult,
} from './types';

/** 构建报告所需输入。 */
export interface BuildReportInput {
  /** 生成时间。 */
  generatedAt: string;
  /** git 信息。 */
  git: { commit: string; branch: string };
  /** 外部源码信息。 */
  reference: { verified: boolean; commit: string; rootName: string };
  /** 单元清单。 */
  units: Phase7Unit[];
  /** 扫描结果。 */
  scans: UnitScanResult[];
  /** 计分摘要。 */
  score: ScoreSummary;
  /** 残余登记。 */
  residuals: Phase7Residual[];
  /** 性能状态。 */
  performance: PerformanceStatus;
}

/** 转义 Markdown 表格单元格。 */
function escapeCell(value: string): string {
  return value.split('|').join('\\|').split('\n').join(' ');
}

/** 构建单元明细。 */
function buildReportUnit(
  unit: Phase7Unit,
  scan: UnitScanResult,
  score: ScoreSummary,
): ReportUnit {
  /** 当前单元评估。 */
  const assessment = score.assessments.find((item) => item.unitId === unit.id);
  if (!assessment) {
    throw new Error(`缺少单元评估: ${unit.id}`);
  }
  return {
    id: unit.id,
    kind: unit.kind,
    title: unit.title,
    domain: unit.domain,
    status: assessment.status,
    delivered: assessment.delivered,
    ...(unit.upstreamPath ? { upstreamPath: unit.upstreamPath } : {}),
    localFound: scan.localFound,
    localMissing: scan.localMissing,
    evidenceOk: scan.evidenceOk,
    evidenceMissing: scan.evidenceMissing,
    evidenceEmpty: scan.evidenceEmpty,
    upstreamVerified: scan.upstreamVerified,
    reasons: assessment.reasons,
  };
}

/** 构建完整报告。 */
export function buildReport(input: BuildReportInput): ProbeReport {
  /** 扫描结果索引。 */
  const scanMap = new Map(input.scans.map((scan) => [scan.unitId, scan]));
  /** 单元明细。 */
  const units = input.units.map((unit) => {
    /** 当前单元扫描。 */
    const scan = scanMap.get(unit.id);
    if (!scan) {
      throw new Error(`缺少单元扫描结果: ${unit.id}`);
    }
    return buildReportUnit(unit, scan, input.score);
  });
  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    git: input.git,
    reference: input.reference,
    summary: input.score,
    units,
    residuals: input.residuals,
    performance: input.performance,
  };
}

/** 输出 JSON 报告。 */
export function renderJson(report: ProbeReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** 输出残余登记 Markdown。 */
export function renderResidualMarkdown(residuals: Phase7Residual[]): string {
  /** 残余登记行。 */
  const lines: string[] = [
    '# 七期残余校验报告',
    '',
    '> 由 `scripts/omp-phase7/manifest.ts` 生成；人工登记见 `docs/omp1期/42-七期残余登记.md`。',
    '',
    '| ID | 类型 | 负责 | 关闭条件 | 状态 |',
    '|---|---|---|---|---|',
  ];
  for (const residual of residuals) {
    lines.push(
      `| ${escapeCell(residual.id)} | ${escapeCell(residual.type)} | ${escapeCell(residual.owner)} | ${escapeCell(residual.closeCondition)} | open |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** 输出 Markdown 报告。 */
export function renderMarkdown(report: ProbeReport): string {
  /** 报告行。 */
  const lines: string[] = [
    '# 七期 Wave 0 基线报告',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 分支：${report.git.branch}`,
    `- 提交：${report.git.commit}`,
    `- 外部源码：${report.reference.verified ? '已验证' : '未验证'} (${report.reference.commit || 'n/a'})`,
    '',
    '## 1. 结论',
    '',
    `- 基线清单：${report.summary.counts.total}/61 有状态`,
    `- 剩余单元：${report.summary.counts.remaining}/25 有去向`,
    `- 已交付：${report.summary.counts.delivered} 项`,
    `- 处置率：${(report.summary.dispositionRate * 100).toFixed(1)}%`,
    `- 交付率：${(report.summary.deliveryRate * 100).toFixed(1)}%`,
    `- 加权分：${report.summary.weightedScore.toFixed(2)}（${report.summary.scoreBasis}）`,
    `- 目标分：${report.summary.targetScore.toFixed(2)}；目标差：${report.summary.targetGap.toFixed(2)}`,
    '',
    '## 2. 域计分',
    '',
    '| 域 | 权重 | 当前 | 目标 | 当前加权 |',
    '|---|---|---|---|---|',
  ];
  for (const domain of report.summary.domains) {
    lines.push(
      `| ${domain.id} | ${domain.weight}% | ${domain.currentPercent}% | ${domain.targetPercent}% | ${domain.currentScore.toFixed(2)} |`,
    );
  }
  lines.push('', '## 3. 61 项明细', '', '| ID | 类型 | 标题 | 域 | 状态 | 交付 | 缺口 |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const unit of report.units) {
    /** 缺口文本。 */
    const gaps = [...unit.localMissing, ...unit.evidenceMissing, ...unit.evidenceEmpty];
    lines.push(
      `| ${escapeCell(unit.id)} | ${unit.kind} | ${escapeCell(unit.title)} | ${unit.domain} | ${unit.status} | ${unit.delivered ? '是' : '否'} | ${escapeCell(gaps.join(', ') || '无')} |`,
    );
  }
  lines.push('', '## 4. 残余登记', '', '| ID | 类型 | 负责 | 关闭条件 |');
  lines.push('|---|---|---|---|');
  for (const residual of report.residuals) {
    lines.push(
      `| ${escapeCell(residual.id)} | ${escapeCell(residual.type)} | ${escapeCell(residual.owner)} | ${escapeCell(residual.closeCondition)} |`,
    );
  }
  lines.push('', '## 5. 性能状态', '');
  lines.push(`- 状态：${report.performance.status}`);
  lines.push(`- 需要复跑：${report.performance.rerunRequired ? '是' : '否'}`);
  lines.push(`- 覆盖场景：${report.performance.scenarios.join(', ') || '无'}`);
  lines.push(`- 说明：${report.performance.note}`);
  lines.push('', '## 6. 未交付缺口', '');
  /** 未交付单元。 */
  const pending = report.units.filter((unit) => !unit.delivered);
  if (pending.length === 0) {
    lines.push('无');
  } else {
    for (const unit of pending) {
      lines.push(`- ${unit.id} (${unit.status})${unit.reasons.length > 0 ? `：${unit.reasons.join('；')}` : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
