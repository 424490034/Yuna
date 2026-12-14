// info 扩展宿主（Node 进程）主进程侧通道编排
// info 职责：响应渲染层连接请求，拉起宿主子进程，建一对 MessagePort 分别交给子进程与渲染层
// info 说明：渲染层无 nodeIntegration，无法自行 spawn 子进程，故子进程只能由主进程拉起

import { app, BrowserWindow, ipcMain, MessageChannelMain, utilityProcess } from 'electron';
import type { MessagePortMain } from 'electron';
import fs from 'fs';
import path from 'path';

import { getNodeServePort } from '../../../nodeServer/servePort';

/** info 渲染层请求建立宿主通道的 IPC 通道名 */
const CHANNEL_CONNECT = 'yuna:ext-host-node:connect';

/** info 主进程向渲染层下发 MessagePort 的 IPC 通道名 */
const CHANNEL_PORT = 'yuna:ext-host-node:port';

/** info 子进程就绪信号（宿主 bundle 已注册好父端口监听） */
const READY_SIGNAL = 'ext-host-node:ready-for-port';

/** info 宿主子进程单例 */
let hostChild: Electron.UtilityProcess | null = null;

/** info 子进程是否已就绪（宿主 bundle 已加载并注册监听） */
let hostChildReady = false;

/** info 子进程就绪前暂存的端口（就绪后立即投递） */
let pendingPort: MessagePortMain | null = null;

/** info 构造子进程环境变量：宿主经 MessagePort 与渲染层通信（见 VS Code extensionHostEnv） */
function buildChildEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  env.VSCODE_WILL_SEND_MESSAGE_PORT = '1';
  return env;
}

/** info 结束现有宿主子进程（重连时重建，宿主的端口监听是一次性的） */
function killHostChild(): void {
  if (!hostChild) {
    return;
  }
  const previous = hostChild;
  hostChild = null;
  hostChildReady = false;
  pendingPort = null;
  try {
    previous.kill();
  } catch {
    // info 进程可能已退出，忽略
  }
}

/**
 * info 归一打包态路径：asar 内已解包目录须指向 app.asar.unpacked。
 *
 * info 打包后 app.getAppPath() 为 `.../resources/app.asar`，而该目录已在 asarUnpack 中解包。
 * info 子进程以 `import()`（ESM）加载宿主 bundle，Node 的 ESM 加载器不认 asar 虚拟路径，
 * info 故须把路径指向 app.asar.unpacked 下的真实文件；开发态路径不含 app.asar，原样返回。
 */
function resolveUnpackedAppPath(target: string): string {
  const marker = `${path.sep}app.asar${path.sep}`;
  return target.includes(marker)
    ? target.replace(marker, `${path.sep}app.asar.unpacked${path.sep}`)
    : target;
}

/** info 拉起宿主子进程 */
function spawnHostChild(): Electron.UtilityProcess {
  // info 定位基准用 app.getAppPath() 而非 __dirname：本模块会被打进 dist-electron/main/chunks/ 下的 chunk，
  // info chunk 内 __dirname 指向 chunks 目录，按相对上级解析会错位
  const childPath = resolveUnpackedAppPath(
    path.join(app.getAppPath(), 'dist-electron', 'ext-host-node', 'extHostNodeChild.js'),
  );
  console.log(`[ext-host-node] fork 入口 = ${childPath}，存在 = ${fs.existsSync(childPath)}`);
  // info stdio 继承主进程：子进程 stderr（加载/运行时错误）直接落到 dev 日志，便于排查
  const child = utilityProcess.fork(childPath, [], { stdio: 'inherit', env: buildChildEnv() });

  child.on('message', (message: unknown) => {
    const typed = message as { type?: string; text?: string } | null;
    if (typed?.type === READY_SIGNAL) {
      // info 宿主已注册好父端口监听，此刻投递端口才不会丢
      hostChildReady = true;
      console.log('[ext-host-node] 宿主已就绪，投递端口');
      if (pendingPort) {
        child.postMessage({ type: 'ext-host-node:port' }, [pendingPort]);
        pendingPort = null;
      }
      return;
    }
    if (typed?.text) {
      console.log(typed.text);
    }
  });
  child.on('spawn', () => {
    console.log(`[ext-host-node] 子进程已拉起 pid=${child.pid}`);
  });
  child.on('exit', (code: number) => {
    console.log(`[ext-host-node] 子进程退出 code=${code}`);
    if (hostChild === child) {
      hostChild = null;
      hostChildReady = false;
    }
  });

  hostChild = child;
  return child;
}

/**
 * info 判断来源页面是否为本应用可信表面。
 *
 * info 开发态为 Vite 页面（`http://127.0.0.1:<PORT>`），打包态为 nodeServer 静态托管
 * 的页面（`http://127.0.0.1:<nodeServer 端口>`，历史 file:// 页面继续兼容）。
 * info 其余来源（应用内加载的远程内容等）一律拒绝建立宿主通道。
 */
function isAllowedYunaSurface(frameUrl: string): boolean {
  if (frameUrl.startsWith('file://')) {
    return true;
  }
  try {
    const parsed = new URL(frameUrl);
    if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
      return false;
    }
    // info 开发态 Vite 端口与打包态 nodeServer 端口都是可信表面
    const devPort = String(Number(process.env.PORT) || 3000);
    return parsed.port === devPort || parsed.port === String(getNodeServePort());
  } catch {
    return false;
  }
}

/** info 注册扩展宿主通道 IPC（主进程加载时调用一次） */
export function registerExtHostNodeIpc(): void {
  ipcMain.on(CHANNEL_CONNECT, (event) => {
    // info 加固：先校验来源页面，防止应用内远程内容窗口获取宿主子进程通道
    if (!isAllowedYunaSurface(event.senderFrame?.url ?? '')) {
      return;
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return;
    }
    // info 每次连接都重建子进程：宿主的父端口监听是一次性的（协议建立后不再接受新端口）
    killHostChild();
    const child = spawnHostChild();
    const { port1, port2 } = new MessageChannelMain();
    // info 渲染层端口立即下发（渲染层 preload 有就绪兜底，等端口到达才放行协议）
    win.webContents.postMessage(CHANNEL_PORT, null, [port2]);
    if (hostChildReady) {
      child.postMessage({ type: 'ext-host-node:port' }, [port1]);
    } else {
      // info 子进程尚未就绪：暂存，收到就绪信号后投递
      pendingPort = port1;
    }
  });
}
