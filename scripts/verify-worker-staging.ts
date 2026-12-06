// worker staging 验证入口：隔离目录安装、构建、握手、native、RPC 与回退/阻断探测
// 只写系统临时目录与可选证据目录，不触碰生产 build/ide、lock 文件或构建产物

import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_TARGET_VERSION,
  classifyFirstBreakpoint,
  collectHandshake,
  expectedLeafAddonFileName,
  firstErrorLine,
  parseVerifyArgs,
  parseWorkerFrames,
  renderEvidence,
  validateLeafAddonMain,
  type NativeSummary,
  type ProbeSummary,
  type StageResult,
  type VerificationReport,
  type WorkerFrame,
} from './lib/worker-staging-core';
import {
  INTERNAL_NATIVE_PACKAGE,
  replaceWorkerNatives,
  resolveWorkerExternalArgs,
  validateInternalNatives,
} from './lib/native-alias-core';

/** 仓库根目录 */
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 主进程 ai 源码目录 */
const sourceAiDir = path.join(appRoot, 'src', 'main', 'utils', 'ai');

/** Browser Relay v2 源码目录（worker 以相对路径跨目录引用） */
const sourceRelayV2Dir = path.join(
  appRoot,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'ide',
  'browser',
  'v2',
);

/** 共享类型源码目录 */
const sourceSharedDir = path.join(appRoot, 'shared');

/** 内置 Rust 原生包来源目录 */
const vendorNativeDir = path.join(
  appRoot,
  'build',
  'ide',
  'vendor',
  '@yuna-platform',
  'ide-natives',
);

/** aiRuntime 安全契约源码目录（worker 依赖 securityCore） */
const sourceSecurityCoreDir = path.join(
  appRoot,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'securityCore',
);

/** staging 内 worker 入口相对路径 */
const WORKER_ENTRY = path.join(
  'src',
  'main',
  'utils',
  'ai',
  'tools',
  'ide',
  'worker',
  'ideToolWorker.ts',
);

/** staging 内标签页 worker 入口相对路径 */
const TAB_WORKER_ENTRY = path.join(
  'src',
  'main',
  'utils',
  'ai',
  'tools',
  'ide',
  'worker',
  'ideTabWorkerEntry.ts',
);

/** 握手超时（毫秒） */
const HANDSHAKE_TIMEOUT_MS = 120_000;

/** 命令行输出前缀 */
const LOG_PREFIX = '[worker-staging]';

/** 打印帮助 */
function printHelp(): void {
  process.stdout.write(
    [
      '用法: pnpm verify:worker-staging -- [选项]',
      '',
      `  --version <x.y.z>   主验证版本（默认 ${DEFAULT_TARGET_VERSION}）`,
      '  --probe <x.y.z>     阻断探测版本（默认关闭，--probe 指定启用）',
      '  --fallback <x.y.z>  回退验证版本（默认 18.20.2，--no-fallback 关闭）',
      '  --staging <dir>     staging 根目录（默认系统临时目录）',
      '  --bun <path>        Bun 可执行文件（默认自动探测）',
      '  --evidence <dir>    证据输出目录（默认只打印）',
      '  --keep-staging      失败时保留 staging',
      '',
    ].join('\n'),
  );
}

/** 输出进度 */
function log(message: string): void {
  process.stdout.write(`${LOG_PREFIX} ${message}\n`);
}

/** 查找可执行 Bun */
function resolveBun(explicit: string | null): string {
  const bundled = path.join(
    appRoot,
    'resources',
    'binaries',
    `${process.platform}-${process.arch}`,
    process.platform === 'win32' ? 'bun.exe' : 'bun',
  );
  const candidates = [explicit, process.env.BUN_BIN, bundled, 'bun'];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate !== 'bun' && !existsSync(candidate)) continue;
    const result = spawnSync(candidate, ['--version'], { encoding: 'utf-8' });
    if (result.status === 0) return candidate === 'bun' ? candidate : path.resolve(candidate);
  }
  throw new Error('未找到 Bun；请用 --bun 指定 1.4.5+ 可执行文件');
}

/** 读取版本前两段用于能力判断 */
function readBunVersion(bunPath: string): string {
  const result = spawnSync(bunPath, ['--version'], { encoding: 'utf-8' });
  const version = result.stdout.trim();
  if (result.status !== 0 || version === '') throw new Error('无法读取 Bun 版本');
  return version;
}

/** 判断 Bun 是否满足 ide-natives 引擎要求（>=1.4.4） */
function assertBunSupportsNatives(version: string): void {
  const [major, minor, patch] = version.split('.').map((part) => Number.parseInt(part, 10));
  const supported =
    major > 1 || (major === 1 && (minor > 4 || (minor === 4 && patch >= 4)));
  if (!supported) throw new Error(`Bun ${version} 低于 ide-natives 要求的 1.4.4`);
}

