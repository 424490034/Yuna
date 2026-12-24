/**
 * 手机访问：手机通过 WebSocket 连到本机（Tailscale / 局域网地址），用配对码验证；只应答白名单通道。
 */

// 协议版本
export const PHONE_PROTOCOL = 1;
// WebSocket 路径
export const PHONE_PATH = '/local-llm';
// 默认端口
export const PHONE_DEFAULT_PORT = 7421;
// 配对链接 scheme
export const PHONE_LINK_SCHEME = 'localllm';

// 手机 → 电脑
export type PhoneToComputer =
  | { t: 'hello'; token: string; device: string; protocol: number }
  | { t: 'invoke'; id: string; channel: string; args: unknown[] };

// 电脑 → 手机
export type ComputerToPhone =
  | { t: 'welcome'; protocol: number; version: string; name: string }
  | { t: 'result'; id: string; ok: true; value: unknown }
  | { t: 'result'; id: string; ok: false; error: string }
  | { t: 'event'; channel: string; payload: unknown }
  | { t: 'denied'; reason: string };

// 已连接的客户端
export interface PhoneClient {
  id: string;
  device: string;
  address: string;
  connectedAt: number;
}

// 服务状态
export interface PhoneStatus {
  enabled: boolean;
  // off = 未监听；starting = 启动中；error = 启动失败
  state: 'off' | 'starting' | 'on' | 'error';
  port: number;
  // 监听到的地址
  addresses: string[];
  clients: PhoneClient[];
  error?: string;
}

// 配对信息（链接 + 手输要素）
export interface PhonePairing {
  url: string;
  host: string;
  port: number;
  token: string;
}

// 手机可调用的通道
export const PHONE_INVOKE_CHANNELS = [
  'app:ping',
  'models:list',
  'writing:list',
  'writing:state',
  'writing:save-scene',
  'adventure:list',
  'prompts:list',
  'prompts:save',
  'prompts:delete',
] as const;
export type PhoneInvokeChannel = (typeof PHONE_INVOKE_CHANNELS)[number];

// 允许推送的事件通道
export const PHONE_EVENTS = new Set<string>(['writing:job', 'adventure:job', 'dataset:item']);

// 拼接配对链接
export function pairingUrl(host: string, port: number, token: string): string {
  return `${PHONE_LINK_SCHEME}://pair?host=${encodeURIComponent(host)}&port=${port}&token=${encodeURIComponent(token)}`;
}
