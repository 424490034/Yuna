/** 基线准备工具：参数、设置、fixture、应用就绪等待。 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createAppClient } from './client';
import type { CdpClient } from './runtime';
import { sleep } from './runtime';
import { DEFAULT_SCENARIO_IDS } from './scenarios';

/** 命令行选项。 */
export interface RunOptions {
  outFile: string;
  scenarioIds: string[];
  modelId: string;
  keep: boolean;
  debug: boolean;
  help: boolean;
}

/** IDE 工具运行时前置条件检查结果。 */
export interface IdeToolPrerequisiteStatus {
  /** 缺失的文件（相对项目根目录） */
  missing: string[];
  /** 修复提示 */
  installHint: string;
}

/** 检查 IDE worker 与捆绑 Bun 是否就绪（工具场景的前置条件）。 */
export function checkIdeToolPrerequisites(input?: {
  rootDir?: string;
  platform?: NodeJS.Platform;
  arch?: string;
}): IdeToolPrerequisiteStatus {
  const rootDir = input?.rootDir ?? process.cwd();
  const platform = input?.platform ?? process.platform;
  const arch = input?.arch ?? process.arch;
  const binariesDir = path.join(rootDir, 'resources', 'binaries', `${platform}-${arch}`);
  const bunPath = path.join(binariesDir, platform === 'win32' ? 'bun.exe' : 'bun');
  const bunVersionPath = path.join(binariesDir, '.bun-version');
  const workerEntry = path.join(rootDir, 'build', 'ide', 'dist', 'ide-tool-worker.js');
  const missing: string[] = [];
  if (!fs.existsSync(bunPath)) {
    missing.push(path.relative(rootDir, bunPath));
  }
  if (!fs.existsSync(bunVersionPath)) {
    missing.push(path.relative(rootDir, bunVersionPath));
  }
  if (!fs.existsSync(workerEntry)) {
    missing.push(path.relative(rootDir, workerEntry));
  }
  return {
    missing,
    installHint:
      '先执行 node scripts/download-binaries.js 安装捆绑 Bun，' +
      '再执行 node scripts/bundle-ide-tool.mjs 生成 IDE worker 入口',
  };
}

/** 断言 IDE 工具运行时前置条件已满足，缺失时给出可执行提示。 */
export function assertIdeToolPrerequisites(input?: {
  rootDir?: string;
  platform?: NodeJS.Platform;
  arch?: string;
}): void {
  const status = checkIdeToolPrerequisites(input);
  if (status.missing.length > 0) {
    throw new Error(`IDE 工具运行时未就绪，缺少: ${status.missing.join(', ')}；${status.installHint}`);
  }
}

/** 判断未知值是否为普通对象。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取当前提交与分支。 */
export function readGitInfo(): { commit: string; branch: string } {
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
    return { commit, branch };
  } catch {
    return { commit: '', branch: '' };
  }
}

/** 解析命令行参数。 */
export function parseArgs(argv: string[]): RunOptions {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const options: RunOptions = {
    outFile: path.resolve('docs/omp1期/evidence', `omp-baseline-${timestamp}.json`),
    scenarioIds: [...DEFAULT_SCENARIO_IDS],
    modelId: '',
    keep: false,
    debug: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--keep') {
      options.keep = true;
      continue;
    }
    if (arg === '--debug') {
      options.debug = true;
      continue;
    }
    if (arg === '--model') {
      options.modelId = argv[index + 1] ?? '';
      index += 1;
      continue;
    }
    if (arg === '--out') {
      options.outFile = path.resolve(argv[index + 1] ?? options.outFile);
      index += 1;
      continue;
    }
    if (arg === '--scenarios') {
      const raw = argv[index + 1] ?? '';
      const ids = raw.split(',').map((item) => item.trim()).filter(Boolean);
      options.scenarioIds = ids.length > 0 ? ids : options.scenarioIds;
      index += 1;
    }
  }
  return options;
}

