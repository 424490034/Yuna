/**
 * cordisWebServerOrigin — cordis 插件 Web 服务器 origin 持有器（主进程）。
 *
 * dsh 插件客户端按「页面 origin + 相对路径」请求插件路由（/dsh-pet-7340、/plugins/...），
 * 而 cordis webServer 独立监听系统分配端口。本模块在 webServer 端口就绪后记录其
 * origin，供 nodeServer 反向代理把页面 origin 的插件路由转发到 webServer。
 */

/** 官方 webServer 服务窄接口（getOrigin 为官方类型面；端口字段按版本线两态） */
interface WebServerLike {
  /** 监听端口（旧版线命名；0/缺失表示未就绪） */
  port?: number;
  /** 监听端口（官方 dsh-host-webserver 当前命名；缺失表示未就绪） */
  listenedPort?: number;
  /** 取本机可达 origin（如 http://127.0.0.1:41234；bind 前抛错） */
  getOrigin: () => string;
}

/** 挂载上下文窄接口（webServer 服务以服务键注册在 ctx） */
interface MountContextLike {
  webServer?: WebServerLike;
}

/** 当前 webServer origin（未就绪为 null） */
let webServerOrigin: string | null = null;

/**
 * 读取当前 webServer origin
 *
 * @returns origin；webServer 未就绪为 null
 */
export function getCordisWebServerOrigin(): string | null {
  return webServerOrigin;
}

/**
 * 写入 webServer origin（测试与就绪回调用）
 *
 * @param value origin；传 null 清除
 */
export function setCordisWebServerOrigin(value: string | null): void {
  webServerOrigin = value;
}

/** 就绪探测次数上限（500ms 间隔 × 20 次 ≈ 10s，覆盖 OS 分配端口的启动窗口） */
const SETTLE_MAX_ATTEMPTS = 20;

/** 单次探测间隔（ms） */
const SETTLE_INTERVAL_MS = 500;

/**
 * 等待 webServer 端口就绪并记录 origin（异步，失败静默保持 null）
 *
 * @param ctx 挂载上下文（含 webServer 服务键）
 */
export async function settleCordisWebServerOrigin(ctx: unknown): Promise<void> {
  const mountCtx = ctx as MountContextLike | null;
  if (!mountCtx || typeof mountCtx !== 'object') {
    return;
  }
  for (let attempt = 0; attempt < SETTLE_MAX_ATTEMPTS; attempt += 1) {
    const server = mountCtx.webServer;
    // info 官方 dsh-host-webserver 用 listenedPort 命名绑定端口；旧版线兼容读 port
    const boundPort = server?.port ?? server?.listenedPort;
    if (
      server &&
      typeof boundPort === 'number' &&
      boundPort > 0 &&
      typeof server.getOrigin === 'function'
    ) {
      try {
        const origin = server.getOrigin();
        if (typeof origin === 'string' && origin.startsWith('http')) {
          webServerOrigin = origin;
          return;
        }
      } catch {
        // info getOrigin 异常视为未就绪，继续下一轮探测
      }
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, SETTLE_INTERVAL_MS);
    });
  }
}
