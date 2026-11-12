// info Yuna Browser Relay 宿主类型契约：服务句柄、依赖注入、可调参数与实例接口

import type {
  BrowserRelayEnsureResult,
  RelayProbeSnapshot,
} from './browserRelayState';

/** relay 服务句柄（仅依赖 stop） */
export interface BrowserRelayServerHandle {
  /** 停止服务 */
  stop: () => void;
}

/** 宿主外部依赖（便于单测注入） */
export interface BrowserRelayHostDeps {
  /** 探活 relay 端点 */
  probe: () => Promise<RelayProbeSnapshot>;
  /** 启动 relay 服务 */
  start: () => Promise<BrowserRelayServerHandle>;
}

/** 宿主可调参数 */
export interface BrowserRelayHostOptions {
  /** 启动尝试上限（含首次） */
  maxAttempts?: number;
  /** 扩展连接等待窗口（毫秒） */
  connectWaitMs?: number;
  /** 扩展连接轮询间隔（毫秒） */
  pollIntervalMs?: number;
  /** 失败冷却窗口（毫秒） */
  failureCooldownMs?: number;
  /** 当前时间源 */
  now?: () => number;
  /** 等待实现（测试可注入） */
  sleep?: (ms: number) => Promise<void>;
}

/** relay 宿主实例 */
export interface BrowserRelayHost {
  /** 确保 relay 可用（并发单飞） */
  ensure: () => Promise<BrowserRelayEnsureResult>;
  /** 读取最近一次结果（不触发探活） */
  getLastResult: () => BrowserRelayEnsureResult | null;
  /** 清理定时器、单飞与服务句柄 */
  dispose: () => void;
}
