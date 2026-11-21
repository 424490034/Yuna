import path from 'node:path';

/** 残余收口运行参数。 */
export interface ResidualClosureArgs {
  /** 本仓根目录。 */
  root: string;
  /** JSON 输出路径。 */
  outFile: string;
  /** Markdown 输出路径。 */
  reportFile: string;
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
export function parseArgs(argv: string[], cwd = process.cwd()): ResidualClosureArgs {
  /** 当前参数。 */
  const args: ResidualClosureArgs = {
    root: cwd,
    outFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-residual-closure.json'),
    reportFile: path.resolve(cwd, 'docs/omp1期/evidence/omp-phase7-residual-closure.md'),
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    /** 当前参数名。 */
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
      continue;
    }
    if (arg === '--root') {
      args.root = path.resolve(cwd, readValue(argv, index, arg));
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
    '用法: pnpm run omp:phase7:residuals -- [--root <dir>] [--out <json>] [--report <md>]',
  );
  console.log('说明: 离线核对 23 项残余的负责单元与本地证据，不访问网络。');
}
