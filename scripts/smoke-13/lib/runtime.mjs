// 13 步升级冒烟：调试实例启动、就绪探测、CDP 连接与进程/端口清理
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  READY_FILE,
  connectCdp,
  enableConsole,
  killTree,
  sleep,
  waitPortFree,
} from '../../cdp-e2e/lib.mjs';

/** 冒烟缓存与证据目录 */
export const OUT_DIR = path.resolve('node_modules/.cache/smoke-13');

/** 独立用户数据目录，避免污染日常配置 */
const USER_DATA_DIR = 'node_modules/.cache/smoke-13-userdata';

/** 冒烟专用端口组 */
export const PORTS = Object.freeze({
  dev: 3013,
  cdp: 9226,
  inspect: 9233,
});

/** 启动日志路径 */
export const LAUNCH_LOG = path.join(OUT_DIR, 'vite.log');

/**
 * 启动与 start:debug:ide 等价的调试实例
 * @param {{ports?: {dev: number, cdp: number, inspect: number}, outDir?: string}} [options] 参数
 */
export async function launchIde(options = {}) {
  // 端口组
  const ports = options.ports ?? PORTS;
  // 输出目录
  const outDir = options.outDir ?? OUT_DIR;
  fs.mkdirSync(outDir, { recursive: true });
  // 确认开发端口与 CDP 端口可用
  await waitPortFree(ports.dev, 60_000);
  await waitPortFree(ports.cdp, 15_000);
  fs.rmSync(READY_FILE, { force: true });
  // 启动日志句柄
  const logFd = fs.openSync(LAUNCH_LOG, 'a');
  // 维特进程
  const child = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--port', String(ports.dev), '--strictPort'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(ports.dev),
        YUNA_DEBUG_CDP_PORT: String(ports.cdp),
        YUNA_DEBUG_INSPECT_PORT: String(ports.inspect),
        YUNA_DEBUG_USER_DATA: USER_DATA_DIR,
        YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
        YUNA_DEBUG_STARTUP: 'ide',
        YUNA_DEBUG_FORCE_DEV: '1',
      },
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    },
  );
  return child;
}

/**
 * 等待 ready-ide.json 并校验进程存活
 * @param {import('node:child_process').ChildProcess} child 调试实例
 * @param {number} [timeoutMs] 超时
 */
export async function waitReady(child, timeoutMs = 180_000) {
  // 截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (typeof child.exitCode === 'number' || child.signalCode) {
      throw new Error(`IDE 进程提前退出，code=${child.exitCode ?? child.signalCode}`);
    }
    if (fs.existsSync(READY_FILE)) {
      try {
        // 就绪信息
        const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
        if (typeof ready.cdpPort === 'number' && typeof ready.servePort === 'number') {
          return ready;
        }
      } catch {
        // 文件写入中，继续轮询
      }
    }
    await sleep(500);
  }
  throw new Error('等待 ready-ide.json 超时');
}

/**
 * 连接 IDE 页面 CDP 并启用控制台采集
 * @param {number} port CDP 端口
 */
export async function connectIde(port) {
  // CDP 会话
  const cdp = await connectCdp(port);
  await enableConsole(cdp).catch(() => undefined);
  return cdp;
}

/** 进程是否已退出 */
export function isProcessExited(child) {
  return !child || typeof child.exitCode === 'number' || !!child.signalCode;
}

/**
 * 等待进程退出
 * @param {import('node:child_process').ChildProcess} child 进程
 * @param {number} timeoutMs 超时
 */
export async function waitProcessExit(child, timeoutMs) {
  // 截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isProcessExited(child)) {
      return true;
    }
    await sleep(300);
  }
  return isProcessExited(child);
}

/**
 * 等待端口释放
 * @param {number} port 端口
 * @param {number} timeoutMs 超时
 */
export async function waitPortReleased(port, timeoutMs = 20_000) {
  try {
    await waitPortFree(port, timeoutMs);
    return true;
  } catch {
    return false;
  }
}

/**
 * 清理调试实例、CDP 与端口
 * @param {{cdp?: object, launcher?: import('node:child_process').ChildProcess, ports?: {dev: number, cdp: number}}} options 运行态
 */
export async function stopRuntime(options) {
  // 端口组
  const ports = options.ports ?? PORTS;
  try {
    options.cdp?.ws?.close?.();
  } catch {
    // 忽略关闭失败
  }
  if (options.launcher?.pid) {
    killTree(options.launcher.pid);
  }
  await sleep(1_200);
  // 开发端口释放结果
  const devReleased = await waitPortReleased(ports.dev, 20_000);
  // CDP 端口释放结果
  const cdpReleased = await waitPortReleased(ports.cdp, 20_000);
  return { ok: devReleased && cdpReleased, devReleased, cdpReleased };
}
