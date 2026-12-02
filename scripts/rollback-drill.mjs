#!/usr/bin/env node
// 回滚演练 CLI：默认 dry-run，仅 --apply 才落盘；不删除用户数据、不修改 src/docs 源码。
// 用法：node scripts/rollback-drill.mjs [--snapshot|--verify-only] [--apply] --backup <dir> [选项]

import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
  BlockedError,
  DEFAULT_HANDSHAKE_TIMEOUT_MS,
  EXIT_CODES,
  UsageError,
  assertAllowedTarget,
  assertBackupSeparate,
  buildDrillPlan,
  detectSnapshotMode,
  isInside,
  parseRollbackArgs,
  parseVersion,
  renderPlan,
  resolveBackupLayout,
  resolveLayout,
  timestampSlug,
} from './lib/rollback-drill-core.mjs';

// 仓库根目录（脚本位于 scripts/ 下）
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 日志前缀
const LOG_PREFIX = '[rollback-drill]';

// 允许写入报告的位置不得包含源码与 git 目录
const FORBIDDEN_REPORT_DIRS = ['src', '.git', 'docs'];

// 打印普通日志
function log(message) {
  process.stdout.write(`${LOG_PREFIX} ${message}\n`);
}

// 打印错误日志
function logError(message) {
  process.stderr.write(`${LOG_PREFIX} ${message}\n`);
}

// 打印帮助
function printHelp() {
  process.stdout.write(
    [
      '用法: node scripts/rollback-drill.mjs [模式] [--apply] [选项]',
      '',
      '模式（默认 dry-run，仅打印动作与校验点）:',
      '  --snapshot           采集当前产物到 --backup 目录（配合 --apply 落盘）',
      '  --verify-only        只执行校验点并记录，不还原任何文件',
      '  （不带模式）          回滚演练：停应用 → 还原 ide → 还原 bun → 还原 poc → 校验 → 记录',
      '',
      '选项:',
      '  --apply              真正执行；缺省只预演',
      '  --backup <dir>       备份目录；--snapshot/--apply 必填',
      '  --mode <auto|install|staging>  目标形态，默认 auto',
      '  --expect-version <x.y.z>       期望引擎版本，默认取备份清单/poc 清单',
      '  --expect-bun <x.y.z>           期望 bun 版本，默认取备份 .bun-version',
      '  --relay-url <ws://127.0.0.1:port/ext?token=...>  relay /ext 探针地址',
      '  --relay-timeout <ms>           relay 探针超时，默认 5000',
      '  --report <file>                报告输出路径；默认写入 <backup>/reports/',
      '  --bun <path>                   校验用 bun 可执行文件覆盖',
      '  --force                        允许覆盖非空备份目录（仅 snapshot 生效）',
      '  --assume-stopped               跳过进程探测，仅确认应用已停止时使用',
      '  --help                         显示帮助',
      '',
      '退出码: 0 成功 / 1 未预期错误 / 2 参数错误 / 3 校验失败 / 4 前置阻塞',
      '',
    ].join('\n'),
  );
}

// 主入口：分发到 snapshot / verify-only / rollback / dry-run
async function main(argv) {
  let options;
  try {
    options = parseRollbackArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      logError(error.message);
      printHelp();
      return EXIT_CODES.usage;
    }
    throw error;
  }
  if (options.help) {
    printHelp();
    return EXIT_CODES.ok;
  }

  const layout = resolveLayout(appRoot);
  const backupRoot = options.backup ? path.resolve(options.backup) : null;
  const backupLayout = backupRoot ? resolveBackupLayout(backupRoot, layout.bunName) : null;
  if (backupRoot) assertBackupSeparate(backupRoot, layout);

  const context = { options, layout, backupRoot, backupLayout };
  if (options.snapshot) return runSnapshot(context);
  if (options.verifyOnly) return runVerifyOnly(context);
  if (options.apply) return runRollback(context);
  return runDryRun(context);
}

// dry-run：只打印动作与校验点，不写任何文件
function runDryRun(context) {
  const { options, layout, backupRoot, backupLayout } = context;
  const mode = resolveDryRunMode({ options, layout, backupRoot, backupLayout });
  const plan = buildDrillPlan({ layout, backupRoot, mode, options });
  process.stdout.write(renderPlan(plan));
  log('dry-run 完成，未修改任何文件；加上 --apply 才会执行');
  return EXIT_CODES.ok;
}

