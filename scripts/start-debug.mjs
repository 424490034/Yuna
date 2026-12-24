/**
 * 开发调试实例启动器：按模式套用默认环境，允许外部 env 覆盖，再启动 vite。
 *
 * 用途：多 worktree 各自启动独立调试实例时，通过 PORT / YUNA_DEBUG_* 区分端口与 userData，
 * 避免共享 3000 / 9223 / 9230 / userData 导致互相串台。
 *
 * 用法：node scripts/start-debug.mjs <default|ide|extension>
 * 外部可覆盖：PORT、YUNA_DEBUG_CDP_PORT、YUNA_DEBUG_INSPECT_PORT、YUNA_DEBUG_USER_DATA 等。
 */

import { spawn, spawnSync } from 'node:child_process';

/** 模式默认值（外部 env 优先） */
const PRESETS = {
  default: {
    cdp: '9222',
    inspect: '9229',
    userData: 'node_modules/.cache/yuna-debug-userdata',
  },
  ide: {
    cdp: '9223',
    inspect: '9230',
    userData: 'node_modules/.cache/yuna-debug-userdata-ide',
    startup: 'ide',
    prefixDump: 'node_modules/.cache/yuna-prefix-dumps',
  },
  extension: {
    cdp: '9224',
    inspect: '9231',
    userData: 'node_modules/.cache/yuna-e2e-userdata-extension',
    downloadBridge: '1',
  },
};

/** 取模式配置 */
function resolvePreset(mode) {
  return PRESETS[mode] ?? PRESETS.default;
}

/** 仅在未显式设置时套默认值 */
function fillDefault(env, key, value) {
  if (env[key] === undefined || env[key] === '') {
    env[key] = value;
  }
}

const mode = process.argv[2] ?? 'default';
const preset = resolvePreset(mode);
const env = { ...process.env };

// info AI 会话（DSH）会继承 ELECTRON_RUN_AS_NODE=1，electron 以纯 Node 模式启动会直接崩溃
// info （app 模块 undefined）。调试实例必须以正常 Electron 模式运行，这里显式清掉。
delete env.ELECTRON_RUN_AS_NODE;

fillDefault(env, 'YUNA_DEBUG_CDP_PORT', preset.cdp);
fillDefault(env, 'YUNA_DEBUG_INSPECT_PORT', preset.inspect);
fillDefault(env, 'YUNA_DEBUG_USER_DATA', preset.userData);
fillDefault(env, 'YUNA_DEBUG_FORCE_DEV', '1');
if (preset.startup) {
  fillDefault(env, 'YUNA_DEBUG_STARTUP', preset.startup);
}
if (preset.prefixDump) {
  fillDefault(env, 'YUNA_PREFIX_DUMP_DIR', preset.prefixDump);
}
if (preset.downloadBridge) {
  fillDefault(env, 'YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE', preset.downloadBridge);
}

// 开发启动前自动检查 CUA 原生产物，缺失或过期时按需构建；失败仅告警不阻断启动
const prepareResult = spawnSync(
  process.execPath,
  ['scripts/prepare-cua-artifacts.mjs', '--optional'],
  { stdio: 'inherit', env },
);
if (prepareResult.error) {
  console.warn(`start-debug: CUA 原生产物检查未能启动：${prepareResult.error.message}`);
}

// info 开发启动前校验/按需重建 IDE 工具 worker 产物，避免 read/glob 等工具因入口缺失不可用
const workerResult = spawnSync(
  process.execPath,
  ['scripts/prepare-ide-worker-artifacts.mjs'],
  { stdio: 'inherit', env },
);
if (workerResult.error || workerResult.status !== 0) {
  console.error(
    `start-debug: IDE worker 产物准备失败：${workerResult.error?.message ?? `退出码 ${String(workerResult.status)}`}`,
  );
  process.exit(workerResult.status ?? 1);
}

const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
  stdio: 'inherit',
  env,
});
child.on('exit', (code) => process.exit(code ?? 0));