/** 打印使用帮助。 */
export function printHelp(): void {
  console.log(
    '用法: pnpm run omp:baseline -- [--scenarios longtask,tools] [--model <id>] [--out <file>] [--keep] [--debug]',
  );
  console.log(`默认场景: ${DEFAULT_SCENARIO_IDS.join(', ')}`);
  console.log('前置条件: node scripts/download-binaries.js && node scripts/bundle-ide-tool.mjs');
}

/** 从 settings:get 结果中读取默认模型。 */
export function pickDefaultModel(value: unknown): string {
  if (!isRecord(value)) {
    return '';
  }
  if (typeof value.defaultModel === 'string' && value.defaultModel) {
    return value.defaultModel;
  }
  if (isRecord(value.settings) && typeof value.settings.defaultModel === 'string') {
    return value.settings.defaultModel;
  }
  if (isRecord(value.models) && typeof value.models.defaultModel === 'string') {
    return value.models.defaultModel;
  }
  const models = isRecord(value.models)
    ? value.models
    : isRecord(value.settings) && isRecord(value.settings.models)
      ? value.settings.models
      : undefined;
  if (models && Array.isArray(models.entries) && isRecord(models.entries[0])) {
    return typeof models.entries[0].id === 'string' ? models.entries[0].id : '';
  }
  return '';
}

/** 写入嵌套设置字段。 */
export async function settingsSetPath(
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>,
  dotPath: string,
  value: unknown,
): Promise<void> {
  const parts = dotPath.split('.');
  const payload: Record<string, unknown> = {};
  let cursor = payload;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const child: Record<string, unknown> = {};
    cursor[parts[index]] = child;
    cursor = child;
  }
  cursor[parts.at(-1) ?? dotPath] = value;
  const response = await invoke('settings:set', payload);
  if (isRecord(response) && response.ok === false) {
    throw new Error(`settings:set 失败: ${JSON.stringify(response).slice(0, 300)}`);
  }
}

/** 创建 10 个 fixture 文件。 */
export function createFixtures(workspaceRoot: string): string {
  const fixtureDir = path.join(workspaceRoot, '.cache', `omp-baseline-fixtures-${Date.now()}`);
  fs.mkdirSync(fixtureDir, { recursive: true });
  for (let index = 1; index <= 10; index += 1) {
    fs.writeFileSync(
      path.join(fixtureDir, `fixture-${String(index).padStart(2, '0')}.txt`),
      `OMP-FIXTURE-${index}\n`,
      'utf8',
    );
  }
  // info 独立工作区初始化为 git 仓库：文件工具冲突扫描与 git 上下文依赖有效仓库
  try {
    execFileSync('git', ['init'], { cwd: fixtureDir, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: fixtureDir, stdio: 'ignore' });
    execFileSync(
      'git',
      ['-c', 'user.email=omp-baseline@local', '-c', 'user.name=omp-baseline', 'commit', '-m', 'baseline fixtures'],
      { cwd: fixtureDir, stdio: 'ignore' },
    );
  } catch {
    // info git 不可用时保持普通目录，由场景结果暴露后续问题
  }
  return fixtureDir;
}

/** 等待应用 preload 就绪并返回设置快照。 */
export async function waitForApp(cdp: CdpClient): Promise<unknown> {
  // info 连续多次冷启动时渲染层加载会明显变慢，等待窗口放宽到 120s 避免误判启动失败
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const result = await cdp.call('Runtime.evaluate', {
        expression: 'Boolean(window.yunaShell?.invoke)',
        returnByValue: true,
      });
      if (isRecord(result) && isRecord(result.result) && result.result.value === true) {
        const client = createAppClient({ cdp, modelId: '' });
        return await client.invoke('settings:get');
      }
    } catch {
      // 应用仍在启动。
    }
    await sleep(1000);
  }
  throw new Error('等待应用 preload 就绪超时');
}