// 解析预演模式：优先备份清单，其次现有目录，最后默认 install 并提示
function resolveDryRunMode({ options, layout, backupRoot, backupLayout }) {
  if (options.mode !== 'auto') return options.mode;
  if (backupRoot) {
    const manifest = readManifestSafe(backupLayout.manifest);
    if (manifest && (manifest.mode === 'install' || manifest.mode === 'staging')) return manifest.mode;
    if (existsSync(backupLayout.resourcesIde)) return 'install';
    if (existsSync(backupLayout.ideDist)) return 'staging';
    log('备份目录缺少可用产物，预演按 install 形态展示');
    return 'install';
  }
  if (existsSync(layout.resourcesIde)) return 'install';
  if (existsSync(layout.ideDist)) return 'staging';
  log('未发现 resources/ide 或 build/ide/dist，预演按 install 形态展示');
  return 'install';
}

// snapshot：采集当前产物到备份目录
function runSnapshot(context) {
  const { options, layout, backupRoot, backupLayout } = context;
  const mode = options.mode === 'auto' ? detectSnapshotMode(layout, existsSync) : options.mode;
  if (!options.apply) {
    log(`snapshot 预演（不落盘）: 模式=${mode}`);
    log(`  备份目录: ${backupRoot}`);
    if (mode === 'install') log(`  ${layout.resourcesIde} -> ${backupLayout.resourcesIde}`);
    else {
      log(`  ${layout.ideDist} -> ${backupLayout.ideDist}`);
      log(`  ${layout.ideVendor} -> ${backupLayout.ideVendor}`);
    }
    log(`  ${layout.bunExe} -> ${path.join(backupLayout.bunDir, layout.bunName)}`);
    log(`  ${layout.pocManifest} -> ${backupLayout.pocManifest}`);
    log('校验点: 备份清单记录 platformKey、模式、引擎版本、bun 版本');
    log('snapshot 预演完成；加上 --apply 才会写入备份');
    return EXIT_CODES.ok;
  }

  try {
    assertSnapshotSources({ mode, layout });
    ensureBackupWritable(backupRoot, options.force);
  } catch (error) {
    if (error instanceof BlockedError) {
      logError(error.message);
      return EXIT_CODES.blocked;
    }
    throw error;
  }

  const copied = [];
  if (mode === 'install') copied.push(copyRecursive(layout.resourcesIde, backupLayout.resourcesIde));
  else {
    copied.push(copyRecursive(layout.ideDist, backupLayout.ideDist));
    copied.push(copyRecursive(layout.ideVendor, backupLayout.ideVendor));
  }
  copied.push(copyFile(layout.bunExe, path.join(backupLayout.bunDir, layout.bunName)));
  if (existsSync(layout.bunVersionFile)) copied.push(copyFile(layout.bunVersionFile, backupLayout.bunVersionFile));
  copied.push(copyFile(layout.pocManifest, backupLayout.pocManifest));
  if (existsSync(layout.pocLock)) copied.push(copyFile(layout.pocLock, backupLayout.pocLock));

  const manifest = buildSnapshotManifest({ mode, layout });
  mkdirSync(backupRoot, { recursive: true });
  writeFileSync(backupLayout.manifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  copied.forEach((item) => log(`已备份 ${item.source} -> ${item.target}`));
  log(`snapshot 完成，清单: ${backupLayout.manifest}`);
  return EXIT_CODES.ok;
}

// 校验 snapshot 源产物是否齐全
function assertSnapshotSources({ mode, layout }) {
  const required = mode === 'install' ? [layout.resourcesIde] : [layout.ideDist, layout.ideVendor];
  required.push(layout.bunExe, layout.pocManifest);
  const missing = required.filter((item) => !existsSync(item));
  if (missing.length > 0) {
    throw new BlockedError(`snapshot 源产物缺失:\n  ${missing.join('\n  ')}`);
  }
}

// 备份目录需为空或显式 --force
function ensureBackupWritable(backupRoot, force) {
  if (!existsSync(backupRoot)) return;
  if (force) return;
  if (readdirSync(backupRoot).length > 0) {
    throw new BlockedError(`备份目录非空，禁止覆盖: ${backupRoot}（如需覆盖请加 --force）`);
  }
}

// 生成备份清单，记录模式、平台与版本
function buildSnapshotManifest({ mode, layout }) {
  return {
    schema: 'yuan.rollback-drill.backup/1',
    createdAt: new Date().toISOString(),
    mode,
    platformKey: layout.platformKey,
    versions: {
      engine: readPocEngineVersion(layout.pocManifest),
      bun: readTextSafe(layout.bunVersionFile),
    },
    sources: {
      resourcesIde: layout.resourcesIde,
      ideDist: layout.ideDist,
      ideVendor: layout.ideVendor,
      bunExe: layout.bunExe,
      pocManifest: layout.pocManifest,
    },
  };
}

// rollback：执行 6 步还原并校验
async function runRollback(context) {
  const { options, layout, backupRoot, backupLayout } = context;
  if (!existsSync(backupLayout.manifest)) {
    logError(`缺少备份清单: ${backupLayout.manifest}`);
    return EXIT_CODES.blocked;
  }
  const manifest = readManifest(backupLayout.manifest);
  if (manifest.platformKey !== layout.platformKey) {
    logError(`备份平台 ${manifest.platformKey} 与当前 ${layout.platformKey} 不一致，禁止回滚`);
    return EXIT_CODES.blocked;
  }
  const mode = resolveRollbackMode({ options, manifest, backupLayout });

  try {
    preflightRollback({ mode, layout, backupLayout });
  } catch (error) {
    if (error instanceof BlockedError) {
      logError(error.message);
      return EXIT_CODES.blocked;
    }
    throw error;
  }

  const steps = [];
  const checkpoints = [];

  // 步骤 1：停止应用
  const stopResult = stopApplicationStep(options.assumeStopped);
  steps.push({ id: 'stop-app', title: '停止应用', ...stopResult });
  if (stopResult.status !== 'pass') {
    const reportPath = resolveReportPath({ options, backupRoot, layout });
    steps.push({ id: 'record-result', title: '记录结果', status: 'pass', detail: `报告 ${reportPath}` });
    writeResultReport({ context, mode, steps, checkpoints, extra: {}, reportPath });
    logError('检测到应用仍在运行，回滚已中止');
    log(`报告: ${reportPath}`);
    return EXIT_CODES.blocked;
  }

  // 步骤 2：还原 ide
  steps.push(runStep('restore-ide', '还原 IDE 产物', () => restoreIde({ mode, layout, backupLayout })));
  if (steps.at(-1).status !== 'pass') return finishWithReport({ context, mode, steps, checkpoints });

  // 步骤 3：还原 bun
  steps.push(runStep('restore-bun', '还原 bun', () => restoreBun({ layout, backupLayout })));
  if (steps.at(-1).status !== 'pass') return finishWithReport({ context, mode, steps, checkpoints });

  // 步骤 4：还原 poc 依赖/版本
  steps.push(runStep('restore-poc', '还原 poc 依赖/版本', () => restorePoc({ layout, backupLayout })));
  if (steps.at(-1).status !== 'pass') return finishWithReport({ context, mode, steps, checkpoints });

  // 步骤 5：重启校验
  const verify = await safeRunCheckpoints(context, mode, manifest);
  checkpoints.push(...verify.checkpoints);
  steps.push({ id: 'restart-verify', title: '重启校验', status: verify.status, detail: verify.detail });

  // 步骤 6：记录结果（先入报告再落盘，保证报告包含本步）
  const reportPath = resolveReportPath({ options, backupRoot, layout });
  steps.push({ id: 'record-result', title: '记录结果', status: 'pass', detail: `报告 ${reportPath}` });
  writeResultReport({ context, mode, steps, checkpoints, extra: { manifest }, reportPath });
  const overall = overallStatus(steps, checkpoints);
  log(`回滚演练结果: ${overall.toUpperCase()}`);
  checkpoints.forEach((item) => log(`  [${item.status}] ${item.label}: ${item.detail}`));
  log(`报告: ${reportPath}`);
  return overall === 'pass' ? EXIT_CODES.ok : EXIT_CODES.failed;
}

// verify-only：只校验并记录，不还原
async function runVerifyOnly(context) {
  const { options, layout, backupRoot, backupLayout } = context;
  let manifest = null;
  if (backupRoot) manifest = readManifestSafe(backupLayout.manifest);
  const mode = resolveDryRunMode({ options, layout, backupRoot, backupLayout });
  const steps = [];
  const verify = await safeRunCheckpoints(context, mode, manifest);
  steps.push({ id: 'restart-verify', title: '校验', status: verify.status, detail: verify.detail });
  const reportPath = resolveReportPath({ options, backupRoot, layout });
  steps.push({ id: 'record-result', title: '记录结果', status: 'pass', detail: `报告 ${reportPath}` });
  writeResultReport({ context, mode, steps, checkpoints: verify.checkpoints, extra: {}, reportPath });
  const overall = overallStatus(steps, verify.checkpoints);
  log(`校验结果: ${overall.toUpperCase()}`);
  verify.checkpoints.forEach((item) => log(`  [${item.status}] ${item.label}: ${item.detail}`));
  log(`报告: ${reportPath}`);
  return overall === 'pass' ? EXIT_CODES.ok : EXIT_CODES.failed;
}

// 逐步骤执行并捕获异常，返回可记录的状态
function runStep(id, title, action) {
  try {
    const detail = action();
    return { id, title, status: 'pass', detail };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError(`${title} 失败: ${message}`);
    return { id, title, status: 'fail', detail: message };
  }
}

// 某一步失败后收尾：仍写报告并返回失败码
function finishWithReport({ context, mode, steps, checkpoints }) {
  const { options, backupRoot, layout } = context;
  const reportPath = resolveReportPath({ options, backupRoot, layout });
  steps.push({ id: 'record-result', title: '记录结果', status: 'pass', detail: `报告 ${reportPath}` });
  writeResultReport({ context, mode, steps, checkpoints, extra: {}, reportPath });
  log('回滚演练结果: FAIL');
  log(`报告: ${reportPath}`);
  return EXIT_CODES.failed;
}

// 模式判定：显式优先，其次清单，其次备份目录特征
function resolveRollbackMode({ options, manifest, backupLayout }) {
  if (options.mode !== 'auto') return options.mode;
  if (manifest.mode === 'install' || manifest.mode === 'staging') return manifest.mode;
  if (existsSync(backupLayout.resourcesIde)) return 'install';
  if (existsSync(backupLayout.ideDist)) return 'staging';
  throw new BlockedError('无法从备份判定回滚模式');
}

// 回滚前置检查：所需备份文件必须齐全，避免只还原一半
function preflightRollback({ mode, layout, backupLayout }) {
  const required =
    mode === 'install'
      ? [backupLayout.resourcesIde]
      : [backupLayout.ideDist, backupLayout.ideVendor];
  required.push(path.join(backupLayout.bunDir, layout.bunName), backupLayout.pocManifest);
  const missing = required.filter((item) => !existsSync(item));
  if (missing.length > 0) {
    throw new BlockedError(`备份不完整，缺少:\n  ${missing.join('\n  ')}`);
  }
}

// 检测并阻止应用运行中回滚；electron 进程只告警不阻断
function stopApplicationStep(assumeStopped) {
  if (assumeStopped) {
    return { status: 'pass', detail: '已按 --assume-stopped 跳过进程探测，由操作者确认应用已停止' };
  }
  const detected = detectAppProcesses();
  if (detected.blocking.length > 0) {
    return { status: 'blocked', detail: `检测到 Yuna 进程: ${detected.blocking.join(', ')}` };
  }
  const warning = detected.warnings.length > 0 ? `；警告: 检测到 electron 进程 ${detected.warnings.join(', ')}，请确认不是本应用` : '';
  return { status: 'pass', detail: `未检测到 Yuna 进程${warning}` };
}

// 分平台探测应用进程
function detectAppProcesses() {
  const result = { blocking: [], warnings: [] };
  try {
    if (process.platform === 'win32') {
      const out = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
      });
      if (out.status === 0 && typeof out.stdout === 'string') {
        out.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .forEach((line) => {
            const name = line.split('","')[0].replace(/^"|"$/g, '').toLowerCase();
            if (name === 'yuna.exe' || name.startsWith('yuna')) result.blocking.push(name);
            else if (name === 'electron.exe') result.warnings.push(name);
          });
      }
    } else {
      const out = spawnSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8', timeout: 15000 });
      if (out.status === 0 && typeof out.stdout === 'string') {
        out.stdout
          .split(/\r?\n/)
          .map((line) => path.basename(line.trim()).toLowerCase())
          .filter(Boolean)
          .forEach((name) => {
            if (name.includes('yuna')) result.blocking.push(name);
            else if (name.includes('electron')) result.warnings.push(name);
          });
      }
    }
  } catch {
    // 进程探测失败不阻断，交由最终校验暴露问题
  }
  return result;
}

