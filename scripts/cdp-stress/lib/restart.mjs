/**
 * 主进程重启原语：killTree → 重新拉起 start:debug:ide → ready-ide.json 重探测（W22）
 * 复用 cdp-e2e/lib 的进程清理与就绪等待逻辑
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { killTree, waitReady, CACHE_DIR } from '../../cdp-e2e/lib.mjs';

/** 启动日志路径（与 start:debug:ide 重定向一致） */
const OUTPUT_LOG = path.resolve('output-debug-ide.txt');

/**
 * 按 start:debug:ide 等价环境变量拉起 IDE 调试实例
 * @returns child 进程句柄
 */
export function launchIdeInstance() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const logFd = fs.openSync(OUTPUT_LOG, 'a');
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      YUNA_DEBUG_CDP_PORT: '9223',
      YUNA_DEBUG_INSPECT_PORT: '9230',
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
    },
    stdio: ['ignore', logFd, logFd],
    detached: false,
  });
  fs.closeSync(logFd);
  return child;
}

/**
 * 终止现有实例并重新拉起，等待就绪
 * @param {number|null} pid 现有实例 pid（ready 文件中的 pid）
 * @returns 新的 ready 描述 { pid, cdpPort, servePort }
 */
export async function restartIde(pid) {
  // info 清残留就绪文件，防 waitReady 读到旧值
  const readyFile = path.join(CACHE_DIR, 'ready-ide.json');
  fs.rmSync(readyFile, { force: true });
  killTree(pid);
  // info 给进程树一点退出时间
  await new Promise((r) => setTimeout(r, 3000));
  const child = launchIdeInstance();
  const ready = await waitReady(child, 180_000);
  return { ready, child };
}

/** 读当前 ready 文件（不存在返回 null） */
export function readReady() {
  const readyFile = path.join(CACHE_DIR, 'ready-ide.json');
  try {
    return JSON.parse(fs.readFileSync(readyFile, 'utf8'));
  } catch {
    return null;
  }
}

export { killTree, waitReady };
