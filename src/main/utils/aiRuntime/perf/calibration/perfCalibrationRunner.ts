/**
 * perfCalibrationRunner — 分维压测编排与报告生成。
 *
 * 口径：
 * - 按负载档位生成有界夹具，依次执行 RPC、索引/检索、LSP 探针；
 * - 全部临时数据在 finally 中整体清理，正常与异常退出都不残留；
 * - 维度阈值复用真实看门狗解析，决策只输出建议，不回写线上阈值；
 * - 预热由各探针自行完成，这里只负责可选的样本前置裁剪。
 */

import * as path from 'node:path';

import {
  DEFAULT_PERF_THRESHOLDS,
  PERF_METRIC_NAMES,
  PerfWatchdog,
  type PerfMetricName,
} from '../perfWatchdogCore';
import {
  computeCalibrationStats,
  evaluateCalibration,
  prepareCalibrationSamples,
  type CalibrationDecision,
} from './perfCalibrationCore';
import {
  createCalibrationTempRoot,
  createSessionFixture,
  createWorkspaceFixture,
  disposeCalibrationTempRoot,
} from './perfCalibrationFixture';
import { runIndexProbes } from './perfCalibrationIndexProbe';
import { runLspProbes } from './perfCalibrationLspProbe';
import { PROFILE_SPECS } from './perfCalibrationProfiles';
import {
  EXCLUDED_CALIBRATION_RULES,
  formatCalibrationReport,
  type CalibrationOverallRow,
  type CalibrationReport,
} from './perfCalibrationReport';
import { runRpcProbes } from './perfCalibrationRpcProbe';
import type { CalibrationOptions, CalibrationProbeResult } from './perfCalibrationTypes';

/** 决策所需最小样本数（低于该值只标记样本不足） */
const CALIBRATION_MIN_SAMPLES = 10;

/** 运行输出 */
export interface CalibrationRunResult {
  /** 结构化报告 */
  report: CalibrationReport;
  /** 文本报告 */
  text: string;
  /** JSON 字符串 */
  json: string;
}

/** 采集全部探针结果 */
async function collectProbes(
  tempRoot: string,
  options: CalibrationOptions,
): Promise<CalibrationProbeResult[]> {
  const spec = PROFILE_SPECS[options.profile];
  const probes: CalibrationProbeResult[] = [];
  probes.push(...(await runRpcProbes(spec.rpcIterations)));
  for (const fixtureSpec of spec.indexFixtures) {
    const fixture = await createSessionFixture({
      baseDir: tempRoot,
      name: fixtureSpec.name,
      fileCount: fixtureSpec.files,
      messagesPerSession: fixtureSpec.messages,
    });
    probes.push(
      ...(await runIndexProbes({
        fixture,
        workDir: path.join(tempRoot, `${fixtureSpec.name}-db`),
        syncIterations: fixtureSpec.syncIterations,
        searchIterations: spec.searchIterations,
      })),
    );
  }
  const workspace = createWorkspaceFixture(
    path.join(tempRoot, 'workspace'),
    spec.workspaceRoots,
    spec.filesPerRoot,
  );
  probes.push(...runLspProbes({ fixture: workspace, iterations: spec.lspIterations }));
  return probes;
}

/** 汇总各指标总览统计 */
function buildOverall(
  probes: readonly CalibrationProbeResult[],
  options: CalibrationOptions,
): CalibrationOverallRow[] {
  const grouped = new Map<PerfMetricName, number[]>();
  for (const metric of PERF_METRIC_NAMES) {
    grouped.set(metric, []);
  }
  for (const probe of probes) {
    grouped.get(probe.metric)?.push(...probe.samples);
  }
  const rows: CalibrationOverallRow[] = [];
  for (const metric of PERF_METRIC_NAMES) {
    const samples = grouped.get(metric) ?? [];
    if (samples.length === 0) {
      continue;
    }
    const prepared = prepareCalibrationSamples(samples, {
      warmup: options.warmup,
      trimTopRatio: options.trimTopRatio,
    });
    const stats = computeCalibrationStats(prepared);
    const production = DEFAULT_PERF_THRESHOLDS[metric];
    const decision = evaluateCalibration({
      probe: `overall.${metric}`,
      metric,
      dimensionKey: '',
      stats,
      threshold: {
        limit: production.limit,
        mode: production.mode,
        minSamples: Math.max(production.minSamples ?? 1, CALIBRATION_MIN_SAMPLES),
        noiseBandRatio: options.noiseBandRatio,
        raiseSafetyFactor: options.raiseSafetyFactor,
      },
    });
    rows.push({ metric, stats, decision });
  }
  return rows;
}

/** 逐探针生成维度决策 */
function buildDimensionDecisions(
  probes: readonly CalibrationProbeResult[],
  options: CalibrationOptions,
): CalibrationDecision[] {
  const watchdog = new PerfWatchdog();
  for (const probe of probes) {
    for (const sample of probe.samples) {
      watchdog.record(probe.metric, sample, probe.labels);
    }
  }
  const decisions: CalibrationDecision[] = [];
  for (const probe of probes) {
    const prepared = prepareCalibrationSamples(probe.samples, {
      warmup: options.warmup,
      trimTopRatio: options.trimTopRatio,
    });
    const stats = computeCalibrationStats(prepared);
    const dimension = watchdog.evaluateDimension(probe.dimensionKey);
    const production = DEFAULT_PERF_THRESHOLDS[probe.metric];
    decisions.push(
      evaluateCalibration({
        probe: probe.probe,
        metric: probe.metric,
        dimensionKey: probe.dimensionKey,
        stats,
        threshold: {
          limit: dimension?.limit ?? production.limit,
          mode: dimension?.mode ?? production.mode,
          minSamples: Math.max(production.minSamples ?? 1, CALIBRATION_MIN_SAMPLES),
          noiseBandRatio: options.noiseBandRatio,
          raiseSafetyFactor: options.raiseSafetyFactor,
        },
      }),
    );
  }
  return decisions;
}

/**
 * 执行一次分维压测并生成报告。
 * @param options 运行参数
 * @returns 结构化与文本报告
 */
export async function runPerfCalibration(
  options: CalibrationOptions,
): Promise<CalibrationRunResult> {
  const tempRoot = createCalibrationTempRoot();
  let probes: CalibrationProbeResult[] = [];
  try {
    probes = await collectProbes(tempRoot, options);
  } finally {
    disposeCalibrationTempRoot(tempRoot);
  }
  const notes = [
    'RPC 探针为进程内懒加载分发，不含网络与监听端口',
    'LSP 探针为进程内路由与协议换算，不含语言服务器往返',
    '下载与批量 Git 维度默认排除，不参与默认校准',
  ];
  if (options.profile === 'small') {
    notes.push('small 档仅覆盖 small 索引与单根工作区，medium/large 需使用 full 档');
  }
  const report: CalibrationReport = {
    generatedAt: Date.now(),
    profile: options.profile,
    nodeVersion: process.version,
    platform: process.platform,
    warmup: options.warmup,
    trimTopRatio: options.trimTopRatio,
    overall: buildOverall(probes, options),
    dimensions: buildDimensionDecisions(probes, options),
    excluded: EXCLUDED_CALIBRATION_RULES,
    notes,
  };
  return {
    report,
    text: formatCalibrationReport(report),
    json: JSON.stringify(report, null, 2),
  };
}
