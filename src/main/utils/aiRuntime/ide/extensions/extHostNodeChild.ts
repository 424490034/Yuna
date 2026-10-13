// info 扩展宿主（Node 进程）子进程引导入口（由主进程以 Electron utilityProcess 拉起）
// info 职责：加载已编译的 VS Code Node 扩展宿主 bundle，并在其注册好父端口监听后通知主进程投递 MessagePort
// info 说明：宿主体量较大（含 VS Code 扩展宿主全量依赖），加载完成后再收端口可避免端口消息早于监听注册而丢失
// info 诊断：utilityProcess 的 stdio 继承在 Windows 上不落 dev 日志，故此处把宿主控制台输出与异常
// info 一并经父端口回传，避免宿主静默退出时无从定位

import path from 'path';
import { pathToFileURL } from 'url';

import { startParentWatchdog } from '../../../subprocess/parentWatchdog';

/** info utilityProcess 子进程可见的父端口（Electron 注入，标准 Node process 上无此字段） */
interface ExtHostParentPort {
  postMessage(message: unknown): void;
  on?(event: 'message', listener: (messageEvent: { ports?: unknown[] }) => void): void;
}

/** info 从 process 上取 Electron utilityProcess 注入的父端口 */
const parentPort = (process as unknown as { parentPort?: ExtHostParentPort }).parentPort;

/** info 宿主 bundle 与本入口同目录（均由构建产出到 dist-electron/ext-host-node） */
const bundlePath = path.join(__dirname, 'extHostNodeMain.mjs');

/** info 经父端口回传日志（utilityProcess 的 stdio 继承在部分平台不落日志，改走消息通道） */
function report(text: string): void {
  try {
    parentPort?.postMessage({ type: 'log', text: `[ext-host-node] ${text}` });
  } catch {
    // info 父端口不可用时放弃回传，避免掩盖原始问题
  }
}

report(`子进程引导启动，待加载宿主 bundle：${bundlePath}`);
report(`父端口存在 = ${Boolean(parentPort)}，监听能力 = ${typeof parentPort?.on === 'function'}`);

// info 父进程看门狗：主进程崩溃/被强杀时本宿主子进程自退，避免残留孤儿进程长期占用资源
startParentWatchdog();

// info 回传宿主控制台输出与未捕获异常：宿主在初始化前退出时不写日志，只能靠这里定位
const nativeLog = console.log.bind(console);
const nativeError = console.error.bind(console);
console.log = (...args: unknown[]): void => {
  report(`stdout: ${args.map((a) => String(a)).join(' ')}`);
  nativeLog(...args);
};
console.error = (...args: unknown[]): void => {
  report(`stderr: ${args.map((a) => String(a)).join(' ')}`);
  nativeError(...args);
};
process.on('uncaughtException', (error: unknown) => {
  report(`未捕获异常：${String((error as Error)?.stack ?? error)}`);
});
process.on('unhandledRejection', (reason: unknown) => {
  report(`未处理拒绝：${String((reason as Error)?.stack ?? reason)}`);
});
// info 观测父端口投递：宿主收到 MessagePort 后才可能与 workbench 建立 RPC
parentPort?.on?.('message', (messageEvent) => {
  report(`子进程收到父端口消息，携带端口数 = ${messageEvent?.ports?.length ?? 0}`);
});

// info 加载宿主 bundle：其顶层会同步注册 parentPort 的 message 监听（收端口）
void import(pathToFileURL(bundlePath).href)
  .then(() => {
    // info 监听已就绪，通知主进程可以投递 MessagePort
    parentPort?.postMessage({ type: 'ext-host-node:ready-for-port' });
    report('宿主 bundle 已加载，已通知主进程投递端口');
  })
  .catch((error: unknown) => {
    // info 加载失败：明确报错，避免宿主静默不可用
    report(`宿主 bundle 加载失败：${String(error)}`);
  });
