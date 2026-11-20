import type * as Electron from 'electron';
import { createRequire } from 'node:module';

/** 当前模块的同步加载器 */
const loadModule = createRequire(__filename);

/** Electron 运行时可选子集 */
export type ElectronRuntime = Partial<typeof Electron>;

/** Headless 环境共享的空运行时 */
const EMPTY_RUNTIME: ElectronRuntime = {};

/** 运行时缓存，undefined 表示尚未探测 */
let cachedRuntime: ElectronRuntime | undefined;

/**
 * 同步获取 Electron 运行时。
 * 仅在 Electron 进程中按需加载，Headless 纯 Node 进程返回空对象，
 * 避免运行镜像为解析 Electron 依赖而安装桌面运行时。
 * @returns Electron 运行时子集
 */
export const getElectronRuntime = (): ElectronRuntime => {
  if (cachedRuntime) {
    return cachedRuntime;
  }
  if (!process.versions.electron) {
    cachedRuntime = EMPTY_RUNTIME;
    return cachedRuntime;
  }
  try {
    cachedRuntime = loadModule('electron') as ElectronRuntime;
  } catch {
    cachedRuntime = EMPTY_RUNTIME;
  }
  return cachedRuntime;
};
