/**
 * perf-calibration 入口：按档位执行分维压测并输出 P50/P95/P99 与阈值建议。
 *
 * 用法：
 *   tsx scripts/perf-calibration/run.ts [--profile small|full] [--json <path>] [--evidence]
 *
 * 约束：
 *   - 默认 small 档，迭代与夹具规模有界，执行完自然退出；
 *   - 不修改线上阈值，仅输出建议；
 *   - 临时数据在运行结束前整体清理。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { runPerfCalibration } from '../../src/main/utils/aiRuntime/perf/calibration/perfCalibrationRunner';
import type {
  CalibrationOptions,
  CalibrationProfile,
} from '../../src/main/utils/aiRuntime/perf/calibration/perfCalibrationTypes';

/** 读取命令行选项值 */
function readOption(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

/** 解析非负整数 */
function parseCount(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

/** 解析区间比例 */
function parseRatio(raw: string | undefined, fallback: number, max: number): number {
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : fallback;
}

/** 解析档位 */
function parseProfile(raw: string | undefined): CalibrationProfile {
  return raw === 'full' ? 'full' : 'small';
}

/** 打印帮助 */
function printHelp(): void {
  console.log(
    [
      '用法: tsx scripts/perf-calibration/run.ts [选项]',
      '',
      '  --profile <small|full>   负载档位，默认 small',
      '  --warmup <n>             额外丢弃的前置样本数，默认 0',
      '  --trim-top <ratio>       尾部极端噪声裁剪比例，默认 0',
      '  --noise-band <ratio>     噪声带宽比例，默认 0.2',
      '  --raise-safety <factor>  上调推荐安全系数，默认 1.1',
      '  --json <path>            额外写出 JSON 报告',
      '  --evidence               写入 docs/omp1期/evidence',
      '  --help                   显示帮助',
    ].join('\n'),
  );
}

/** 解析运行参数 */
function parseArgs(argv: string[]): CalibrationOptions | null {
  if (argv.includes('--help')) {
    printHelp();
    return null;
  }
  return {
    profile: parseProfile(readOption(argv, '--profile')),
    warmup: parseCount(readOption(argv, '--warmup'), 0),
    trimTopRatio: parseRatio(readOption(argv, '--trim-top'), 0, 0.5),
    noiseBandRatio: parseRatio(readOption(argv, '--noise-band'), 0.2, 1),
    raiseSafetyFactor: Math.max(1, parseRatio(readOption(argv, '--raise-safety'), 1.1, 100)),
  };
}

/** 写入证据目录 */
function writeEvidence(reportJson: string, reportText: string, profile: string): string {
  const dir = path.resolve(process.cwd(), 'docs', 'omp1期', 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = path.join(dir, `perf-calibration-${profile}-${stamp}`);
  fs.writeFileSync(`${base}.json`, reportJson, 'utf-8');
  fs.writeFileSync(`${base}.md`, `${reportText}\n`, 'utf-8');
  return base;
}

/** 主流程 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const options = parseArgs(argv);
  if (!options) {
    return;
  }
  const result = await runPerfCalibration(options);
  console.log(result.text);
  const jsonPath = readOption(argv, '--json');
  if (jsonPath) {
    const target = path.resolve(process.cwd(), jsonPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, result.json, 'utf-8');
    console.log(`[perf-calibration] JSON 已写入 ${target}`);
  }
  if (argv.includes('--evidence')) {
    const base = writeEvidence(result.json, result.text, options.profile);
    console.log(`[perf-calibration] 证据已写入 ${base}.json/.md`);
  }
}

main().catch((error: unknown) => {
  console.error('[perf-calibration] 运行失败:', error);
  process.exitCode = 1;
});
