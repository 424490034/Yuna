// src/main/utils/nodeServer/server/channels/qq/onebot/OneBotWsServer.ts
// info OneBot v11 反向 WS 服务端：本地监听 / token 校验 / 动作回包匹配 / 端口占用退避重试

import * as wsModule from 'ws';
import type { WebSocketServer } from 'ws';
import type { WebSocket as WsWebSocket } from 'ws';
import {
  buildActionPayload,
  isActionResponse,
  isEventFrame,
  parseWsFrame,
  type OneBotEventFrame,
} from './onebotProtocol';

// info ws 模块的 WebSocketServer 构造器（jest ES namespace 下需运行时取值）
const WebSocketServerCtor = wsModule.WebSocketServer as unknown as typeof WebSocketServer;
// info ws 模块的 WebSocket 客户端构造器（CJS 直出 / ES namespace 双形态兼容）
const WebSocketCtor = (wsModule.default ?? wsModule) as unknown as typeof WsWebSocket;
// info ws WebSocket 实例类型（区别于 DOM 全局 WebSocket）
type WsClient = WsWebSocket;

// info 服务端构造选项
export interface OneBotWsServerOptions {
  // info 监听端口（0 = 自动分配，仅测试用）
  port: number;
  // info accessToken（Bearer 校验，缺省不校验）
  accessToken?: string;
  // info 事件帧回调（心跳已过滤）
  onEvent: (frame: OneBotEventFrame) => void;
  // info 日志钩子（缺省 console）
  logger?: (level: 'info' | 'warn' | 'error', message: string) => void;
  // info 端口占用重试基础延迟（毫秒）
  reconnectBaseDelayMs?: number;
}

// info 服务端实例能力
export interface OneBotWsServerInstance {
  // info 启动监听
  start(): Promise<void>;
  // info 停止并断开全部客户端
  stop(): Promise<void>;
  // info 发送动作并等待回包
  sendAction(action: string, params: Record<string, unknown>): Promise<unknown>;
  // info 是否有协议端在线
  isClientConnected(): boolean;
  // info 实际绑定端口（start 后有效）
  readonly boundPort: number;
}

// info 端口占用重试次数
const PORT_RETRY_MAX = 5;
// info 动作回包超时（毫秒）
const ACTION_TIMEOUT_MS = 10_000;
// info token 校验失败关闭码
const CLOSE_CODE_UNAUTHORIZED = 4001;

