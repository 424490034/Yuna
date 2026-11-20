// info MCP OAuth 类型定义
// info 复用 @modelcontextprotocol/sdk 的共享类型

import type { OAuthTokens, OAuthClientInformation } from '@modelcontextprotocol/sdk/shared/auth.js';
import type EventEmitter from 'events';

// info 授权资源线索（来自 WWW-Authenticate challenge，用于 RFC 9728 刷新复现）
export interface OAuthAuthResourceHint {
  // info 保护资源元数据地址
  resourceMetadataUrl?: string;
  // info challenge 声明的 scope
  scope?: string;
}

// info OAuth 持久化数据结构
export interface OAuthStorageData {
  // info 客户端信息
  clientInfo?: OAuthClientInformation;
  // info token 信息
  tokens?: OAuthTokens;
  // info PKCE code verifier
  codeVerifier?: string;
  // info 授权资源线索
  authResourceHint?: OAuthAuthResourceHint;
  // info 最后更新时间
  lastUpdated: number;
}

// info OAuth 存储接口
export interface IOAuthStorage {
  getClientInformation(): Promise<OAuthClientInformation | undefined>;
  saveClientInformation(info: OAuthClientInformation | undefined): Promise<void>;
  getTokens(): Promise<OAuthTokens | undefined>;
  saveTokens(tokens: OAuthTokens | undefined): Promise<void>;
  getCodeVerifier(): Promise<string>;
  saveCodeVerifier(codeVerifier: string): Promise<void>;
  getAuthResourceHint(): Promise<OAuthAuthResourceHint | undefined>;
  saveAuthResourceHint(hint: OAuthAuthResourceHint | undefined): Promise<void>;
  clear(): Promise<void>;
}

// info OAuth 回调服务器选项
export interface OAuthCallbackServerOptions {
  // info 监听端口(0 = 随机)
  port: number;
  // info 回调路径
  path: string;
  // info 事件发射器
  events: EventEmitter;
}

