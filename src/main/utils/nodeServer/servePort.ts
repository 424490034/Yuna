/**
 * servePort — nodeServer 实际监听端口的进程内单一来源。
 *
 * 页面地址（打包态由 nodeServer 静态托管）与来源校验都需要"当前真实端口"：
 * 启动期端口可能因占用回退到 +1，读持久化配置既可能滞后也可能指向上一轮端口，
 * 因此由 nodeServer 监听成功后写入本模块，其余调用方统一读取。
 *
 * 同时提供监听就绪等待面：打包态 IDE 系列窗口在服务真正 listen 成功后再加载页面，
 * 避免窗口首次加载落在服务就绪之前（表现为错误页且不再重试）。
 */

/** 打包态缺省监听端口（与 nodeServer 启动端口回退链路一致） */
export const DEFAULT_NODE_SERVE_PORT = 14520;

/** 当前监听端口（监听成功后写入；启动前为 undefined） */
let listenPort: number | undefined;

/** 等待监听就绪的解析函数集合 */
const readyWaiters = new Set<(port: number) => void>();

/**
 * 记录实际监听端口（同时放行全部等待方）
 *
 * @param port 已监听端口
 */
export function setNodeServePort(port: number): void {
  listenPort = port;
  for (const resolve of readyWaiters) {
    resolve(port);
  }
  readyWaiters.clear();
}

/**
 * 读取实际监听端口
 *
 * @returns 端口；尚未监听时回落缺省端口
 */
export function getNodeServePort(): number {
  return listenPort ?? DEFAULT_NODE_SERVE_PORT;
}

/**
 * 等待 nodeServer 真正开始监听
 *
 * @returns 实际监听端口；已就绪时立即返回
 */
export function whenNodeServeReady(): Promise<number> {
  if (listenPort !== undefined) {
    return Promise.resolve(listenPort);
  }
  return new Promise<number>((resolve) => {
    readyWaiters.add(resolve);
  });
}
