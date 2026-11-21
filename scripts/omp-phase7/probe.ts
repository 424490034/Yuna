import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  PHASE7_DOMAINS,
  PHASE7_RESIDUALS,
  PHASE7_UNITS,
  validateManifest,
} from './manifest';
import { buildReport, renderJson, renderMarkdown, renderResidualMarkdown } from './report';
import { scanUnits } from './scan';
import { scoreReport } from './score';
import type { PerformanceStatus, ProbeReport } from './types';

/** CLI 参数。 */
export interface ProbeArgs {
  /** 本仓根目录。 */
  root: string;
  /** 外部源码根目录。 */
  referenceRoot?: string;
  /** JSON 输出路径。 */
  outFile: string;
  /** Markdown 输出路径。 */
  reportFile: string;
  /** 残余登记输出路径。 */
  residualReportFile: string;
  /** 严格模式。 */
  strict: boolean;
  /** 帮助标记。 */
  help: boolean;
}

/** 探针执行结果。 */
export interface ProbeRunResult {
  /** 退出码。 */
  exitCode: number;
  /** 生成的报告。 */
  report: ProbeReport;
  /** JSON 路径。 */
  outFile: string;
  /** Markdown 路径。 */
  reportFile: string;
  /** 残余登记路径。 */
  residualReportFile: string;
}

/** 读取参数值。 */
function readValue(argv: string[], index: number, name: string): string {
  /** 参数值。 */
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`参数 ${name} 缺少值`);
  }
  return value;
}

/** 解析 CLI 参数。 */
export function parseArgs(argv: string[], cwd = process.cwd()): ProbeArgs {
  /** 当前参数。 */
  const args: ProbeArgs = {
    root: cwd,
    outFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-wave0-baseline.json'),
    reportFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-wave0-baseline.md'),
    residualReportFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-residuals.md'),
    strict: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    /** 当前参数名。 */
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
      continue;
    }
    if (arg === '--strict') {
      args.strict = true;
      continue;
    }
    if (arg === '--root') {
      args.root = readValue(argv, index, arg);
      index += 1;
      continue;
    }
    if (arg === '--reference') {
      args.referenceRoot = readValue(argv, index, arg);
      index += 1;
      continue;
    }
    if (arg === '--out') {
      args.outFile = path.resolve(cwd, readValue(argv, index, arg));
      index += 1;
      continue;
    }
    if (arg === '--report') {
      args.reportFile = path.resolve(cwd, readValue(argv, index, arg));
      index += 1;
      continue;
    }
    if (arg === '--residual-report') {
      args.residualReportFile = path.resolve(cwd, readValue(argv, index, arg));
      index += 1;
      continue;
    }
    throw new Error(`未知参数: ${arg}`);
  }
  return args;
}

/** 读取 git 信息。 */
function readGitInfo(root: string): { commit: string; branch: string } {
  try {
    /** 提交。 */
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    /** 分支。 */
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return { commit, branch };
  } catch {
    return { commit: '', branch: '' };
  }
}

/** 写文件并创建父目录。 */
function writeOutput(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

/** 执行探针。 */
export function runProbe(args: ProbeArgs): ProbeRunResult {
  /** manifest 校验错误。 */
  const manifestErrors = validateManifest();
  if (manifestErrors.length > 0) {
    throw new Error(`manifest 校验失败: ${manifestErrors.join('; ')}`);
  }
  /** 单元扫描。 */
  const scans = scanUnits({
    root: args.root,
    units: PHASE7_UNITS,
    ...(args.referenceRoot ? { referenceRoot: args.referenceRoot } : {}),
  });
  /** 计分结果。 */
  const score = scoreReport({ units: PHASE7_UNITS, scans, domains: PHASE7_DOMAINS });
  /** 性能状态。 */
  const performance: PerformanceStatus = {
    status: 'referenced-archive',
    rerunRequired: true,
    scenarios: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'],
    note: 'S7~S14 尚未定义；仅引用六期归档，未在本批次复跑',
  };
  /** 外部源码是否已验证。 */
  const referenceVerified = scans.some((scan) => scan.upstreamVerified);
  /** 外部源码提交。 */
  const referenceCommit = args.referenceRoot ? readGitInfo(args.referenceRoot).commit : '';
  /** 报告。 */
  const report = buildReport({
    generatedAt: new Date().toISOString(),
    git: readGitInfo(args.root),
    reference: {
      verified: referenceVerified,
      commit: referenceCommit,
      rootName: args.referenceRoot ? path.basename(args.referenceRoot) : '',
    },
    units: PHASE7_UNITS,
    scans,
    score,
    residuals: PHASE7_RESIDUALS,
    performance,
  });
  writeOutput(args.outFile, renderJson(report));
  writeOutput(args.reportFile, renderMarkdown(report));
  writeOutput(args.residualReportFile, renderResidualMarkdown(PHASE7_RESIDUALS));
  /** 严格模式是否通过。 */
  const strictPass =
    report.units.every((unit) => unit.delivered) &&
    report.units.filter((unit) => unit.upstreamPath).every((unit) => unit.upstreamVerified);
  return {
    exitCode: args.strict && !strictPass ? 1 : 0,
    report,
    outFile: args.outFile,
    reportFile: args.reportFile,
    residualReportFile: args.residualReportFile,
  };
}

/** 打印帮助。 */
export function printHelp(): void {
  console.log(
    '用法: pnpm run omp:phase7:probe -- [--root <dir>] [--reference <dir>] [--out <json>] [--report <md>] [--residual-report <md>] [--strict]',
  );
  console.log('说明: 静态扫描 61 项基线清单；不启动 IDE、不调用模型、不访问网络。');
}

/** CLI 主入口。 */
export async function main(argv: string[]): Promise<number> {
  try {
    /** 解析后的参数。 */
    const args = parseArgs(argv);
    if (args.help) {
      printHelp();
      return 0;
    }
    /** 探针结果。 */
    const result = runProbe(args);
    console.log(`baseline=${result.outFile}`);
    console.log(`report=${result.reportFile}`);
    console.log(`residuals=${result.residualReportFile}`);
    console.log(`weighted=${result.report.summary.weightedScore.toFixed(2)}`);
    return result.exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}
