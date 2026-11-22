import { readFileSync } from 'node:fs';
import net, { type Socket } from 'node:net';
import tls from 'node:tls';
import type { LdapConfig } from '../config';
import { classifyTlsFailure } from '../tlsMaterial';
import {
  BerError,
  encodeApplication,
  encodeBoolean,
  encodeContext,
  encodeEnumerated,
  encodeInteger,
  encodeOctetString,
  encodeSequence,
  decodeChildren,
  decodeElement,
  readInteger,
  readString,
  type BerElement,
} from './ber';

/** LDAP 错误 */
export class LdapError extends Error {
  /** 错误码 */
  readonly code: string;
  /** LDAP 结果码 */
  readonly resultCode: number;

  constructor(code: string, message: string, resultCode = -1) {
    super(message);
    this.name = 'LdapError';
    this.code = code;
    this.resultCode = resultCode;
  }
}

/** LDAP 条目属性 */
export type LdapAttributes = Record<string, string[]>;

/** LDAP 搜索条目 */
export interface LdapEntry {
  /** 条目 DN */
  dn: string;
  /** 属性 */
  attributes: LdapAttributes;
}

/** 搜索请求 */
export interface LdapSearchInput {
  /** 搜索根 */
  base: string;
  /** 过滤器 BER 编码 */
  filter: Buffer;
  /** 返回属性 */
  attributes: string[];
  /** 结果数量限制 */
  sizeLimit?: number;
}

/** LDAP 客户端 */
export interface LdapClient {
  /** 简单绑定 */
  bind(dn: string, password: string): Promise<void>;
  /** 搜索 */
  search(input: LdapSearchInput): Promise<LdapEntry[]>;
  /** 启动 StartTLS */
  startTls(): Promise<void>;
  /** 断开连接 */
  close(): void;
}

/** 创建 LDAP 客户端选项 */
export interface CreateLdapClientOptions {
  /** LDAP 配置 */
  config: LdapConfig;
  /** 套接字工厂，用于测试注入 */
  connect?: () => Socket;
}

/** StartTLS OID */
const START_TLS_OID = '1.3.6.1.4.1.1466.20037';

/** LDAP 结果码映射 */
const RESULT_CODES: Record<number, { code: string; message: string }> = {
  49: { code: 'LDAP_INVALID_CREDENTIALS', message: 'LDAP 凭据无效' },
  32: { code: 'LDAP_NO_SUCH_OBJECT', message: 'LDAP 对象不存在' },
  50: { code: 'LDAP_INSUFFICIENT_ACCESS', message: 'LDAP 权限不足' },
  1: { code: 'LDAP_OPERATIONS_ERROR', message: 'LDAP 操作失败' },
  2: { code: 'LDAP_PROTOCOL_ERROR', message: 'LDAP 协议错误' },
  3: { code: 'LDAP_TIMEOUT', message: 'LDAP 请求超时' },
  4: { code: 'LDAP_SIZE_LIMIT', message: 'LDAP 结果超出限制' },
  11: { code: 'LDAP_ADMIN_LIMIT', message: 'LDAP 管理限制' },
  51: { code: 'LDAP_BUSY', message: 'LDAP 服务繁忙' },
  52: { code: 'LDAP_UNAVAILABLE', message: 'LDAP 服务不可用' },
};

/**
 * 读取 CA 内容
 * @param config LDAP 配置
 * @returns CA 内容
 */
const readCa = (config: LdapConfig): Buffer | string | undefined => {
  if (config.caPem) {
    return config.caPem;
  }
  return config.caFile ? readFileSync(config.caFile) : undefined;
};

/**
 * 构建 TLS 连接选项
 * @param config LDAP 配置
 * @returns TLS 选项
 */
const toTlsOptions = (config: LdapConfig): tls.ConnectionOptions => {
  const ca = readCa(config);
  return {
    rejectUnauthorized: config.tlsVerify,
    ...(ca ? { ca } : {}),
    ...(config.certPem ? { cert: config.certPem } : {}),
    ...(config.keyPem ? { key: config.keyPem } : {}),
    ...(config.keyPassphrase ? { passphrase: config.keyPassphrase } : {}),
  };
};

/**
 * 将 TLS 握手错误转为脱敏 LDAP 错误
 * @param error 原始错误
 * @returns LDAP 错误
 */