// 还原 IDE 产物：install 整目录替换，staging 同时替换 dist 与 vendor
function restoreIde({ mode, layout, backupLayout }) {
  if (mode === 'install') {
    assertAllowedTarget(layout.resourcesIde, layout);
    return replaceDir(backupLayout.resourcesIde, layout.resourcesIde).detail;
  }
  assertAllowedTarget(layout.ideDist, layout);
  assertAllowedTarget(layout.ideVendor, layout);
  const distDetail = replaceDir(backupLayout.ideDist, layout.ideDist).detail;
  const vendorDetail = replaceDir(backupLayout.ideVendor, layout.ideVendor).detail;
  return `${distDetail}；${vendorDetail}`;
}

// 还原 bun 可执行文件与版本标记
function restoreBun({ layout, backupLayout }) {
  assertAllowedTarget(layout.bunExe, layout);
  assertAllowedTarget(layout.bunVersionFile, layout);
  mkdirSync(layout.bunDir, { recursive: true });
  copyFileSync(path.join(backupLayout.bunDir, layout.bunName), layout.bunExe);
  const versionSource = backupLayout.bunVersionFile;
  if (existsSync(versionSource)) copyFileSync(versionSource, layout.bunVersionFile);
  return `已还原 ${layout.bunExe}`;
}