/** 解析 staging 根目录 */
function resolveStagingRoot(options: { stagingRoot: string | null }): string {
  if (options.stagingRoot) return path.resolve(options.stagingRoot);
  return path.join(os.tmpdir(), 'opencode', 'omp-p3-01-worker-staging');
}

/** 清理 staging 版本目录；仅允许清理本工具命名的目录 */
function resetStagingDir(dir: string): void {
  const normalized = dir.split(path.sep).join('/');
  if (!normalized.includes('omp-p3-01-worker-staging')) {
    throw new Error(`拒绝清理非本工具 staging 目录: ${dir}`);
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

/** 复制源码镜像（保留相对路径，排除测试目录） */
function copySources(stagingDir: string): void {
  cpSync(sourceAiDir, path.join(stagingDir, 'src', 'main', 'utils', 'ai'), {
    recursive: true,
    filter: (source) => !source.includes(`${path.sep}__tests__`),
  });
  cpSync(
    sourceRelayV2Dir,
    path.join(stagingDir, 'src', 'main', 'utils', 'aiRuntime', 'ide', 'browser', 'v2'),
    { recursive: true },
  );
  cpSync(
    sourceSecurityCoreDir,
    path.join(stagingDir, 'src', 'main', 'utils', 'aiRuntime', 'securityCore'),
    {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}__tests__`),
    },
  );
  cpSync(sourceSharedDir, path.join(stagingDir, 'shared'), {
    recursive: true,
    filter: (source) => !source.includes(`${path.sep}__tests__`),
  });
}

/** 写入 staging 依赖清单 */
function writeManifest(stagingDir: string, version: string): void {
  const manifest = {
    name: 'ide-tool-worker-staging',
    private: true,
    type: 'module',
    dependencies: { '@oh-my-pi/pi-coding-agent': version },
  };
  writeFileSync(
    path.join(stagingDir, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf-8',
  );
}

/** 运行 Bun 安装 */
function runBunInstall(bunPath: string, cwd: string): void {
  const result = spawnSync(bunPath, ['install', '--ignore-scripts'], { cwd, encoding: 'utf-8' });
  if (result.status !== 0) {
    throw new Error(`bun install 失败: ${tail(result.stderr || result.stdout)}`);
  }
}

/** 截取命令输出尾部 */
function tail(text: string | null | undefined): string {
  return (text ?? '').trim().split(/\r?\n/).slice(-8).join(' | ').slice(0, 600);
}

/** 脱敏本机路径（证据不得携带 staging 与仓库绝对路径） */
function sanitize(text: string, staging: string): string {
  return text
    .replaceAll(staging.split(path.sep).join('/'), '<staging>')
    .replaceAll(staging, '<staging>')
    .replaceAll(appRoot, '<repo>');
}

/** 探测 staging 中的 yuna 原生包（内置主包与平台 leaf） */
function listYunaPackages(stagingDir: string): string[] {
  const scopeDir = path.join(stagingDir, 'node_modules', '@yuna-platform');
  if (!existsSync(scopeDir)) return [];
  return readdirSync(scopeDir)
    .filter((name) => name === 'ide-natives' || name.startsWith('ide-natives-'))
    .sort();
}

/** 探测 staging 中残留的 npm 平台 leaf（必须为空） */
function listLegacyNpmLeaves(stagingDir: string): string[] {
  const scopeDir = path.join(stagingDir, 'node_modules', '@oh-my-pi');
  if (!existsSync(scopeDir)) return [];
  return readdirSync(scopeDir)
    .filter((name) => name.startsWith('pi-natives-'))
    .sort();
}

/** 读取平台 leaf 清单中的主文件字段（缺失或损坏返回空串） */
function readLeafAddonMain(stagingDir: string, packageName: string): string {
  try {
    const manifestPath = path.join(
      stagingDir,
      'node_modules',
      '@yuna-platform',
      packageName,
      'package.json',
    );
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { main?: unknown };
    return typeof manifest.main === 'string' ? manifest.main : '';
  } catch {
    return '';
  }
}

/** 构建 worker，返回产物信息（内置包与兼容别名同时外置） */
function buildWorker(bunPath: string, stagingDir: string): string {
  const externalArgs = resolveWorkerExternalArgs();
  const result = spawnSync(
    bunPath,
    [
      'build',
      '--target=bun',
      ...externalArgs,
      '--external=omp-legacy-pi-modules',
      WORKER_ENTRY.split(path.sep).join('/'),
      TAB_WORKER_ENTRY.split(path.sep).join('/'),
      '--outdir',
      'dist',
    ],
    { cwd: stagingDir, encoding: 'utf-8' },
  );
  if (result.status !== 0) {
    throw new Error(`bun build 失败: ${tail(result.stderr || result.stdout)}`);
  }
  const built = path.join(stagingDir, 'dist', 'ideToolWorker.js');
  if (!existsSync(built)) throw new Error('bun build 未产出 ideToolWorker.js');
  const entry = path.join(stagingDir, 'dist', 'ide-tool-worker.js');
  rmSync(entry, { force: true });
  cpSync(built, entry);
  rmSync(built, { force: true });
  const sizeMb = (statSync(entry).size / 1024 / 1024).toFixed(2);
  return `ide-tool-worker.js (${sizeMb} MB)`;
}

/** 运行握手与 ping，返回帧序列 */
function runHandshake(bunPath: string, stagingDir: string): Promise<WorkerFrame[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(bunPath, ['--no-env-file', 'dist/ide-tool-worker.js'], {
      cwd: stagingDir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const frames: WorkerFrame[] = [];
    let buffered = '';
    let stderr = '';
    let settled = false;
    let pingSent = false;

    /** 收口并终止子进程 */
    const finalize = (error: Error | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(frames);
    };

    const timer = setTimeout(
      () => finalize(new Error(`握手超时（${HANDSHAKE_TIMEOUT_MS}ms）: ${tail(stderr)}`)),
      HANDSHAKE_TIMEOUT_MS,
    );

    child.stdout.on('data', (chunk: Buffer) => {
      buffered += chunk.toString('utf-8');
      let newlineIndex = buffered.indexOf('\n');
      while (newlineIndex !== -1 && !settled) {
        const line = buffered.slice(0, newlineIndex);
        buffered = buffered.slice(newlineIndex + 1);
        newlineIndex = buffered.indexOf('\n');
        for (const frame of parseWorkerFrames(line)) {
          frames.push(frame);
          if (frame.type === 'ready' && !pingSent) {
            pingSent = true;
            child.stdin.write(`${JSON.stringify({ op: 'ping', id: 1 })}\n`);
          } else if (frame.type === 'ok' && frame.id === 1) {
            finalize(null);
          } else if (frame.type === 'error') {
            finalize(new Error(`worker 报错: ${frame.code} ${frame.message}`));
          }
        }
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf-8')}`.slice(-8192);
    });
    child.on('exit', (code) => {
      finalize(new Error(`worker 提前退出 (exit ${code}): ${tail(stderr)}`));
    });
  });
}

