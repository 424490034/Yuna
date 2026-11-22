import path from 'node:path';

/** 验收运行参数。 */
export interface AcceptanceArgs {
  /** 本仓根目录。 */
  root: string;
  /** 外部源码根目录。 */
  referenceRoot?: string;
  /** JSON 输出路径。 */
  outFile: string;
  /** Markdown 输出路径。 */
  reportFile: string;
  /** 严格模式。 */
  strict: boolean;
  /** 是否要求域测试文件。 */
  requireTests: boolean;
  /** 帮助标记。 */
  help: boolean;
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
export function parseArgs(argv: string[], cwd = process.cwd()): AcceptanceArgs {
  /** 当前参数。 */
  const args: AcceptanceArgs = {
    root: cwd,
    outFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-acceptance.json'),
    reportFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-acceptance.md'),
    strict: false,
    requireTests: false,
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
    if (arg === '--require-tests') {
      args.requireTests = true;
      continue;
    }
    if (arg === '--root') {
      args.root = path.resolve(cwd, readValue(argv, index, arg));
      index += 1;
      continue;
    }
    if (arg === '--reference') {
      args.referenceRoot = path.resolve(cwd, readValue(argv, index, arg));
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
    throw new Error(`未知参数: ${arg}`);
  }
  return args;
}

/** 打印帮助。 */
export function printHelp(): void {
  console.log(
    '用法: pnpm run omp:phase7:acceptance -- [--root <dir>] [--reference <dir>] [--out <json>] [--report <md>] [--require-tests] [--strict]',
  );
  console.log('说明: 离线校验七期验收门禁；--strict 将警告视为失败。');
}
