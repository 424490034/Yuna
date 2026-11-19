import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { OidcConfig } from '../config';
import { OidcError } from './discovery';
import { classifyTlsFailure } from '../tlsMaterial';

/** OIDC TLS 选项 */
export interface OidcTlsOptions {
  /** 自定义 CA 证书链 */
  caPem: string;
  /** 客户端证书 */
  clientCertPem: string;
  /** 客户端私钥 */
  clientKeyPem: string;
  /** 客户端私钥口令 */
  clientKeyPassphrase: string;
  /** 是否校验服务端证书 */
  verify: boolean;
}

/**
 * 判断是否需要自定义请求实现
 * @param options TLS 选项或 null
 * @returns 是否需要自定义
 */
export const needsCustomFetch = (options: OidcTlsOptions | null): boolean =>
  Boolean(
    options &&
      (options.caPem ||
        options.clientCertPem ||
        options.clientKeyPem ||
        !options.verify),
  );

/**
 * 从 OIDC 配置提取 TLS 选项
 * @param config OIDC 配置
 * @returns TLS 选项或 null
 */
export const toOidcTlsOptions = (config: OidcConfig): OidcTlsOptions | null => {
  const options: OidcTlsOptions = {
    caPem: config.caPem ?? '',
    clientCertPem: config.clientCertPem ?? '',
    clientKeyPem: config.clientKeyPem ?? '',
    clientKeyPassphrase: config.clientKeyPassphrase ?? '',
    verify: config.tlsVerify ?? true,
  };
  return needsCustomFetch(options) ? options : null;
};

/**
 * 转换请求头
 * @param headers 原始请求头
 * @returns 请求头表
 */
const toHeaderRecord = (
  headers: HeadersInit | undefined,
): Record<string, string> => {
  if (!headers) {
    return {};
  }
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return { ...headers };
};

/**
 * 转换请求体
 * @param body 原始请求体
 * @returns 缓冲区
 */
const toRequestBody = (body: RequestInit['body']): Buffer | undefined => {
  if (body === undefined || body === null) {
    return undefined;
  }
  if (typeof body === 'string') {
    return Buffer.from(body, 'utf8');
  }
  if (body instanceof URLSearchParams) {
    return Buffer.from(body.toString(), 'utf8');
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }
  return undefined;
};

/**
 * 读取请求地址
 * @param input 输入
 * @returns 地址
 */
const readUrl = (input: string | URL | Request): URL => {
  if (typeof input === 'string') {
    return new URL(input);
  }
  if (input instanceof URL) {
    return input;
  }
  return new URL(input.url);
};

/**
 * 映射 TLS 错误
 * @param error 原始错误
 * @returns OIDC 错误
 */
const toOidcError = (error: unknown): OidcError => {
  const failure = classifyTlsFailure(error);
  if (failure === 'certificate-chain') {
    return new OidcError('OIDC_TLS_CERT_ERROR', 'OIDC 服务端证书链校验失败');
  }
  if (failure === 'hostname') {
    return new OidcError('OIDC_TLS_HOSTNAME_MISMATCH', 'OIDC 服务端证书域名不匹配');
  }
  if (failure === 'client-certificate') {
    return new OidcError(
      'OIDC_TLS_CLIENT_CERT_ERROR',
      'OIDC 客户端证书未通过服务端校验',
    );
  }
  return new OidcError('OIDC_NETWORK_ERROR', 'OIDC 服务不可达');
};

/**
 * 创建带自定义 TLS 的 fetch 实现
 * @param options TLS 选项
 * @returns fetch 实现
 */
export const createOidcFetch = (options: OidcTlsOptions): typeof fetch => {
  return async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = readUrl(input);
    const transport = url.protocol === 'https:' ? https : http;
    const body = toRequestBody(init.body);
    const headers = toHeaderRecord(init.headers);
    if (body) {
      headers['content-length'] = String(body.length);
    }
    return new Promise<Response>((resolve, reject) => {
      const request = transport.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port ? Number(url.port) : undefined,
          path: `${url.pathname}${url.search}`,
          method: init.method ?? 'GET',
          headers,
          ...(url.protocol === 'https:'
            ? {
                servername: isIP(url.hostname) ? undefined : url.hostname,
                rejectUnauthorized: options.verify,
                ...(options.caPem ? { ca: options.caPem } : {}),
                ...(options.clientCertPem ? { cert: options.clientCertPem } : {}),
                ...(options.clientKeyPem ? { key: options.clientKeyPem } : {}),
                ...(options.clientKeyPassphrase
                  ? { passphrase: options.clientKeyPassphrase }
                  : {}),
              }
            : {}),
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => {
            const responseHeaders = new Headers();
            for (const [name, value] of Object.entries(response.headers)) {
              if (Array.isArray(value)) {
                for (const item of value) {
                  responseHeaders.append(name, item);
                }
              } else if (value !== undefined) {
                responseHeaders.append(name, String(value));
              }
            }
            resolve(
              new Response(Buffer.concat(chunks), {
                status: response.statusCode ?? 0,
                statusText: response.statusMessage ?? '',
                headers: responseHeaders,
              }),
            );
          });
          response.on('error', (error) => reject(toOidcError(error)));
        },
      );
      request.on('error', (error) => reject(toOidcError(error)));
      const signal = init.signal;
      if (signal) {
        const abort = (): void => {
          request.destroy(new Error('aborted'));
        };
        if (signal.aborted) {
          abort();
        } else {
          signal.addEventListener('abort', abort, { once: true });
        }
      }
      if (body) {
        request.write(body);
      }
      request.end();
    });
  };
};
