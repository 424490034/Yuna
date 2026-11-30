#!/usr/bin/env node
/**
 * Soak 回归入口：串行运行复用、句柄与渲染缓存用例。
 *
 * 用法：
 *   node scripts/soak/run.mjs
 *   node scripts/soak/run.mjs --rounds=10 --wait-timeout=15000
 *   node scripts/soak/run.mjs --heap-assert
 *   node scripts/soak/run.mjs --timeout=600000 --target=src/main/utils/aiRuntime/ide/lsp
 *
 * 轮次与等待时长通过环境变量下发给用例，默认短轮次便于 CI；总超时到点强制结束进程树。
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Jest 可执行文件 */
const jestBin = path.join(root, 'node_modules', 'jest', 'bin', 'jest.js');

/** 默认 soak 用例清单 */
const DEFAULT_TARGETS = [
  'src/main/utils/aiRuntime/ide/lsp/lspSessionDaemon.soak.test.ts',
  'src/main/utils/aiRuntime/ide/lsp/__tests__/lspSessionReuse.soak.test.ts',
  'src/main/utils/aiRuntime/ide/dap/__tests__/dapSessionManager.soak.test.ts',
  'src/main/utils/aiRuntime/ide/chat/__tests__/asyncJobManagerCore.soak.test.ts',
  'src/renderer/packages/ide/src/features/yuna/utils/__tests__/markdownBlockCache.soak.test.ts',
  'src/renderer/packages/ide/src/features/yuna/utils/__tests__/themeChangeBus.soak.test.ts',
];

/** 默认轮次 */
const DEFAULT_ROUNDS = 3;

/** 默认等待时长（毫秒） */
const DEFAULT_WAIT_TIMEOUT_MS = 8_000;

/** 默认总超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 300_000;

/** 读取正整数参数 */
function readPositiveInt(raw, fallback) {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/** 解析命令行参数 */
function parseArgs(argv) {
  let rounds = DEFAULT_ROUNDS;
  let waitTimeoutMs = DEFAULT_WAIT_TIMEOUT_MS;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let heapAssert = false;
  const targets = [];
  for (const arg of argv) {
    if (arg.startsWith('--rounds=')) {
      rounds = readPositiveInt(arg.slice('--rounds='.length), rounds);
      continue;
    }
    if (arg.startsWith('--wait-timeout=')) {
      waitTimeoutMs = readPositiveInt(arg.slice('--wait-timeout='.length), waitTimeoutMs);
      continue;
    }
    if (arg.startsWith('--timeout=')) {
      timeoutMs = readPositiveInt(arg.slice('--timeout='.length), timeoutMs);
      continue;
    }
    if (arg === '--heap-assert') {
      heapAssert = true;
      continue;
    }
    if (arg.startsWith('--target=')) {
      targets.push(arg.slice('--target='.length));
      continue;
    }
    if (!arg.startsWith('--')) {
      targets.push(arg);
    }
  }
  return { rounds, waitTimeoutMs, timeoutMs, heapAssert, targets };
}

/** 强制结束子进程及其进程树 */
function killTree(child) {
  try {
    child.kill('SIGKILL');
  } catch {
    // info 进程可能已退出
  }
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  }
}

/** 运行一次 Jest soak */
function runSoak(options) {
  return new Promise((resolve) => {
    const targets = options.targets.length > 0 ? options.targets : DEFAULT_TARGETS;
    const env = {
      ...process.env,
      YUNA_SOAK_ROUNDS: String(options.rounds),
      YUNA_SOAK_WAIT_TIMEOUT_MS: String(options.waitTimeoutMs),
      ...(options.heapAssert ? { YUNA_SOAK_HEAP_ASSERT: '1' } : {}),
    };
    const testTimeoutMs = Math.max(30_000, options.rounds * 15_000);
    const args = [
      jestBin,
      ...targets,
      '--runInBand',
      '--detectOpenHandles',
      '--forceExit',
      `--testTimeout=${testTimeoutMs}`,
    ];
    const startedAt = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: root,
      env,
      stdio: 'inherit',
    });
    let timedOut = false;
    const guard = setTimeout(() => {
      timedOut = true;
      console.error(`[soak] 总超时 ${options.timeoutMs}ms，强制结束进程树`);
      killTree(child);
    }, options.timeoutMs);
    child.on('error', (error) => {
      clearTimeout(guard);
      resolve({ code: 1, timedOut, elapsedMs: Date.now() - startedAt, message: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(guard);
      resolve({
        code: typeof code === 'number' ? code : 1,
        timedOut,
        elapsedMs: Date.now() - startedAt,
      });
    });
  });
}

/** 主流程 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  console.log(
    `[soak] 轮次=${options.rounds} 等待=${options.waitTimeoutMs}ms` +
      ` 堆断言=${options.heapAssert ? '开' : '关'} 总超时=${options.timeoutMs}ms`,
  );
  const result = await runSoak(options);
  console.log(`[soak] 结束：code=${result.code} 用时=${(result.elapsedMs / 1000).toFixed(1)}s`);
  if (result.timedOut) {
    process.exit(124);
  }
  process.exit(result.code === 0 ? 0 : 1);
}

await main();
