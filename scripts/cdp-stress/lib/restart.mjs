/**
 * 主进程重启原语：killTree → 重新拉起 start:debug:ide → ready-ide.json 重探测（W22）
 * 复用 cdp-e2e/lib 的进程清理与就绪等待逻辑
 */
import { execFileSync, execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { killTree, waitReady, CACHE_DIR } from '../../cdp-e2e/lib.mjs';

/** 启动日志路径（与 start:debug:ide 重定向一致） */
const OUTPUT_LOG = path.resolve('output-debug-ide.txt');

/** 探测端口是否可绑定（Windows 幽灵 socket 可能占位，需换端口） */
function probePort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '127.0.0.1');
  });
}

/** 找出监听指定端口的 PID（netstat 解析；取不到返回空数组） */
function pidsListeningOn(port) {
  try {
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8', windowsHide: true });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes('LISTENING')) {
        continue;
      }
      const cols = line.trim().split(/\s+/);
      const local = cols[1] ?? '';
      const pid = Number(cols[cols.length - 1]);
      if (local.endsWith(`:${port}`) && Number.isInteger(pid) && pid > 0) {
        pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

/** 等待端口释放（可重新绑定即视为释放） */
async function waitPortReleased(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probePort(port)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

/** 清理占用 CDP/serve 端口的残留进程（多次重启后旧实例可能仍持有 13114） */
function killPortHolders(ports, exceptPid) {
  const victims = new Set();
  for (const port of ports) {
    if (!port) {
      continue;
    }
    for (const pid of pidsListeningOn(port)) {
      if (pid !== exceptPid) {
        victims.add(pid);
      }
    }
  }
  for (const pid of victims) {
    killTree(pid);
  }
}

/**
 * 清理本仓库遗留的 electron/vite 进程。
 * 重启链路只杀 ready 记录的进程树时，多次重启会累积游离 renderer 并占用端口/内存。
 */
function killStaleRepoProcesses() {
  if (process.platform !== 'win32') {
    return;
  }
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        [
          "$self=$PID;",
          "Get-CimInstance Win32_Process -Filter \"Name='electron.exe' OR Name='node.exe'\" |",
          "Where-Object { $_.ProcessId -ne $self -and (",
          "($_.Name -eq 'electron.exe' -and $_.ExecutablePath -like '*yuan-platform*') -or",
          "($_.Name -eq 'node.exe' -and $_.CommandLine -like '*vite*bin*vite.js*' -and $_.CommandLine -like '*yuan-platform*')",
          ") } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch {} }",
        ].join(' '),
      ],
      { encoding: 'utf8', timeout: 30_000, windowsHide: true },
    );
    return out;
  } catch {
    return '';
  }
}

/** 挑一对空闲端口（CDP + inspect），规避 Windows 幽灵端口 */
async function pickPorts() {
  for (let i = 0; i < 60; i += 1) {
    const base = 9900 + Math.floor(Math.random() * 90);
    const inspect = base + 1;
    if ((await probePort(base)) && (await probePort(inspect))) {
      return { cdp: base, inspect };
    }
  }
  throw new Error('未找到空闲端口对');
}

/**
 * 按 start:debug:ide 等价环境变量拉起 IDE 调试实例（自动选空闲端口）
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
 * 按 start:debug:ide 等价环境变量拉起 IDE 调试实例（异步选空闲端口后启动）
 * @returns Promise<child 进程句柄>
 */
export async function launchIdeInstanceAutoPort() {
  const { cdp, inspect } = await pickPorts();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const logFd = fs.openSync(OUTPUT_LOG, 'a');
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      YUNA_DEBUG_CDP_PORT: String(cdp),
      YUNA_DEBUG_INSPECT_PORT: String(inspect),
      YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
      YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
      YUNA_DEBUG_STARTUP: 'ide',
    },
    stdio: ['ignore', logFd, logFd],
    detached: false,
  });
  fs.closeSync(logFd);
  return { child, cdpPort: cdp, inspectPort: inspect };
}

/**
 * 终止现有实例并重新拉起，等待就绪（自动换端口，避免 Windows 幽灵端口把重启卡死）
 * @param {number|null} pid 现有实例 pid（ready 文件中的 pid）
 * @returns 新的 ready 描述 { pid, cdpPort, servePort }
 */
/** CDP 端口是否可用（用于软重启的 down/up 判定） */
async function cdpAlive(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(1000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** 等待 CDP 端口先断开再恢复（软重启成功判据） */
async function waitCdpDownUp(port, downTimeoutMs, upTimeoutMs) {
  const downDeadline = Date.now() + downTimeoutMs;
  let down = false;
  while (Date.now() < downDeadline) {
    if (!(await cdpAlive(port))) {
      down = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  if (!down) {
    return false;
  }
  const upDeadline = Date.now() + upTimeoutMs;
  while (Date.now() < upDeadline) {
    if (await cdpAlive(port)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

export async function restartIde(pid) {
  // info 读取旧 ready（清文件前取端口，用于清理残留监听进程）
  const readyFile = path.join(CACHE_DIR, 'ready-ide.json');
  const oldReady = readReady();
  // info 软重启（仅 STRESS_SOFT_RESTART=1 开启）：只杀 electron 保留 vite 热进程；
  // info 当前 vite 开发服务器未配置 electron 自动拉起，默认走全量重启兜底
  if (process.env.STRESS_SOFT_RESTART === '1' && oldReady?.cdpPort) {
    const electronPids = pidsListeningOn(oldReady.cdpPort).filter((item) => item !== process.pid);
    if (electronPids.length > 0) {
      for (const electronPid of electronPids) {
        killTree(electronPid);
      }
      if (await waitCdpDownUp(oldReady.cdpPort, 5_000, 20_000)) {
        const fresh = readReady();
        return {
          ready: fresh?.cdpPort ? fresh : { ...oldReady, startedAt: new Date().toISOString() },
          child: null,
          soft: true,
        };
      }
      console.warn('[stress] 软重启未在窗口内恢复，回退全量重启');
    }
  }
  fs.rmSync(readyFile, { force: true });
  killTree(pid);
  // info 多次重启后旧实例可能仍持有 CDP/serve 端口：一并清理并等待释放
  killPortHolders([oldReady?.cdpPort, oldReady?.servePort, 13114], pid);
  // info 清掉本仓库游离 electron/vite（仅杀 ready 进程树时会跨轮累积并抢占端口）
  killStaleRepoProcesses();
  await new Promise((r) => setTimeout(r, 3000));
  await Promise.all([
    oldReady?.cdpPort ? waitPortReleased(oldReady.cdpPort, 30_000) : Promise.resolve(true),
    oldReady?.servePort ? waitPortReleased(oldReady.servePort, 30_000) : Promise.resolve(true),
    waitPortReleased(13114, 30_000),
  ]);
  const { child, cdpPort, inspectPort } = await launchIdeInstanceAutoPort();
  const ready = await waitReady(child, 180_000);
  // info 以真实启动端口覆盖 ready（waitReady 返回值缺端口时用本次选定值）
  return {
    ready: {
      ...ready,
      cdpPort: ready?.cdpPort ?? cdpPort,
      inspectPort: ready?.inspectPort ?? inspectPort,
      pid: ready?.pid ?? child.pid,
    },
    child,
  };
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
