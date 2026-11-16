/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { createApp } from '../app';
import { loadServerConfig } from '../config';
import {
  assertPublicBindingSafe,
  redactSensitiveText,
  securityHeaders,
} from '../middleware/security';
import { createFakeCore, createFakeHistory, request, startHarness } from './helpers/serverHarness';

/** 认证头 */
const AUTH = { authorization: 'Bearer secret-token' };

/**
 * 执行安全头中间件
 * @param input 请求特征
 * @returns 响应头表
 */
const collectHeaders = (input: {
  secure: boolean;
  originalUrl: string;
}): Map<string, string> => {
  const headers = new Map<string, string>();
  const res = {
    setHeader: (name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
    },
  } as unknown as Response;
  const req = {
    secure: input.secure,
    originalUrl: input.originalUrl,
  } as unknown as Request;
  const next = jest.fn() as NextFunction;
  securityHeaders(req, res, next);
  expect(next).toHaveBeenCalled();
  return headers;
};

describe('安全响应头', () => {
  it('补齐权限策略与跨源隔离头，API 禁止缓存', () => {
    const headers = collectHeaders({ secure: false, originalUrl: '/api/tasks' });
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('permissions-policy')).toContain('camera=()');
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(headers.get('content-security-policy')).toContain(
      "object-src 'none'",
    );
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('strict-transport-security')).toBeUndefined();
  });

  it('仅在 TLS 请求下返回 HSTS', () => {
    const headers = collectHeaders({ secure: true, originalUrl: '/api/tasks' });
    expect(headers.get('strict-transport-security')).toContain(
      'max-age=31536000',
    );
  });

  it('非 API 静态资源不强制 no-store', () => {
    const headers = collectHeaders({ secure: false, originalUrl: '/' });
    expect(headers.get('cache-control')).toBeUndefined();
  });
});

describe('公开绑定安全约束', () => {
  it('非回环地址缺少 TLS 与可信代理时拒绝', () => {
    expect(() =>
      assertPublicBindingSafe({
        host: '0.0.0.0',
        tlsEnabled: false,
        trustProxy: false,
        nasMode: false,
        allowInsecure: false,
      }),
    ).toThrow(/TLS/);
  });

  it('TLS、可信代理或显式明文开关可放行', () => {
    const base = {
      host: '0.0.0.0',
      nasMode: false,
      allowInsecure: false,
    };
    expect(() =>
      assertPublicBindingSafe({ ...base, tlsEnabled: true, trustProxy: false }),
    ).not.toThrow();
    expect(() =>
      assertPublicBindingSafe({
        ...base,
        tlsEnabled: false,
        trustProxy: 'loopback',
      }),
    ).not.toThrow();
    expect(() =>
      assertPublicBindingSafe({
        ...base,
        tlsEnabled: false,
        trustProxy: false,
        allowInsecure: true,
      }),
    ).not.toThrow();
  });

  it('回环绑定与 NAS 网关模式豁免', () => {
    expect(() =>
      assertPublicBindingSafe({
        host: '127.0.0.1',
        tlsEnabled: false,
        trustProxy: false,
        nasMode: false,
        allowInsecure: false,
      }),
    ).not.toThrow();
    expect(() =>
      assertPublicBindingSafe({
        host: '0.0.0.0',
        tlsEnabled: false,
        trustProxy: false,
        nasMode: true,
        allowInsecure: false,
      }),
    ).not.toThrow();
  });

  it('应用装配阶段拒绝不安全的公开绑定', () => {
    const tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-binding-'));
    try {
      const config = loadServerConfig({
        env: {
          YUNA_DATA_DIR: tempDir,
          YUNA_SERVER_HOST: '0.0.0.0',
          YUNA_AUTH_TOKEN: 'secret-token',
        },
        cwd: tempDir,
      });
      const fake = createFakeCore();
      expect(() =>
        createApp({
          config,
          core: fake.core,
          history: createFakeHistory().history,
        }),
      ).toThrow(/YUNA_TRUST_PROXY/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('信任代理配置后可完成应用装配', () => {
    const tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-binding-'));
    try {
      const config = loadServerConfig({
        env: {
          YUNA_DATA_DIR: tempDir,
          YUNA_SERVER_HOST: '0.0.0.0',
          YUNA_AUTH_TOKEN: 'secret-token',
          YUNA_TRUST_PROXY: 'loopback',
        },
        cwd: tempDir,
      });
      const fake = createFakeCore();
      expect(() =>
        createApp({
          config,
          core: fake.core,
          history: createFakeHistory().history,
        }),
      ).not.toThrow();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('敏感信息脱敏', () => {
  it('日志文本中的令牌被替换', () => {
    const redacted = redactSensitiveText(
      'Bearer abc.def token=secret yuna_session=cookie-value',
    );
    expect(redacted).not.toContain('abc.def');
    expect(redacted).not.toContain('secret');
    expect(redacted).not.toContain('cookie-value');
    const header = redactSensitiveText(
      'authorization: Basic dXNlcjpwYXNz proxy-authorization: Bearer xyz',
    );
    expect(header).not.toContain('dXNlcjpwYXNz');
    expect(header).not.toContain('xyz');
  });

  it('未知异常不把内部信息返回给客户端', async () => {
    const harness = await startHarness();
    harness.addTasks.mockRejectedValueOnce(new Error('Bearer secret-token'));
    try {
      const response = await request(harness.port, '/api/tasks', {
        method: 'POST',
        headers: AUTH,
        body: { uris: ['https://example.com/file.zip'] },
      });
      expect(response.status).toBe(500);
      expect(
        (response.body?.error as { message?: string } | undefined)?.message,
      ).toBe('服务器内部错误');
      expect(JSON.stringify(response.body)).not.toContain('secret-token');
    } finally {
      await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    }
  });
});