/** 通过 worker 兼容别名运行 ide-natives 最小调用 */
function runNativeProbe(
  bunPath: string,
  stagingDir: string,
  packages: string[],
): NativeSummary {
  const probeFile = path.join(stagingDir, 'native-probe.ts');
  writeFileSync(
    probeFile,
    [
      "import { diffLines, hashlineFileHash } from '@oh-my-pi/pi-natives';",
      "const hash = hashlineFileHash('hello world\\n');",
      "const diff = diffLines('hello\\n', 'hello world\\n');",
      "if (!/^[0-9A-Fa-f]{4}$/.test(hash)) throw new Error('hashlineFileHash 返回异常');",
      "if (!Array.isArray(diff) || !diff.some((item) => item.added)) throw new Error('diffLines 未返回新增段');",
      'console.log(JSON.stringify({ hash, diff }));',
      '',
    ].join('\n'),
    'utf-8',
  );
  const result = spawnSync(bunPath, ['native-probe.ts'], { cwd: stagingDir, encoding: 'utf-8' });
  if (result.status !== 0) {
    throw new Error(`兼容别名调用失败: ${tail(result.stderr || result.stdout)}`);
  }
  const line = result.stdout.trim().split(/\r?\n/).pop() ?? '';
  const parsed: unknown = JSON.parse(line);
  if (parsed === null || typeof parsed !== 'object') throw new Error('兼容别名输出非对象');
  const record = parsed as { hash?: unknown; diff?: unknown };
  if (typeof record.hash !== 'string' || !Array.isArray(record.diff)) {
    throw new Error('兼容别名输出字段缺失');
  }
  return { packages, hash: record.hash, diffCount: record.diff.length };
}

