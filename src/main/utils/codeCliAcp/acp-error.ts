// info ACP 错误分类：把底层错误（JSON-RPC code / data / 文本）归一为 AcpErrorKind
// info 会话未找到优先从 data 结构化提取（对象或 JSON 字符串的值前缀 "Session not found: "），message 前缀兜底
// info 分类结果驱动终态驱逐（session_not_found 清 sid / 模型错误清 model）与 UI 文案

import type { AcpErrorKind } from '../../../shared/types/codeCliAcp';

// info 归一后的错误信息
export interface AcpErrorInfo {
  // info 归一分类
  kind: AcpErrorKind;
  // info 面向用户的简短说明
  message: string;
  // info 是否可重试（可重试错误保留会话重建机会）
  retryable: boolean;
  // info 原始 JSON-RPC 错误码（存在时保留）
  code?: number;
  // info 原始 data（存在时保留，供深度判定）
  data?: unknown;
}

// info 待分类的底层错误输入
export interface AcpErrorInput {
  // info JSON-RPC 错误码
  code?: number;
  // info 错误消息
  message?: string;
  // info 错误 data
  data?: unknown;
  // info 发起请求的方法名（session/load 参与会话未找到判定）
  context?: string;
}

// info 会话未找到前缀（data 值或 message 以此开头视为携带陈旧 sid）
const SESSION_NOT_FOUND_PREFIX = 'Session not found: ';

// info 归一 data 为对象（对象原样；JSON 字符串解析；其余返回 null）
function toDataObject(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  if (typeof data === 'string') {
    try {
      const parsed: unknown = JSON.parse(data);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // info 非 JSON 字符串：不可解析
    }
  }
  return null;
}

// info 从 data 各字符串值中提取会话未找到的 sid（不依赖固定键名）
function extractSessionNotFound(data: unknown): string | null {
  const obj = toDataObject(data);
  if (!obj) {
    return null;
  }
  for (const value of Object.values(obj)) {
    if (typeof value === 'string' && value.startsWith(SESSION_NOT_FOUND_PREFIX)) {
      const sid = value.slice(SESSION_NOT_FOUND_PREFIX.length).trim();
      if (sid) {
        return sid;
      }
    }
  }
  return null;
}

// info 综合 data 与 message 判定会话未找到并返回 sid（data 优先，message 前缀兜底）
function findSessionNotFound(data: unknown, message: string): string | null {
  const fromData = extractSessionNotFound(data);
  if (fromData) {
    return fromData;
  }
  if (message.startsWith(SESSION_NOT_FOUND_PREFIX)) {
    const sid = message.slice(SESSION_NOT_FOUND_PREFIX.length).trim();
    if (sid) {
      return sid;
    }
  }
  return null;
}

// info 从 data 提取资源未找到的 uri
function extractResourceNotFound(data: unknown): string | null {
  const obj = toDataObject(data);
  const uri = obj?.uri;
  return typeof uri === 'string' ? uri : null;
}

// info 是否为 session/load 方法
function isSessionLoadMethod(context?: string): boolean {
  return context === 'session/load';
}

// info 构造会话未找到结果
function sessionNotFound(base: { code?: number; data?: unknown }, message: string): AcpErrorInfo {
  return { ...base, kind: 'session_not_found', retryable: false, message: message || 'CLI 会话已失效' };
}

// info 启动阶段失败分类：spawn ENOENT/命令不存在归 not_installed，认证归 auth_required，超时归 timeout
// info 启动错误常为 Node spawn 文本（无 JSON-RPC code），需在进入会话前给出可操作分类
export function classifyAcpStartFailure(
  error: unknown,
  context?: { cliId?: string; adapterBin?: string },
): AcpErrorInfo {
  const message = error instanceof Error ? error.message : String(error);
  const target = context?.adapterBin || context?.cliId || 'CLI';
  // info 可执行文件缺失（Windows 的 not recognized 与 POSIX 的 command not found 同归）
  if (/ENOENT|not recognized|command not found|no such file/i.test(message)) {
    return {
      kind: 'not_installed',
      retryable: true,
      message: `${target} 未安装或安装不完整：${message}`,
    };
  }
  // info 认证失败（部分 CLI 直接在 spawn/握手阶段返回）
  if (/auth|authentication|unauthorized|401/i.test(message)) {
    return { kind: 'auth_required', retryable: false, message };
  }
  // info 超时（握手/启动窗口）
  if (/timeout|timed out/i.test(message)) {
    return { kind: 'timeout', retryable: true, message };
  }
  return classifyAcpError({ message });
}

// info 归一分类底层错误
export function classifyAcpError(input: AcpErrorInput): AcpErrorInfo {
  const code = input.code;
  const message = input.message ?? '';
  const base = { code, data: input.data } as const;

  // info 认证：-32000
  if (code === -32000) {
    return { ...base, kind: 'auth_required', retryable: false, message: message || '需要认证' };
  }
  // info 解析错误：-32700
  if (code === -32700) {
    return { ...base, kind: 'protocol_parse_error', retryable: false, message: message || '协议解析错误' };
  }
  // info 非法请求：-32600
  if (code === -32600) {
    return { ...base, kind: 'invalid_request', retryable: false, message: message || '请求非法' };
  }
  // info 资源未找到：-32002（先判会话未找到，再判 session/load 回退，最后资源未找到）
  if (code === -32002) {
    if (findSessionNotFound(input.data, message)) {
      return sessionNotFound(base, message);
    }
    if (extractResourceNotFound(input.data) === null && isSessionLoadMethod(input.context)) {
      return sessionNotFound(base, message);
    }
    return { ...base, kind: 'resource_not_found', retryable: false, message: message || '资源未找到' };
  }
  // info 方法未找到：-32601
  if (code === -32601) {
    return { ...base, kind: 'method_not_found', retryable: false, message: message || '方法未实现' };
  }
  // info 参数非法：-32602（先判会话未找到）
  if (code === -32602) {
    if (findSessionNotFound(input.data, message)) {
      return sessionNotFound(base, message);
    }
    return { ...base, kind: 'invalid_params', retryable: false, message: message || '参数无效' };
  }
  // info 内部错误：-32603（先判会话未找到）
  if (code === -32603) {
    if (findSessionNotFound(input.data, message)) {
      return sessionNotFound(base, message);
    }
    return { ...base, kind: 'agent_internal', retryable: true, message: message || 'Agent 内部错误' };
  }
  // info 其他码：-32001 视为会话未找到；其次 data/message 命中会话未找到
  if (code === -32001 || findSessionNotFound(input.data, message)) {
    return sessionNotFound(base, message);
  }
  // info 无 code 且文本命中超时：timeout（stderr 摘要等场景）
  if (code === undefined && /timeout|timed out/i.test(message)) {
    return { ...base, kind: 'timeout', retryable: true, message: message || '连接超时' };
  }
  // info 未识别
  return { ...base, kind: 'unknown', retryable: true, message: message || '未知错误' };
}
