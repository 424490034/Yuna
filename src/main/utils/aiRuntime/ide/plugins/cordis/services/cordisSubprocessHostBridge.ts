/**
 * cordisSubprocessHostBridge — 官方子进程服务的宿主兼容桥。
 *
 * 职责：捕获官方 SubprocessRuntime 实例并包装同步 spawn，
 * 让 Electron 主进程内以 process.execPath 启动的 Node runner/worker 取得
 * ELECTRON_RUN_AS_NODE=1，同时避免长期污染宿主进程环境。
 */
import { runWithElectronRunAsNodeEnvSync } from './cordisElectronNodeEnv';

/** 已包装的服务实例（防止重复包装） */
let wrappedServices = new WeakSet<object>();

/**
 * 判定值是否为普通记录
 *
 * @param value 待判定值
 * @returns 是否为非数组对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 包装官方 SubprocessRuntime 实例的 spawn（幂等）
 *
 * @param service 官方 SubprocessRuntime 实例
 * @returns 是否完成包装
 */
export function wrapOfficialSubprocessService(service: unknown): boolean {
  if (!isRecord(service) || wrappedServices.has(service)) {
    return false;
  }
  if (typeof service.spawn !== 'function') {
    return false;
  }
  wrappedServices.add(service);
  const rawService = service;
  const originalSpawn = service.spawn as (this: unknown, spec: unknown) => unknown;

  /**
   * 在 Electron node 模式环境变量作用域内同步启动子进程
   *
   * @param _this 调用时 shadow 对象（忽略，固定绑定原服务实例）
   * @param spec 子进程启动规格
   * @returns 子进程句柄
   */
  function wrappedSpawn(this: unknown, spec: unknown): unknown {
    void this;
    return runWithElectronRunAsNodeEnvSync(() => originalSpawn.call(rawService, spec));
  }

  service.spawn = wrappedSpawn;
  return true;
}

/**
 * 在根 Context 上监听官方 subprocess 服务出现并包装
 *
 * @param ctx 根 Context
 * @returns 取消监听函数
 */
export function installOfficialSubprocessCompat(ctx: unknown): () => void {
  if (!isRecord(ctx) || typeof ctx.on !== 'function') {
    return () => undefined;
  }
  const on = ctx.on as (
    event: string,
    listener: (name: unknown, value: unknown) => void,
    options?: { global?: boolean },
  ) => unknown;
  const off = on.call(
    ctx,
    'internal/service',
    (name: unknown, value: unknown) => {
      if (name === 'subprocess' && value !== undefined) {
        wrapOfficialSubprocessService(value);
      }
    },
    { global: true },
  );
  return typeof off === 'function' ? (off as () => void) : () => undefined;
}

/** 仅测试用：清空已包装标记（不影响已存在实例） */
export function resetOfficialSubprocessCompatForTest(): void {
  wrappedServices = new WeakSet<object>();
}