/** 检查引擎包内的 daemon 入口文件（发布包 exports 使用通配，按文件存在性判定） */
function detectDaemonEntry(stagingDir: string): string {
  const packageRoot = path.join(
    stagingDir,
    'node_modules',
    '@oh-my-pi',
    'pi-coding-agent',
  );
  const candidates: Array<{ name: string; file: string }> = [
    { name: 'daemon/server', file: path.join(packageRoot, 'src', 'daemon', 'server.ts') },
    { name: 'launch/broker', file: path.join(packageRoot, 'src', 'launch', 'broker.ts') },
  ];
  const found = candidates.find((candidate) => existsSync(candidate.file));
  return found ? found.name : 'daemon 入口缺失';
}

/** 运行单个版本的完整验证，返回阶段、握手与原生结果 */
async function verifyVersion(options: {
  bunPath: string;
  version: string;
  stagingDir: string;
}): Promise<{
  stages: StageResult[];
  handshake: VerificationReport['handshake'];
  native: NativeSummary | null;
}> {
  const { bunPath, version, stagingDir } = options;
  const stages: StageResult[] = [];
  try {
    resetStagingDir(stagingDir);
    copySources(stagingDir);
    writeManifest(stagingDir, version);
    stages.push({ name: 'prepare', status: 'pass', detail: `staging ${version}` });
  } catch (error) {
    stages.push({ name: 'prepare', status: 'fail', detail: String(error) });
    return { stages, handshake: null, native: null };
  }

  try {
    runBunInstall(bunPath, stagingDir);
    stages.push({ name: 'install', status: 'pass', detail: `@oh-my-pi/pi-coding-agent@${version}` });
  } catch (error) {
    stages.push({ name: 'install', status: 'fail', detail: String(error) });
    return { stages, handshake: null, native: null };
  }

  // info 用内置 Rust 原生包替换 npm natives，并生成兼容别名，随后校验落盘结果
  try {
    replaceWorkerNatives({ stagingDir, vendorNativeDir });
    validateInternalNatives(stagingDir);
  } catch (error) {
    stages.push({ name: 'natives', status: 'fail', detail: String(error) });
    return { stages, handshake: null, native: null };
  }

  const legacyLeaves = listLegacyNpmLeaves(stagingDir);
  if (legacyLeaves.length > 0) {
    stages.push({
      name: 'natives',
      status: 'fail',
      detail: `残留 npm 平台 leaf: ${legacyLeaves.join(',')}`,
    });
    return { stages, handshake: null, native: null };
  }

  const packages = listYunaPackages(stagingDir);
  const hasInternal = packages.includes(INTERNAL_NATIVE_PACKAGE.split('/')[1]);
  stages.push({
    name: 'natives',
    status: hasInternal ? 'pass' : 'fail',
    detail: packages.join(',') || '未检测到 ide-natives',
  });
  if (!hasInternal) return { stages, handshake: null, native: null };

  // info 单一 addon 校验：平台 leaf 主文件必须是 yuna_natives.<tag>.node，拒绝旧变体残留
  const leafPackages = packages.filter((name) => name.startsWith('ide-natives-'));
  const addonProblems: string[] = [];
  for (const packageName of leafPackages) {
    const platform = packageName.slice('ide-natives-'.length);
    const check = validateLeafAddonMain({
      platform,
      main: readLeafAddonMain(stagingDir, packageName),
      version,
    });
    if (!check.ok) addonProblems.push(`${packageName}: ${check.message}`);
  }
  const internalAddon = expectedLeafAddonFileName(`${process.platform}-${process.arch}`);
  stages.push({
    name: 'natives-addon',
    status: addonProblems.length > 0 ? 'fail' : 'pass',
    detail:
      addonProblems.join(' | ') ||
      `${internalAddon}${leafPackages.length > 0 ? ` / ${leafPackages.join(',')}` : ''}`,
  });
  if (addonProblems.length > 0) return { stages, handshake: null, native: null };

  try {
    const artifact = buildWorker(bunPath, stagingDir);
    stages.push({ name: 'build', status: 'pass', detail: artifact });
  } catch (error) {
    stages.push({ name: 'build', status: 'fail', detail: String(error) });
    return { stages, handshake: null, native: null };
  }

  let handshake: VerificationReport['handshake'] = null;
  try {
    const frames = await runHandshake(bunPath, stagingDir);
    handshake = collectHandshake(frames);
    const status = handshake?.pingOk ? 'pass' : 'fail';
    stages.push({
      name: 'handshake',
      status,
      detail: handshake
        ? `version=${handshake.version} tools=${handshake.tools.length} ping=${handshake.pingOk}`
        : '未取得 ready 帧',
    });
  } catch (error) {
    stages.push({ name: 'handshake', status: 'fail', detail: String(error) });
  }

  let native: NativeSummary | null = null;
  try {
    native = runNativeProbe(bunPath, stagingDir, packages);
    stages.push({
      name: 'native-call',
      status: 'pass',
      detail: `hash=${native.hash} diff=${native.diffCount}`,
    });
  } catch (error) {
    stages.push({ name: 'native-call', status: 'fail', detail: String(error) });
  }

  const daemonEntry = detectDaemonEntry(stagingDir);
  stages.push({
    name: 'daemon-entry',
    status: daemonEntry === 'daemon 入口缺失' ? 'fail' : 'pass',
    detail: daemonEntry,
  });
  return { stages, handshake, native };
}

