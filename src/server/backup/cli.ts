import path from 'node:path';
import { loadServerConfig } from '../config';
import { resolveBackupPaths } from './paths';
import { createBackup, inspectBackup, restoreBackup } from './service';

/** CLI 选项 */
interface CliOptions {
  /** 子命令 */
  command: string;
  /** 归档路径或输入 */
  input: string;
  /** 输出路径 */
  output: string;
  /** 数据目录 */
  dataDir: string;
  /** 是否包含插件秘密 */
  includeSecrets: boolean;
  /** 是否包含认证状态 */
  includeAuth: boolean;
  /** 是否包含审计 */
  includeAudit: boolean;
  /** 是否包含桥接凭据 */
  includeBridge: boolean;
  /** 是否实际执行 */
  yes: boolean;
}

/**
 * 解析命令行参数
 * @param argv 参数列表
 * @returns CLI 选项
 */
const parseArgs = (argv: string[]): CliOptions => {
  const options: CliOptions = {
    command: argv[0] ?? '',
    input: '',
    output: '',
    dataDir: '',
    includeSecrets: false,
    includeAuth: false,
    includeAudit: false,
    includeBridge: false,
    yes: false,
  };
  const positional: string[] = [];
  for (let index = 1; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--out' || item === '--output') {
      options.output = argv[++index] ?? '';
      continue;
    }
    if (item === '--data-dir') {
      options.dataDir = argv[++index] ?? '';
      continue;
    }
    if (item === '--include-secrets') {
      options.includeSecrets = true;
      continue;
    }
    if (item === '--include-auth') {
      options.includeAuth = true;
      continue;
    }
    if (item === '--include-audit') {
      options.includeAudit = true;
      continue;
    }
    if (item === '--include-bridge') {
      options.includeBridge = true;
      continue;
    }
    if (item === '--yes' || item === '-y') {
      options.yes = true;
      continue;
    }
    if (item.startsWith('-')) {
      throw new Error(`未知参数：${item}`);
    }
    positional.push(item);
  }
  options.input = positional[0] ?? '';
  return options;
};

/**
 * 执行备份命令
 * @param options CLI 选项
 * @returns 输出对象
 */
const run = async (options: CliOptions): Promise<Record<string, unknown>> => {
  if (options.dataDir) {
    process.env.YUNA_DATA_DIR = path.resolve(options.dataDir);
  }
  const config = loadServerConfig();
  const paths = resolveBackupPaths(config);
  if (options.command === 'create') {
    const archivePath = path.resolve(
      options.output ||
        path.join(config.dataDir, 'backups', `yuna-backup-${Date.now()}.tar.gz`),
    );
    const result = await createBackup({
      archivePath,
      paths,
      includeSecrets: options.includeSecrets,
      includeAuth: options.includeAuth,
      includeAudit: options.includeAudit,
      includeBridge: options.includeBridge,
    });
    return {
      archivePath: result.archivePath,
      archiveBytes: result.archiveBytes,
      files: result.manifest.files.length,
      includes: result.manifest.includes,
      excludes: result.manifest.excludes,
    };
  }
  if (options.command === 'inspect') {
    if (!options.input) {
      throw new Error('inspect 需要归档路径');
    }
    const manifest = await inspectBackup(path.resolve(options.input));
    return { manifest };
  }
  if (options.command === 'restore') {
    if (!options.input) {
      throw new Error('restore 需要归档路径');
    }
    const result = await restoreBackup({
      archivePath: path.resolve(options.input),
      paths,
      apply: options.yes,
    });
    return {
      applied: result.applied,
      restartRequired: result.restartRequired,
      files: result.plan.length,
      dryRun: !result.applied,
    };
  }
  throw new Error('用法：backup <create|inspect|restore> [归档] [--out 路径] [--yes]');
};

/**
 * CLI 入口
 */
const main = async (): Promise<void> => {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = await run(options);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  }
};

void main();
