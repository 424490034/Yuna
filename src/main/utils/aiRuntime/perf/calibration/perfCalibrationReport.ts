/**
 * perfCalibrationReport — 分维压测报告结构与文本输出。
 *
 * 口径：
 * - 报告只承载已计算好的统计与决策，不参与采样；
 * - 排除维度在此集中声明，默认不进入校准；
 * - 文本按总览、分维、排除维度分段，便于直接粘贴到证据文档。
 */

import {
  DEFAULT_DOWNLOAD_DIMENSION_LIMIT_MS,
  DEFAULT_GIT_DIMENSION_LIMIT_MS,
  type PerfMetricName,
} from '../perfWatchdogCore';
import type { CalibrationDecision, CalibrationStats } from './perfCalibrationCore';

/** 默认排除规则 */
export interface ExcludedCalibrationRule {
  /** 规则标识 */
  id: string;
  /** 指标名 */
  metric: PerfMetricName;
  /** IO 类别标签 */
  ioClass: 'download' | 'git';
  /** 线上放大后的阈值 */
  limit: number;
  /** 排除原因 */
  reason: string;
}

/** 默认排除的外部 IO 维度 */
export const EXCLUDED_CALIBRATION_RULES: readonly ExcludedCalibrationRule[] = [
  {
    id: 'rpc.download',
    metric: 'rpc',
    ioClass: 'download',
    limit: DEFAULT_DOWNLOAD_DIMENSION_LIMIT_MS,
    reason: '下载耗时受网络与远端磁盘影响，默认不纳入 P95 校准',
  },
  {
    id: 'rpc.git',
    metric: 'rpc',
    ioClass: 'git',
    limit: DEFAULT_GIT_DIMENSION_LIMIT_MS,
    reason: '批量 Git 耗时受仓库规模影响，默认不纳入 P95 校准',
  },
];

/** 报告中的总览行 */
export interface CalibrationOverallRow {
  /** 指标名 */
  metric: PerfMetricName;
  /** 聚合统计 */
  stats: CalibrationStats;
  /** 总览决策 */
  decision: CalibrationDecision;
}

/** 校准报告 */
export interface CalibrationReport {
  /** 生成时间戳 */
  generatedAt: number;
  /** 负载档位 */
  profile: string;
  /** Node 版本 */
  nodeVersion: string;
  /** 运行平台 */
  platform: string;
  /** 预热样本数 */
  warmup: number;
  /** 尾部裁剪比例 */
  trimTopRatio: number;
  /** 总览指标行 */
  overall: CalibrationOverallRow[];
  /** 分维探针决策 */
  dimensions: CalibrationDecision[];
  /** 默认排除的外部 IO 规则 */
  excluded: readonly ExcludedCalibrationRule[];
  /** 运行说明 */
  notes: string[];
}

/** 格式化毫秒数值，小值保留三位小数 */
function formatMs(value: number): string {
  const digits = Math.abs(value) < 10 ? 3 : 2;
  return `${value.toFixed(digits)}ms`;
}

/**
 * 生成简洁的文本报告，按总览、分维、排除维度分段。
 * @param report 校准报告
 * @returns 多行文本
 */
export function formatCalibrationReport(report: CalibrationReport): string {
  const lines: string[] = [];
  lines.push(
    `[perf-calibration] profile=${report.profile} node=${report.nodeVersion} platform=${report.platform} warmup=${report.warmup} trimTop=${report.trimTopRatio}`,
  );
  lines.push('[总览] metric | count | p50 | p95 | p99 | limit | status | recommended');
  for (const row of report.overall) {
    const { stats, decision } = row;
    lines.push(
      `${row.metric} | ${stats.count} | ${formatMs(stats.p50)} | ${formatMs(stats.p95)} | ${formatMs(stats.p99)} | ${formatMs(decision.limit)} | ${decision.status} | ${formatMs(decision.recommendedLimit)}`,
    );
  }
  lines.push('[分维] probe | dimension | count | p50 | p95 | p99 | limit | status | recommended');
  for (const decision of report.dimensions) {
    const { stats } = decision;
    lines.push(
      `${decision.probe} | ${decision.dimensionKey} | ${stats.count} | ${formatMs(stats.p50)} | ${formatMs(stats.p95)} | ${formatMs(stats.p99)} | ${formatMs(decision.limit)} | ${decision.status} | ${formatMs(decision.recommendedLimit)}`,
    );
  }
  lines.push('[排除维度] 默认不参与校准');
  for (const rule of report.excluded) {
    lines.push(`${rule.id} | limit=${formatMs(rule.limit)} | ${rule.reason}`);
  }
  if (report.notes.length > 0) {
    lines.push('[说明]');
    for (const note of report.notes) {
      lines.push(`- ${note}`);
    }
  }
  return lines.join('\n');
}