const toTlsError = (error: unknown): LdapError => {
  const failure = classifyTlsFailure(error);
  if (failure === 'certificate-chain') {
    return new LdapError('LDAP_TLS_CERT_ERROR', 'LDAP 服务端证书链校验失败');
  }
  if (failure === 'hostname') {
    return new LdapError('LDAP_TLS_HOSTNAME_MISMATCH', 'LDAP 服务端证书域名不匹配');
  }
  if (failure === 'client-certificate') {
    return new LdapError('LDAP_TLS_CLIENT_CERT_ERROR', 'LDAP 客户端证书未通过校验');
  }
  return new LdapError('LDAP_UNAVAILABLE', 'LDAP 服务不可达');
};

/**
 * 将结果码转为错误
 * @param resultCode 结果码
 * @returns LDAP 错误
 */
const toResultError = (resultCode: number): LdapError => {
  const mapped = RESULT_CODES[resultCode] ?? {
    code: 'LDAP_OPERATION_FAILED',
    message: 'LDAP 操作失败',
  };
  return new LdapError(mapped.code, mapped.message, resultCode);
};

/**
 * 读取响应结果码
 * @param buffer 缓冲区
 * @param operation 协议操作元素
 * @returns 结果码
 */
const readResultCode = (buffer: Buffer, operation: BerElement): number => {
  const children = decodeChildren(buffer, operation);
  return children.length > 0 ? readInteger(buffer, children[0]) : -1;
};

/**
 * 解析搜索条目
 * @param buffer 缓冲区
 * @param operation 协议操作元素
 * @returns 搜索条目
 */
const parseSearchEntry = (
  buffer: Buffer,
  operation: BerElement,
): LdapEntry => {
  const children = decodeChildren(buffer, operation);
  const dn = children[0] ? readString(buffer, children[0]) : '';
  const attributes: LdapAttributes = {};
  if (children[1]) {
    for (const attribute of decodeChildren(buffer, children[1])) {
      const parts = decodeChildren(buffer, attribute);
      if (parts.length < 2) {
        continue;
      }
      const name = readString(buffer, parts[0]).toLowerCase();
      const values = decodeChildren(buffer, parts[1]).map((value) =>
        readString(buffer, value),
      );
      attributes[name] = values;
    }
  }
  return { dn, attributes };
};

/**
 * 创建 LDAP 客户端
 * @param options 选项
 * @returns LDAP 客户端
 */
