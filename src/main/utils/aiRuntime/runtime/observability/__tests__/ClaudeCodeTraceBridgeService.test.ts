/**
 * @jest-environment node
 */
// info Trace Bridge 单测：OTLP JSON 经协议适配器解析后回调，启动/停止生命周期
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  ClaudeCodeTraceBridgeService,
} from '../ClaudeCodeTraceBridgeService';
import type { ClaudeCodeOtlpParseResult } from '../ClaudeCodeOtlpAdapter';

describe('ClaudeCodeTraceBridgeService', () => {
  // info 运行中的桥接实例
  let service: ClaudeCodeTraceBridgeService | null = null;

  afterEach(async () => {
    await service?.stop();
    service = null;
  });

  // info 接收 OTLP 请求后使用适配器解析并回调
  it('接收 OTLP traces 并返回解析后的 span', async () => {
    service = new ClaudeCodeTraceBridgeService({
      port: 0,
      requireDeveloperMode: false,
    });
    const received: ClaudeCodeOtlpParseResult[] = [];
    const { port } = await service.start((result) => received.push(result));

    const payload = {
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  traceId: 'a'.repeat(32),
                  spanId: 'b'.repeat(16),
                  name: 'llm.chat',
                  kind: 3,
                  startTimeUnixNano: '1000000',
                  endTimeUnixNano: '2000000',
                },
              ],
            },
          ],
        },
      ],
    };

    const response = await fetch(`http://127.0.0.1:${port}/v1/traces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0].spans[0]).toMatchObject({
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      name: 'llm.chat',
    });
  });

  // info stop 后服务不再运行
  it('stop 后服务停止监听', async () => {
    service = new ClaudeCodeTraceBridgeService({
      port: 0,
      requireDeveloperMode: false,
    });
    await service.start();
    expect(service.isRunning()).toBe(true);

    await service.stop();
    expect(service.isRunning()).toBe(false);
  });
});

describe('ClaudeCodeTraceBridgeService · 本机鉴权', () => {
  it('启用鉴权后校验 Bearer 令牌', async () => {
    const service = new ClaudeCodeTraceBridgeService({
      port: 0,
      requireDeveloperMode: false,
    });
    const token = service.enableAuth();
    const { port } = await service.start();
    const unauthorized = await fetch(`http://127.0.0.1:${port}/v1/traces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(unauthorized.status).toBe(401);
    const authorized = await fetch(`http://127.0.0.1:${port}/v1/traces`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: '{}',
    });
    expect(authorized.status).toBe(200);
    await service.stop();
  });
});
