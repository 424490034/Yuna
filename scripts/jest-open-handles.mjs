#!/usr/bin/env node
/**
 * Jest 打开句柄与 act 警告诊断
 *
 * 用法：
 *   node scripts/jest-open-handles.mjs
 *   node scripts/jest-open-handles.mjs --timeout=120000
 *   node scripts/jest-open-handles.mjs --group=async-ui
 *   node scripts/jest-open-handles.mjs src/main/utils/aiRuntime/ide/lsp
 *
 * 口径：
 * - 选中批次逐组以 --runInBand --detectOpenHandles --forceExit 运行；
 * - 每组带超时守护，超时后强制结束，避免诊断命令卡住；
 * - 仅输出批次汇总、句柄类型与 act 警告计数，不展开完整日志。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Jest 可执行入口 */
const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');

/** 默认单组超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 240_000;

/** 已知句柄类型，用于汇总 */
const HANDLE_TYPES = [
  'MESSAGEPORT',
  'TIMERWRAP',
  'TCPSERVERWRAP',
  'TCPSOCKETWRAP',
  'FSEVENTWRAP',
  'FSREQPROMISE',
  'IMMEDIATE',
  'PROMISE',
  'STDIO',
  'STDIN',
  'STDOUT',
  'STDERR',
  'PROCESSWRAP',
  'PIPEWRAP',
  'ChildProcess',
  'Worker',
];

/** 默认诊断分组 */
const GROUPS = [
  {
    name: 'perf',
    targets: [],
    jestArgs: ['--config', 'jest.perf.config.cjs'],
  },
  {
    name: 'soak',
    targets: [
      'src/main/utils/aiRuntime/ide/lsp/lspSessionDaemon.soak.test.ts',
      'src/main/utils/aiRuntime/ide/lsp/__tests__/lspSessionReuse.soak.test.ts',
      'src/main/utils/aiRuntime/ide/dap/__tests__/dapSessionManager.soak.test.ts',
      'src/main/utils/aiRuntime/ide/chat/__tests__/asyncJobManagerCore.soak.test.ts',
      'src/renderer/packages/ide/src/features/yuna/utils/__tests__/markdownBlockCache.soak.test.ts',
      'src/renderer/packages/ide/src/features/yuna/utils/__tests__/themeChangeBus.soak.test.ts',
    ],
    jestArgs: [],
  },
  {
    name: 'lsp-dap',
    targets: [
      'src/main/utils/aiRuntime/ide/lsp',
      'src/main/utils/aiRuntime/ide/dap/__tests__',
      'src/main/utils/aiRuntime/testing/__tests__/fakeDapAdapter.test.ts',
      'src/main/utils/aiRuntime/ide/__tests__/lspDapAcceptance.test.ts',
      'src/main/utils/aiRuntime/ide/__tests__/lspPullWatcherAcceptance.test.ts',
    ],
    jestArgs: [],
  },
  {
    name: 'session-watchers',
    targets: [
      'src/main/utils/aiRuntime/ide/session/__tests__/sessionMaintenanceHost.test.ts',
      'src/main/utils/aiRuntime/ide/session/__tests__/sessionIdleMaintenanceHost.test.ts',
      'src/main/utils/aiRuntime/ide/session/__tests__/sessionMaintenanceQueue.test.ts',
      'src/main/utils/aiRuntime/ide/session/__tests__/sessionTranscriptIndexMaintenance.test.ts',
      'src/main/utils/nodeServer/server/ideAsync/__tests__/workspaceFsWatcher.test.ts',
      'src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useWorkspaceFileWatcher.test.tsx',
    ],
    jestArgs: [],
  },
  {
    name: 'async-ui',
    targets: [
      'src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useFileOperations.diskReconcile.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useFileOperations.readonlyGlobs.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/askFormDialog.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/gateCardsInterrupted.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/toolApprovalScopeSession.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/components/settings/__tests__/SettingsDiagnosticsPanel.test.tsx',
      'src/renderer/packages/ide/src/features/yuna/hooks/__tests__/usePerfWatchdogDiagnostics.test.ts',
    ],
    jestArgs: [],
  },
];