// 还原 poc 依赖版本；bun.lock 可选
function restorePoc({ layout, backupLayout }) {
  assertAllowedTarget(layout.pocManifest, layout);
  assertAllowedTarget(layout.pocLock, layout);
  mkdirSync(layout.pocDir, { recursive: true });
  copyFileSync(backupLayout.pocManifest, layout.pocManifest);
  const lockCopied = existsSync(backupLayout.pocLock);
  if (lockCopied) copyFileSync(backupLayout.pocLock, layout.pocLock);
  return `已还原 ${layout.pocManifest}${lockCopied ? ' 与 bun.lock' : '（备份无 bun.lock，跳过）'}`;
}

// 目录替换：先删除旧目标再复制，目标已在白名单内
function replaceDir(source, target) {
  if (!existsSync(source)) throw new Error(`还原源不存在: ${source}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  return { detail: `${source} -> ${target}` };
}

// 复制文件并返回记录
function copyFile(source, target) {
  if (!existsSync(source)) throw new Error(`备份源不存在: ${source}`);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
  return { source, target };
}

// 复制目录并返回记录
function copyRecursive(source, target) {
  if (!existsSync(source) || !statSync(source).isDirectory()) throw new Error(`备份源不存在: ${source}`);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true });
  return { source, target };
}

// 校验执行兜底：任何异常都转为失败校验点，避免报告中途缺失
async function safeRunCheckpoints(context, mode, manifest) {
  try {
    return await runCheckpoints(context, mode, manifest);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'fail',
      detail: `校验执行异常: ${message}`,
      checkpoints: [{ id: 'checkpoints', label: 'checkpoints', status: 'fail', expected: null, actual: null, detail: message }],
    };
  }
}

// 执行全部校验点：版本号 / bun / worker handshake / relay /ext
async function runCheckpoints(context, mode, manifest) {
  const { options, layout } = context;
  const checkpoints = [];
  const engineFile = mode === 'install' ? path.join(layout.resourcesIde, 'engine-version.json') : path.join(layout.ideDist, 'engine-version.json');
  const workerFile = mode === 'install' ? path.join(layout.resourcesIde, 'ide-tool-worker.js') : path.join(layout.ideDist, 'ide-tool-worker.js');
  const nativeSource = mode === 'install' ? path.join(layout.resourcesIde, 'node_modules') : layout.ideVendor;

  const expectedVersion = options.expectVersion || (manifest && manifest.versions && manifest.versions.engine) || readPocEngineVersion(layout.pocManifest);
  checkpoints.push(checkEngineVersion({ engineFile, expectedVersion }));

  const bunExe = options.bunPath ? path.resolve(options.bunPath) : layout.bunExe;
  const bunExpected = options.expectBun || (manifest && manifest.versions && manifest.versions.bun) || readTextSafe(layout.bunVersionFile);
  checkpoints.push(checkBunVersion({ bunExe, expected: bunExpected }));

  checkpoints.push(
    await checkWorkerHandshake({ bunExe, workerFile, nativeSource, expectedVersion }),
  );
  checkpoints.push(await checkRelayExt({ relayUrl: options.relayUrl, timeoutMs: options.relayTimeoutMs }));

  const failed = checkpoints.filter((item) => item.status === 'fail');
  const detail = failed.length === 0 ? '全部校验点通过' : `失败校验点: ${failed.map((item) => item.label).join(', ')}`;
  return { status: failed.length === 0 ? 'pass' : 'fail', detail, checkpoints };
}

// 校验 engine-version.json
function checkEngineVersion({ engineFile, expectedVersion }) {
  if (!existsSync(engineFile)) {
    return { id: 'engine-version', label: 'engine-version', status: 'fail', expected: expectedVersion, actual: null, detail: `缺少 ${engineFile}` };
  }
  let actual = null;
  try {
    actual = JSON.parse(readFileSync(engineFile, 'utf8')).version || null;
  } catch {
    actual = null;
  }
  const ok = Boolean(actual) && (!expectedVersion || actual === expectedVersion);
  return {
    id: 'engine-version',
    label: 'engine-version',
    status: ok ? 'pass' : 'fail',
    expected: expectedVersion,
    actual,
    detail: ok ? `${actual}` : `期望 ${expectedVersion || '(未指定)'}，实际 ${actual || '(读取失败)'}`,
  };
}

// 校验 bun --version
function checkBunVersion({ bunExe, expected }) {
  if (!existsSync(bunExe)) {
    return { id: 'bun-version', label: 'bun version', status: 'fail', expected, actual: null, detail: `缺少 ${bunExe}` };
  }
  const result = spawnSync(bunExe, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  const actual = result.status === 0 ? String(result.stdout || '').trim().split(/\r?\n/)[0] : null;
  const ok = Boolean(actual) && (!expected || actual === expected);
  return {
    id: 'bun-version',
    label: 'bun version',
    status: ok ? 'pass' : 'fail',
    expected,
    actual,
    detail: ok ? `${actual}` : `期望 ${expected || '(未指定)'}，实际 ${actual || `执行失败(${result.status})`}`,
  };
}

// 校验 worker ready + ping；临时目录内完成，不污染 build/resources
async function checkWorkerHandshake({ bunExe, workerFile, nativeSource, expectedVersion }) {
  if (!existsSync(workerFile)) {
    return { id: 'worker-handshake', label: 'worker handshake', status: 'fail', expected: expectedVersion, actual: null, detail: `缺少 ${workerFile}` };
  }
  if (!existsSync(nativeSource)) {
    return { id: 'worker-handshake', label: 'worker handshake', status: 'fail', expected: expectedVersion, actual: null, detail: `缺少 natives 目录 ${nativeSource}` };
  }
  if (!existsSync(bunExe)) {
    return { id: 'worker-handshake', label: 'worker handshake', status: 'fail', expected: expectedVersion, actual: null, detail: `缺少 bun ${bunExe}` };
  }

  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuan-rollback-drill-'));
  try {
    copyFileSync(workerFile, path.join(tempDir, 'ide-tool-worker.js'));
    cpSync(nativeSource, path.join(tempDir, 'node_modules'), { recursive: true });
    const probe = await spawnWorkerProbe({ bunExe, cwd: tempDir });
    const ok = probe.status === 'pass' && (!expectedVersion || probe.version === expectedVersion);
    return {
      id: 'worker-handshake',
      label: 'worker handshake',
      status: ok ? 'pass' : 'fail',
      expected: expectedVersion,
      actual: probe.version,
      detail: ok ? `ready + ping 通过 (${probe.version || 'unknown'})` : probe.detail,
    };
  } catch (error) {
    return {
      id: 'worker-handshake',
      label: 'worker handshake',
      status: 'fail',
      expected: expectedVersion,
      actual: null,
      detail: `握手准备失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

// 启动 worker，等待 ready 帧并发送 ping
function spawnWorkerProbe({ bunExe, cwd }) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(bunExe, ['--no-env-file', 'ide-tool-worker.js'], {
        cwd,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      resolve({ status: 'fail', version: null, detail: `worker 启动失败: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    let stdoutBuffer = '';
    let stderrBuffer = '';
    let settled = false;
    let readyVersion = null;

    // 结束探测并确保子进程退出后再返回
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // 已退出时忽略
      }
      if (child.exitCode !== null) return resolve(result);
      child.once('exit', () => resolve(result));
      setTimeout(() => resolve(result), 2000);
    };

    const timer = setTimeout(
      () => finish({ status: 'fail', version: readyVersion, detail: `worker 握手超时 (${DEFAULT_HANDSHAKE_TIMEOUT_MS}ms)` }),
      DEFAULT_HANDSHAKE_TIMEOUT_MS,
    );

    // 逐行解析 worker 协议帧
    const handleLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let frame;
      try {
        frame = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (frame.type === 'ready') {
        readyVersion = typeof frame.ideToolVersion === 'string' ? frame.ideToolVersion : null;
        child.stdin.write(`${JSON.stringify({ op: 'ping', id: 1 })}\n`);
      } else if (frame.type === 'ok' && frame.id === 1) {
        finish({ status: 'pass', version: readyVersion, detail: 'ready + ping 通过' });
      } else if (frame.type === 'error') {
        finish({ status: 'fail', version: readyVersion, detail: `worker 返回错误: ${frame.code || ''} ${frame.message || ''}`.trim() });
      }
    };

    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
      let index = stdoutBuffer.indexOf('\n');
      while (index !== -1) {
        handleLine(stdoutBuffer.slice(0, index));
        stdoutBuffer = stdoutBuffer.slice(index + 1);
        index = stdoutBuffer.indexOf('\n');
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrBuffer = `${stderrBuffer}${chunk.toString('utf8')}`.slice(-2000);
    });
    child.on('error', (error) => {
      finish({ status: 'fail', version: readyVersion, detail: `worker 启动失败: ${error.message}` });
    });
    child.on('exit', (code) => {
      finish({
        status: 'fail',
        version: readyVersion,
        detail: `worker 提前退出 (exit ${code})${stderrBuffer ? `: ${stderrBuffer.trim().split(/\r?\n/).pop()}` : ''}`,
      });
    });
  });
}

// 校验 relay /ext WebSocket 探针
async function checkRelayExt({ relayUrl, timeoutMs }) {
  if (!relayUrl) {
    return { id: 'relay-ext', label: 'relay /ext', status: 'skipped', expected: null, actual: null, detail: '未提供 --relay-url，跳过（重启应用后补验）' };
  }
  const probe = await probeRelayWebSocket({ relayUrl, timeoutMs });
  return {
    id: 'relay-ext',
    label: 'relay /ext',
    status: probe.status,
    expected: null,
    actual: probe.version || null,
    detail: probe.detail,
  };
}

// 建立 /ext WebSocket 连接；优先 Node 全局实现，回退 ws 包
async function probeRelayWebSocket({ relayUrl, timeoutMs }) {
  let WebSocketImpl = typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : null;
  if (!WebSocketImpl) {
    try {
      const module = await import('ws');
      WebSocketImpl = module.WebSocket || module.default;
    } catch {
      return { status: 'fail', detail: '运行环境缺少 WebSocket 实现' };
    }
  }
  if (!WebSocketImpl) return { status: 'fail', detail: '运行环境缺少 WebSocket 实现' };

  return new Promise((resolve) => {
    let settled = false;
    let opened = false;
    let version = null;
    let socket;
    try {
      socket = new WebSocketImpl(relayUrl);
    } catch (error) {
      resolve({ status: 'fail', detail: `创建 WebSocket 失败: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }

    let firstFrameTimer = null;

    // 注册事件，兼容浏览器与 ws 包两种 API
    const on = (event, handler) => {
      if (typeof socket.addEventListener === 'function') socket.addEventListener(event, handler);
      else if (typeof socket.on === 'function') socket.on(event, handler);
    };

    // 结束探针并关闭连接
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(firstFrameTimer);
      try {
        socket.close();
      } catch {
        // 已关闭时忽略
      }
      resolve({ ...result, version });
    };

    const timer = setTimeout(
      () => finish({ status: 'fail', detail: opened ? '已连接但版本帧超时' : `连接 /ext 超时 (${timeoutMs}ms)` }),
      timeoutMs,
    );

    on('open', () => {
      opened = true;
      firstFrameTimer = setTimeout(
        () => finish({ status: 'pass', detail: '已连接 /ext（未收到版本帧）' }),
        1500,
      );
    });
    on('message', (event) => {
      const data = event && typeof event === 'object' && 'data' in event ? event.data : event;
      const text = messageToText(data);
      const parsed = parseJsonSafe(text);
      if (parsed) {
        version = pickVersionField(parsed);
      }
      finish({ status: 'pass', detail: version ? `已连接 /ext，版本 ${version}` : '已连接 /ext' });
    });
    on('error', (error) => {
      const reason = error && error.message ? error.message : error && error.type ? error.type : '连接异常';
      finish({ status: 'fail', detail: `连接 /ext 失败: ${reason}` });
    });
    on('close', (event) => {
      if (!opened) finish({ status: 'fail', detail: `连接被拒绝 (code ${event && event.code !== undefined ? event.code : 'unknown'})` });
    });
  });
}

// 将 WebSocket 消息负载转换为文本
function messageToText(data) {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  try {
    return String(data);
  } catch {
    return '';
  }
}

// 安全解析 JSON
function parseJsonSafe(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// 从帧中提取版本字段
function pickVersionField(frame) {
  if (!frame || typeof frame !== 'object') return null;
  for (const key of ['version', 'relayVersion', 'engineVersion', 'extensionVersion']) {
    const value = frame[key];
    if (typeof value === 'string' && parseVersion(value)) return value;
  }
  return null;
}

// 读取 poc 清单中的引擎版本
function readPocEngineVersion(manifestFile) {
  const manifest = readJsonSafe(manifestFile);
  const version = manifest && manifest.dependencies && manifest.dependencies['@oh-my-pi/pi-coding-agent'];
  return parseVersion(version) || null;
}

// 读取文本并去除首尾空白
function readTextSafe(file) {
  if (!existsSync(file)) return null;
  try {
    return readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

// 读取 JSON，失败返回 null
function readJsonSafe(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// 读取备份清单，失败抛 BlockedError
function readManifest(file) {
  const manifest = readJsonSafe(file);
  if (!manifest || typeof manifest !== 'object') {
    throw new BlockedError(`备份清单无法解析: ${file}`);
  }
  return manifest;
}

// 读取备份清单，失败返回 null
function readManifestSafe(file) {
  return readJsonSafe(file);
}

// 写入结果报告并返回路径
function writeResultReport({ context, mode, steps, checkpoints, extra, reportPath }) {
  const { options, layout, backupRoot } = context;
  const targetPath = reportPath || resolveReportPath({ options, backupRoot, layout });
  const overall = overallStatus(steps, checkpoints);
  const payload = {
    schema: 'yuan.rollback-drill.report/1',
    generatedAt: new Date().toISOString(),
    mode: options.verifyOnly ? 'verify-only' : 'apply',
    targetMode: mode,
    appRoot: layout.appRoot,
    platformKey: layout.platformKey,
    backupRoot,
    overall,
    steps,
    checkpoints,
    ...extra,
  };
  mkdirSync(path.dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return targetPath;
}

// 解析报告路径并阻止写入源码目录
function resolveReportPath({ options, backupRoot, layout }) {
  const target = options.report
    ? path.resolve(options.report)
    : path.join(backupRoot || path.join(os.tmpdir(), 'yuan-rollback-drill'), 'reports', `${timestampSlug()}.json`);
  for (const dir of FORBIDDEN_REPORT_DIRS) {
    if (isInside(path.join(layout.appRoot, dir), target)) {
      throw new BlockedError(`报告路径禁止写入 ${dir}/: ${target}`);
    }
  }
  return target;
}

// 汇总整体状态：任一步骤或校验点 fail 即失败
function overallStatus(steps, checkpoints) {
  const blocked = steps.some((step) => step.status === 'fail' || step.status === 'blocked');
  const failed = checkpoints.some((item) => item.status === 'fail');
  return blocked || failed ? 'fail' : 'pass';
}

// 结束后强制退出，避免 WebSocket 关闭握手残留句柄导致进程挂起
function exitWith(code) {
  process.exitCode = code;
  // 留出标准输出刷新时间后强制退出
  setTimeout(() => process.exit(code), 50);
}

// 入口执行并映射退出码
main(process.argv.slice(2))
  .then((code) => {
    exitWith(code);
  })
  .catch((error) => {
    if (error instanceof UsageError) {
      logError(error.message);
      exitWith(EXIT_CODES.usage);
      return;
    }
    if (error instanceof BlockedError) {
      logError(error.message);
      exitWith(EXIT_CODES.blocked);
      return;
    }
    logError(error instanceof Error ? error.stack || error.message : String(error));
    exitWith(EXIT_CODES.error);
  });