/** 探测版本根入口是否可以导入 */
function probeBlockedVersion(bunPath: string, version: string, stagingDir: string): ProbeSummary {
  try {
    resetStagingDir(stagingDir);
    writeManifest(stagingDir, version);
    runBunInstall(bunPath, stagingDir);
    writeFileSync(
      path.join(stagingDir, 'root-import.ts'),
      [
        "await import('@oh-my-pi/pi-coding-agent');",
        "console.log('IMPORT_OK');",
        '',
      ].join('\n'),
      'utf-8',
    );
    const result = spawnSync(bunPath, ['root-import.ts'], { cwd: stagingDir, encoding: 'utf-8' });
    if (result.status === 0 && result.stdout.includes('IMPORT_OK')) {
      return { version, status: 'pass', firstBreakpoint: '无', message: '根入口可导入' };
    }
    const rawMessage = firstErrorLine(result.stderr || result.stdout).replace(/\s+from\s+'.*$/, '');
    const message = sanitize(rawMessage, stagingDir);
    return {
      version,
      status: 'blocked',
      firstBreakpoint: classifyFirstBreakpoint(result.stderr || result.stdout),
      message,
    };
  } catch (error) {
    return {
      version,
      status: 'blocked',
      firstBreakpoint: classifyFirstBreakpoint(String(error)),
      message: sanitize(firstErrorLine(String(error)), stagingDir),
    };
  }
}

/** 写入证据文件 */
function writeEvidence(dir: string, report: VerificationReport): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'omp-p3-01-worker-staging.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf-8',
  );
  writeFileSync(
    path.join(dir, 'omp-p3-01-worker-staging.md'),
    renderEvidence(report),
    'utf-8',
  );
  log(`证据已写入 ${dir}`);
}

/** 主流程 */
async function main(): Promise<void> {
  const options = parseVerifyArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const bunPath = resolveBun(options.bunPath);
  const bunVersion = readBunVersion(bunPath);
  assertBunSupportsNatives(bunVersion);
  log(`Bun ${bunVersion} (${bunPath})`);

  const stagingRoot = resolveStagingRoot(options);
  const targetDir = path.join(stagingRoot, options.targetVersion);
  const target = await verifyVersion({
    bunPath,
    version: options.targetVersion,
    stagingDir: targetDir,
  });

  let fallback: VerificationReport['fallback'] = null;
  if (options.fallbackVersion) {
    const fallbackDir = path.join(stagingRoot, options.fallbackVersion);
    const result = await verifyVersion({
      bunPath,
      version: options.fallbackVersion,
      stagingDir: fallbackDir,
    });
    if (result.handshake) {
      fallback = {
        version: options.fallbackVersion,
        handshakeVersion: result.handshake.version,
        pingOk: result.handshake.pingOk,
      };
    }
    log(`回退 ${options.fallbackVersion}: ${fallback?.pingOk ? '通过' : '失败'}`);
  }

  let probe: ProbeSummary | null = null;
  if (options.probeVersion) {
    const probeDir = path.join(stagingRoot, `probe-${options.probeVersion}`);
    probe = probeBlockedVersion(bunPath, options.probeVersion, probeDir);
    log(`探测 ${options.probeVersion}: ${probe.status} ${probe.firstBreakpoint}`);
  }

  const report: VerificationReport = {
    generatedAt: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    bunVersion,
    targetVersion: options.targetVersion,
    stages: target.stages.map((stage) => ({
      ...stage,
      detail: sanitize(stage.detail, targetDir),
    })),
    handshake: target.handshake,
    native: target.native,
    fallback,
    probe,
  };

  if (options.evidenceDir) writeEvidence(path.resolve(options.evidenceDir), report);

  const failed = target.stages.some((stage) => stage.status === 'fail');
  if (failed && !options.keepStaging) {
    log(`主验证失败，保留 staging 便于排查: ${stagingRoot}`);
  }
  process.exitCode = failed ? 1 : 0;
}

void main().catch((error: unknown) => {
  process.stderr.write(`${LOG_PREFIX} 失败: ${String(error)}\n`);
  process.exitCode = 1;
});
