export type AIKKServiceState = 'running' | 'starting' | 'stopping' | 'stopped' | 'error' | 'unknown';

export interface AIKKServiceDiagnostic {
  /** 服务名称 */
  name: 'openclaw-gateway';
  /** 服务状态 */
  state: AIKKServiceState;
  /** 进程 ID */
  pid: number | null;
  /** 服务端口 */
  port: number | null;
  /** 运行时长 */
  uptime: number | null;
  /** 连接建立时间 */
  connectedAt: number | null;
  /** Gateway 内部是否就绪 */
  gatewayReady: boolean;
  /** 传输层是否连接 */
  transportConnected: boolean;
  /** RPC 路由状态 */
  rpcRouter: 'unknown' | 'ready' | 'blocked';
  /** 最近探测时间 */
  lastProbeAt: number | null;
  /** 最近探测是否成功 */
  lastProbeOk: boolean | null;
  /** 最近探测错误 */
  lastProbeError: string | null;
  /** 最近 RPC 成功时间 */
  lastRpcSuccessAt: number | null;
  /** 最近 RPC 失败时间 */
  lastRpcFailureAt: number | null;
  /** 最近 RPC 失败方法 */
  lastRpcFailureMethod: string | null;
  /** 最近 Socket 关闭时间 */
  lastSocketCloseAt: number | null;
  /** 最近 Socket 关闭状态码 */
  lastSocketCloseCode: number | null;
  /** 服务错误 */
  error: string | null;
}
