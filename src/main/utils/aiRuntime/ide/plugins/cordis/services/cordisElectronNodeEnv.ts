/**
 * cordisElectronNodeEnv — Electron 主进程内以 Node 模式拉起子进程的环境变量作用域。
 *
 * 官方子进程抽象（含 PTC worker 与原生 helper）默认以 process.execPath 启动 Node 脚本；
 * 宿主运行在 Electron 主进程时 process.execPath 为 Electron 二进制，需要临时注入
 * ELECTRON_RUN_AS_NODE=1。只包裹同步启动调用，避免长时间污染宿主环境。
 */

/** Electron 主进程内以 node 模式启动子进程的环境变量键 */
const ELECTRON_RUN_AS_NODE_KEY = 'ELECTRON_RUN_AS_NODE';

/** 嵌套作用域计数 */
let electronRunAsNodeDepth = 0;

/** 进入作用域前的环境变量原值（undefined 表示原先不存在） */
let electronRunAsNodePrevious: string | undefined;

/**
 * 在 Electron 主进程内临时开启 node 模式环境变量并执行同步任务
 *
 * @param task 需要以 node 模式启动子进程的同步任务
 * @returns 任务返回值
 */
export function runWithElectronRunAsNodeEnvSync<T>(task: () => T): T {
  const inElectronMain = typeof process.versions?.electron === 'string';
  if (inElectronMain) {
    if (electronRunAsNodeDepth === 0) {
      electronRunAsNodePrevious = process.env[ELECTRON_RUN_AS_NODE_KEY];
      process.env[ELECTRON_RUN_AS_NODE_KEY] = '1';
    }
    electronRunAsNodeDepth += 1;
  }
  try {
    return task();
  } finally {
    if (inElectronMain) {
      electronRunAsNodeDepth -= 1;
      if (electronRunAsNodeDepth === 0) {
        if (electronRunAsNodePrevious === undefined) {
          delete process.env[ELECTRON_RUN_AS_NODE_KEY];
        } else {
          process.env[ELECTRON_RUN_AS_NODE_KEY] = electronRunAsNodePrevious;
        }
        electronRunAsNodePrevious = undefined;
      }
    }
  }
}
