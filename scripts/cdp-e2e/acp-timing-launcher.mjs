/** 临时启动器：带 YUNA_ACP_TIMING=1 的 start:debug:ide 等价环境（供 CDP 手动检查） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CACHE_DIR = path.resolve('node_modules/.cache/yuna-debug');
const READY_FILE = path.join(CACHE_DIR, 'ready-ide.json');
const OUT_LOG = path.resolve('output-debug-ide-timing.txt');

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.rmSync(READY_FILE, { force: true });
const launcher = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js'],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      YUNA_DEBUG_CDP_PORT: '9223',
      YUNA_DEBUG_INSPECT_PORT: '9230',
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
      YUNA_ACP_TIMING: '1',
      YUNA_CHAT_LATENCY_TRACE: '1',
      YUNA_CHAT_LATENCY_SAMPLE: '1',
    },
    stdio: ['ignore', fs.openSync(OUT_LOG, 'a'), fs.openSync(OUT_LOG, 'a')],
  },
);
console.log(`launcher pid=${launcher.pid}`);