/** 去掉 ANSI 颜色码 */
function stripAnsi(text) {
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

/** 解析单组输出 */
function parseOutput(output) {
  /** 去掉颜色码后的纯文本 */
  const text = stripAnsi(output);
  /** 套件统计行 */
  const suites = text.match(/Test Suites:\s*(.+)/);
  /** 用例统计行 */
  const tests = text.match(/Tests:\s*(.+)/);
  /** act 警告数 */
  const actWarnings = (text.match(/not wrapped in act/g) ?? []).length;
  /** 检测到的句柄类型 */
  const handles = new Set();
  if (text.includes('Jest has detected the following')) {
    for (const type of HANDLE_TYPES) {
      if (new RegExp(`\\b${type}\\b`).test(text)) {
        handles.add(type);
      }
    }
  }
  return {
    suites: suites ? suites[1].trim() : 'n/a',
    tests: tests ? tests[1].trim() : 'n/a',
    actWarnings,
    handles: Array.from(handles),
  };
}

/** 运行单组 Jest */
function runGroup(group, timeoutMs) {
  return new Promise((resolve) => {
    /** 组参数 */
    const args = [jestBin, ...group.targets, ...group.jestArgs, '--runInBand', '--detectOpenHandles', '--forceExit'];
    /** 开始时间 */
    const startedAt = Date.now();
    /** 子进程输出缓冲 */
    let output = '';
    /** 是否已超时 */
    let timedOut = false;
    /** 子进程 */
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    /** 超时守护：先常规结束，必要时强杀进程树 */
    const guard = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* 进程已退出忽略 */
      }
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      }
    }, timeoutMs);
    child.on('error', () => {
      clearTimeout(guard);
      resolve({ name: group.name, exitCode: 1, timedOut, output, elapsedMs: Date.now() - startedAt });
    });
    child.on('close', (code) => {
      clearTimeout(guard);
      resolve({
        name: group.name,
        exitCode: typeof code === 'number' ? code : 1,
        timedOut,
        output,
        elapsedMs: Date.now() - startedAt,
      });
    });
  });
}

/** 解析命令行参数 */
function parseArgs(argv) {
  /** 超时毫秒 */
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  /** 指定分组 */
  let groupFilter = null;
  /** 指定目标覆盖默认分组 */
  const targets = [];
  for (const arg of argv) {
    if (arg.startsWith('--timeout=')) {
      const parsed = Number(arg.slice('--timeout='.length));
      if (Number.isFinite(parsed) && parsed > 0) {
        timeoutMs = parsed;
      }
      continue;
    }
    if (arg.startsWith('--group=')) {
      groupFilter = arg.slice('--group='.length);
      continue;
    }
    if (!arg.startsWith('--')) {
      targets.push(arg);
    }
  }
  return { timeoutMs, groupFilter, targets };
}

/** 主流程 */
async function main() {
  /** 命令行选项 */
  const { timeoutMs, groupFilter, targets } = parseArgs(process.argv.slice(2));
  /** 待运行分组 */
  const groups =
    targets.length > 0
      ? [{ name: 'custom', targets, jestArgs: [] }]
      : GROUPS.filter((group) => !groupFilter || group.name === groupFilter);

  if (groups.length === 0) {
    console.error(`[handles] 未匹配分组：${groupFilter ?? '(空)'}`);
    process.exit(1);
  }

  /** 全部分组结果 */
  const results = [];
  for (const group of groups) {
    console.log(`[handles] 运行 ${group.name} ...`);
    const result = await runGroup(group, timeoutMs);
    results.push({ ...result, summary: parseOutput(result.output) });
  }

  /** 汇总句柄类型 */
  const allHandles = new Set();
  /** 汇总 act 警告 */
  let actWarnings = 0;
  /** 是否存在失败 */
  let hasFailure = false;

  console.log('');
  for (const result of results) {
    console.log(`=== ${result.name} ===`);
    console.log(`套件: ${result.summary.suites}`);
    console.log(`用例: ${result.summary.tests}`);
    console.log(
      `句柄: ${result.summary.handles.length > 0 ? result.summary.handles.join(', ') : '未检测到'}`,
    );
    console.log(`act 警告: ${result.summary.actWarnings}`);
    console.log(
      `退出: ${result.timedOut ? '超时强制结束' : `code=${result.exitCode}`} (${(result.elapsedMs / 1000).toFixed(1)}s)`,
    );
    for (const handle of result.summary.handles) {
      allHandles.add(handle);
    }
    actWarnings += result.summary.actWarnings;
    if (result.timedOut || result.exitCode !== 0) {
      hasFailure = true;
    }
  }

  console.log('');
  console.log('=== 汇总 ===');
  console.log(`句柄总数: ${allHandles.size}${allHandles.size > 0 ? ` (${Array.from(allHandles).join(', ')})` : ''}`);
  console.log(`act 警告总数: ${actWarnings}`);
  console.log(`结论: ${hasFailure ? '存在失败或超时' : '全部通过'}`);

  if (hasFailure || allHandles.size > 0) {
    process.exit(1);
  }
}

await main();