// info 创建反向 WS 服务端
export function createOneBotWsServer(options: OneBotWsServerOptions): OneBotWsServerInstance {
  // info 日志钩子（缺省 console 输出）
  const log = options.logger ?? ((level, message) => console[level](`[OneBotWsServer] ${message}`));
  // info 端口占用重试基础延迟
  const baseDelay = options.reconnectBaseDelayMs ?? 1000;
  // info WS 服务端实例
  let wss: WebSocketServer | null = null;
  // info 是否正在监听
  let listening = false;
  // info 实际绑定端口
  let boundPort = 0;
  // info 是否已永久停止（阻止重试继续）
  let stopped = false;
  // info 当前协议端连接（单连接托管，新连接顶替旧连接）
  let client: WsClient | null = null;
  // info echo 自增序号
  let echoSeq = 0;
  // info 挂起动作回包表（echo -> resolve/reject/超时定时器）
  const pendingActions = new Map<string, {
    resolve: (data: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  // info 清理全部挂起动作
  function rejectAllPending(reason: string): void {
    for (const [, entry] of pendingActions) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pendingActions.clear();
  }

  // info 处理客户端单帧文本
  function handleFrame(raw: unknown): void {
    const frame = parseWsFrame(String(raw));
    if (!frame) {
      log('warn', '收到无效 JSON 帧');
      return;
    }
    // info 动作回包：echo 匹配挂起项并结算
    if (isActionResponse(frame)) {
      const echo = frame.echo ?? '';
      const entry = pendingActions.get(echo);
      if (!entry) {
        return;
      }
      pendingActions.delete(echo);
      clearTimeout(entry.timer);
      if (frame.retcode === 0) {
        entry.resolve(frame.data);
      } else {
        entry.reject(new Error(`动作执行失败 retcode=${frame.retcode}`));
      }
      return;
    }
    if (isEventFrame(frame)) {
      // info 心跳元事件不向业务层投递
      if (frame.post_type === 'meta_event' && frame.meta_event_type === 'heartbeat') {
        return;
      }
      options.onEvent(frame);
    }
  }

  // info 摘除当前客户端（断开/顶替时）
  function detachClient(reason: string): void {
    rejectAllPending(reason);
    client = null;
  }

  // info 带退避地绑定端口
  async function bindWithRetry(attempt: number): Promise<void> {
    if (stopped) {
      throw new Error('服务端已停止');
    }
    try {
      await listenOnce();
    } catch (error) {
      // info 仅端口占用才退避重试；非法端口等错误立即失败，避免长时间阻塞
      const code = (error as { code?: string } | undefined)?.code;
      if (code !== 'EADDRINUSE') {
        throw error;
      }
      if (attempt >= PORT_RETRY_MAX) {
        throw new Error(`端口 ${options.port} 监听失败（已重试 ${PORT_RETRY_MAX} 次）: ${String(error)}`);
      }
      // info 指数退避延迟
      const delay = baseDelay * 2 ** attempt;
      log('warn', `端口占用，${delay}ms 后重试（第 ${attempt + 1} 次）`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      await bindWithRetry(attempt + 1);
    }
  }

  // info 单次监听尝试
  function listenOnce(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = new WebSocketServerCtor({ host: '127.0.0.1', port: options.port });
      // info 监听失败回调（端口占用等）
      const onError = (error: Error): void => {
        server.close();
        reject(error);
      };
      server.once('error', onError);
      // info 持久错误日志监听（listening 后 onError 移除，防止 error 事件变 uncaught）
      server.on('error', (error) => {
        log('error', `WS 服务端运行期错误: ${String(error)}`);
      });
      server.once('listening', () => {
        server.off('error', onError);
        // info stop 已介入时立即放弃监听，不赋运行态、不产生孤儿端口
        if (stopped) {
          server.close();
          reject(new Error('服务端已停止'));
          return;
        }
        wss = server;
        boundPort = (server.address() as { port: number }).port;
        listening = true;
        log('info', `反向 WS 服务端已监听 127.0.0.1:${boundPort}`);
        resolve();
      });
      server.on('connection', (socket, request) => {
        // info token 握手校验（OneBot v11 标准 Bearer 头）
        if (options.accessToken) {
          const header = request.headers.authorization ?? '';
          if (header !== `Bearer ${options.accessToken}`) {
            // info 4001 拒绝 socket 挂 error 监听，防关闭握手期协议违规帧 uncaught
            socket.on('error', () => {
              log('warn', '被拒绝连接的 socket 发生错误');
            });
            socket.close(CLOSE_CODE_UNAUTHORIZED, 'accessToken 校验失败');
            return;
          }
        }
        // info 单连接托管：新连接顶替旧连接，旧挂起动作立即以顶替原因失败
        if (client && client.readyState === WebSocketCtor.OPEN) {
          log('warn', '新协议端接入，顶替旧连接');
          rejectAllPending('协议端被新连接顶替');
          client.close(4000, '被新连接顶替');
        }
        client = socket;
        socket.on('message', handleFrame);
        socket.on('close', () => {
          if (client === socket) {
            detachClient('协议端连接已断开');
          }
        });
        socket.on('error', () => {
          if (client === socket) {
            detachClient('协议端连接异常');
          }
        });
        log('info', '协议端已接入');
      });
    });
  }

  return {
    // info 启动监听（含端口占用退避重试，重复 start 直接拒绝）
    async start(): Promise<void> {
      if (listening) {
        throw new Error('服务端已在监听中，不可重复启动');
      }
      stopped = false;
      await bindWithRetry(0);
    },
    // info 停止并断开全部客户端
    async stop(): Promise<void> {
      stopped = true;
      listening = false;
      rejectAllPending('服务端已停止');
      if (client) {
        client.close();
        client = null;
      }
      if (wss) {
        await new Promise<void>((resolve) => {
          wss?.close(() => resolve());
        });
        wss = null;
      }
    },
    // info 发送动作并等待回包（echo 匹配 / 10s 超时 / 未连接直接失败）
    async sendAction(action: string, params: Record<string, unknown>): Promise<unknown> {
      if (!client || client.readyState !== WebSocketCtor.OPEN) {
        throw new Error('协议端未连接');
      }
      echoSeq += 1;
      const echo = `ob-${echoSeq}`;
      const payload = buildActionPayload(action, params, echo);
      return new Promise((resolve, reject) => {
        // info 回包超时定时器
        const timer = setTimeout(() => {
          pendingActions.delete(echo);
          reject(new Error(`动作 ${action} 响应超时`));
        }, ACTION_TIMEOUT_MS);
        pendingActions.set(echo, { resolve, reject, timer });
        client?.send(payload, (error) => {
          if (error) {
            clearTimeout(timer);
            pendingActions.delete(echo);
            reject(new Error(`动作帧发送失败: ${String(error)}`));
          }
        });
      });
    },
    // info 是否有协议端在线
    isClientConnected(): boolean {
      return client !== null && client.readyState === WebSocketCtor.OPEN;
    },
    // info 实际绑定端口（start 后有效）
    get boundPort(): number {
      return boundPort;
    },
  };
}
