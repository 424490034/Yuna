// info Browser Relay v2 后台宿主长连接契约：为 daemon 接管原生消息链路预留稳定接口
// info 本文件只定义协议与消息校验，具体实现由后台宿主提供，不在此处做占位实现

/** 后台宿主 relay 链路协议版本 */
export const BROWSER_RELAY_DAEMON_PROTOCOL_VERSION = 1;

/** 宿主链路消息：应用发给后台宿主 */
export type RelayDaemonRequest =
  | { t: 'link'; extensionId: string; protocolVersion: number }
  | { t: 'relay'; line: string }
  | { t: 'unlink'; reason: string };

/** 宿主链路消息：后台宿主发给应用 */
export type RelayDaemonResponse =
  | { t: 'linked'; relayUrl: string }
  | { t: 'unlinked'; reason: string }
  | { t: 'relay'; line: string }
  | { t: 'error'; code: string; message: string };

/** 后台宿主链路句柄 */
export interface BrowserRelayDaemonLink {
  /** 建立链路 */
  connect(extensionId: string): Promise<{ relayUrl: string }>;
  /** 发送一条 relay 消息 */
  send(line: string): void;
  /** 订阅 relay 消息，返回取消函数 */
  onLine(listener: (line: string) => void): () => void;
  /** 订阅链路断开，返回取消函数 */
  onClose(listener: (reason: string) => void): () => void;
  /** 关闭链路 */
  close(): Promise<void>;
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 判断是否为合法宿主请求 */
export function isRelayDaemonRequest(value: unknown): value is RelayDaemonRequest {
  const record = readRecord(value);
  if (!record || typeof record.t !== 'string') {
    return false;
  }
  if (record.t === 'link') {
    return (
      typeof record.extensionId === 'string' &&
      record.extensionId.length > 0 &&
      typeof record.protocolVersion === 'number'
    );
  }
  if (record.t === 'unlink') {
    return typeof record.reason === 'string';
  }
  if (record.t === 'relay') {
    return typeof record.line === 'string';
  }
  return false;
}

/** 判断是否为合法宿主响应 */
export function isRelayDaemonResponse(value: unknown): value is RelayDaemonResponse {
  const record = readRecord(value);
  if (!record || typeof record.t !== 'string') {
    return false;
  }
  if (record.t === 'linked') {
    return typeof record.relayUrl === 'string' && record.relayUrl.length > 0;
  }
  if (record.t === 'relay') {
    return typeof record.line === 'string';
  }
  if (record.t === 'unlinked') {
    return typeof record.reason === 'string';
  }
  if (record.t === 'error') {
    return typeof record.code === 'string' && typeof record.message === 'string';
  }
  return false;
}