export const createLdapClient = (
  options: CreateLdapClientOptions,
): LdapClient => {
  const config = options.config;
  const parsed = new URL(config.url);
  const secure = parsed.protocol === 'ldaps:';
  const host = parsed.hostname;
  const port = parsed.port
    ? Number(parsed.port)
    : secure
      ? 636
      : 389;

  /** 建立原始连接 */
  const dial = (): Socket => {
    if (options.connect) {
      return options.connect();
    }
    if (secure) {
      return tls.connect({
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        ...toTlsOptions(config),
      });
    }
    return net.connect({ host, port });
  };

  let socket: Socket = dial();
  let buffer = Buffer.alloc(0);
  let nextMessageId = 1;
  let closed = false;
  let lastError: Error | null = null;
  const pending = new Map<
    number,
    {
      handler: (tag: number, operation: BerElement, frame: Buffer) => boolean;
      resolve: () => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  /** 失败全部待处理请求 */
  const failAll = (error: Error): void => {
    lastError = error;
    for (const [id, item] of pending) {
      clearTimeout(item.timer);
      item.reject(error);
      pending.delete(id);
    }
  };

  /** 处理单帧 */
  const handleFrame = (frame: Buffer): void => {
    const message = decodeElement(frame, 0);
    const children = decodeChildren(frame, message);
    if (children.length < 2) {
      return;
    }
    const messageId = readInteger(frame, children[0]);
    const operation = children[1];
    const item = pending.get(messageId);
    if (!item) {
      return;
    }
    let done = false;
    try {
      done = item.handler(operation.tag, operation, frame);
    } catch (error) {
      clearTimeout(item.timer);
      pending.delete(messageId);
      item.reject(
        error instanceof Error ? error : new LdapError('LDAP_PROTOCOL_ERROR', 'LDAP 响应解析失败'),
      );
      return;
    }
    if (done) {
      clearTimeout(item.timer);
      pending.delete(messageId);
      item.resolve();
    }
  };

  /** 消费缓冲区 */
  const consume = (): void => {
    while (buffer.length > 0) {
      let element: BerElement;
      try {
        element = decodeElement(buffer, 0);
      } catch (error) {
        if (error instanceof BerError) {
          return;
        }
        failAll(new LdapError('LDAP_PROTOCOL_ERROR', 'LDAP 响应格式非法'));
        return;
      }
      if (element.end > buffer.length) {
        return;
      }
      const frame = buffer.subarray(0, element.end);
      buffer = buffer.subarray(element.end);
      handleFrame(frame);
    }
  };

  /** 创建请求 */
  const request = (
    operation: Buffer,
    handler: (tag: number, op: BerElement, frame: Buffer) => boolean,
  ): Promise<void> => {
    if (closed) {
      return Promise.reject(
        new LdapError('LDAP_CLOSED', 'LDAP 连接已关闭'),
      );
    }
    if (lastError) {
      return Promise.reject(lastError);
    }
    const messageId = nextMessageId;
    nextMessageId += 1;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(messageId);
        reject(new LdapError('LDAP_TIMEOUT', 'LDAP 请求超时'));
        socket.destroy();
      }, config.timeoutMs);
      timer.unref?.();
      pending.set(messageId, { handler, resolve, reject, timer });
      const message = encodeSequence([
        encodeInteger(messageId),
        operation,
      ]);
      socket.write(message);
    });
  };

  /** 解析绑定响应 */
  const bindHandler =
    () =>
    (tag: number, operation: BerElement, frame: Buffer): boolean => {
      if (tag !== 0x61) {
        return false;
      }
      const resultCode = readResultCode(frame, operation);
      if (resultCode !== 0) {
        throw toResultError(resultCode);
      }
      return true;
    };

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    try {
      consume();
    } catch {
      failAll(new LdapError('LDAP_PROTOCOL_ERROR', 'LDAP 响应解析失败'));
      socket.destroy();
    }
  });
  socket.on('error', (error) => {
    failAll(toTlsError(error));
  });
  socket.on('close', () => {
    closed = true;
    failAll(new LdapError('LDAP_CLOSED', 'LDAP 连接已关闭'));
  });
  socket.setTimeout?.(config.timeoutMs, () => {
    failAll(new LdapError('LDAP_TIMEOUT', 'LDAP 请求超时'));
    socket.destroy();
  });

  return {
    bind(dn: string, password: string): Promise<void> {
      const operation = encodeApplication(
        0,
        Buffer.concat([
          encodeInteger(3),
          encodeOctetString(dn),
          encodeContext(0, Buffer.from(password, 'utf8'), false),
        ]),
      );
      return request(operation, bindHandler());
    },
    search(input: LdapSearchInput): Promise<LdapEntry[]> {
      const entries: LdapEntry[] = [];
      const operation = encodeApplication(
        3,
        Buffer.concat([
          encodeOctetString(input.base),
          encodeEnumerated(2),
          encodeEnumerated(0),
          encodeInteger(input.sizeLimit ?? 2),
          encodeInteger(10),
          encodeBoolean(false),
          input.filter,
          encodeSequence(
            input.attributes.map((attribute) => encodeOctetString(attribute)),
          ),
        ]),
      );
      return new Promise<LdapEntry[]>((resolve, reject) => {
        const done = request(operation, (tag, op, frame) => {
          if (tag === 0x64) {
            entries.push(parseSearchEntry(frame, op));
            return false;
          }
          if (tag === 0x65) {
            const resultCode = readResultCode(frame, op);
            if (resultCode !== 0) {
              throw toResultError(resultCode);
            }
            return true;
          }
          return false;
        });
        done.then(() => resolve(entries), reject);
      });
    },
    startTls(): Promise<void> {
      const operation = encodeApplication(
        23,
        encodeContext(0, Buffer.from(START_TLS_OID, 'utf8'), false),
      );
      return new Promise<void>((resolve, reject) => {
        const done = request(operation, (tag, op, frame) => {
          if (tag !== 0x78) {
            return false;
          }
          const resultCode = readResultCode(frame, op);
          if (resultCode !== 0) {
            throw toResultError(resultCode);
          }
          return true;
        });
        done.then(
          () => {
            socket.removeAllListeners('data');
            const upgraded = tls.connect({
              socket,
              servername: net.isIP(host) ? undefined : host,
              ...toTlsOptions(config),
            });
            socket = upgraded;
            buffer = Buffer.alloc(0);
            upgraded.on('data', (chunk: Buffer) => {
              buffer = Buffer.concat([buffer, chunk]);
              consume();
            });
            upgraded.on('error', (error) => {
              failAll(toTlsError(error));
            });
            upgraded.on('close', () => {
              closed = true;
              failAll(new LdapError('LDAP_CLOSED', 'LDAP 连接已关闭'));
            });
            resolve();
          },
          reject,
        );
      });
    },
    close(): void {
      if (closed) {
        return;
      }
      try {
        socket.write(
          encodeSequence([
            encodeInteger(nextMessageId),
            encodeApplication(2, Buffer.alloc(0), false),
          ]),
        );
      } catch {
        // 忽略关闭写入失败
      }
      closed = true;
      socket.destroy();
    },
  };
};
