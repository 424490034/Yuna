/**
 * @jest-environment-options {"customExportConditions": ["node"]}
 */

// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/OneBotWsServer.test.ts
// info OneBot 反向 WS 服务端集成测试：真实 ws 客户端接入 / token 校验 / 动作回包 / 端口占用重试

import WebSocket from 'ws';
import { createOneBotWsServer, type OneBotWsServerInstance } from '../OneBotWsServer';
import type { OneBotEventFrame } from '../onebotProtocol';

// info 测试用空闲端口由服务端自动选取（port=0）
describe('OneBotWsServer', () => {
  let server: OneBotWsServerInstance;
  let port: number;

  afterEach(async () => {
    if (server) {
      await server.stop();
    }
  });

  it('start 后接受无 token 客户端接入并投递事件帧', async () => {
    const events: OneBotEventFrame[] = [];
    server = createOneBotWsServer({
      port: 0,
      onEvent: (frame) => events.push(frame),
    });
    await server.start();
    // info port=0 时真实端口从 server 内部暴露
    port = (server as unknown as { boundPort: number }).boundPort;
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
    });
    client.send(JSON.stringify({
      post_type: 'message',
      message_type: 'private',
      message_id: 7,
      user_id: 111,
      message: [{ type: 'text', data: { text: 'hi' } }],
      time: 1,
    }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(events).toHaveLength(1);
    expect(events[0].message_id).toBe(7);
    client.close();
  });

  it('心跳元事件不投递', async () => {
    const events: OneBotEventFrame[] = [];
    server = createOneBotWsServer({ port: 0, onEvent: (frame) => events.push(frame) });
    await server.start();
    port = (server as unknown as { boundPort: number }).boundPort;
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => client.once('open', resolve));
    client.send(JSON.stringify({ post_type: 'meta_event', meta_event_type: 'heartbeat', time: 1 }));
    client.send(JSON.stringify({ post_type: 'message', message_type: 'private', message_id: 8, user_id: 1, message: [], time: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(events).toHaveLength(1);
    client.close();
  });

  it('配置 token 后无 Authorization 头被 close(4001) 拒绝', async () => {
    server = createOneBotWsServer({ port: 0, accessToken: 'secret', onEvent: () => undefined });
    await server.start();
    port = (server as unknown as { boundPort: number }).boundPort;
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    const closeInfo = await new Promise<{ code: number }>((resolve) => {
      client.once('close', (code) => resolve({ code }));
    });
    expect(closeInfo.code).toBe(4001);
  });

  it('配置 token 后携带 Bearer 头接入成功', async () => {
    const events: OneBotEventFrame[] = [];
    server = createOneBotWsServer({ port: 0, accessToken: 'secret', onEvent: (frame) => events.push(frame) });
    await server.start();
    port = (server as unknown as { boundPort: number }).boundPort;
    const client = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Authorization: 'Bearer secret' } });
    await new Promise((resolve, reject) => {
      client.once('open', resolve);
      client.once('error', reject);
      client.once('close', () => reject(new Error('被拒绝')));
    });
    client.send(JSON.stringify({ post_type: 'message', message_type: 'private', message_id: 9, user_id: 1, message: [], time: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(events).toHaveLength(1);
    client.close();
  });

  it('sendAction 发送帧并在回包 echo 匹配时 resolve', async () => {
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    port = (server as unknown as { boundPort: number }).boundPort;
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => client.once('open', resolve));
    // info 客户端扮协议端：收到 action 帧回 echo 对应回包
    client.once('message', (raw) => {
      const frame = JSON.parse(String(raw));
      client.send(JSON.stringify({ status: 'ok', retcode: 0, data: { message_id: 42 }, echo: frame.echo }));
    });
    const result = (await server.sendAction('send_private_msg', { user_id: 1, message: [] })) as { message_id: number };
    expect(result.message_id).toBe(42);
    client.close();
  });

  it('无客户端连接时 sendAction 立即 reject', async () => {
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    await expect(server.sendAction('send_private_msg', {})).rejects.toThrow();
  });

  it('stop 后再次 start 可用（重启）', async () => {
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    await server.stop();
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    expect(server.isClientConnected()).toBe(false);
    await server.stop();
  });

  it('listening 前调用 stop，监听完成后不产生孤儿端口且可重新 start', async () => {
    const logger = jest.fn();
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined, logger });
    // info 不等待 start 完成，制造 stop 与 in-flight start 竞态
    const starting = server.start();
    await server.stop();
    // info 被中止的 start 以「已停止」拒绝，且未赋任何运行态
    await expect(starting).rejects.toThrow('已停止');
    // info 停止后重新 start 应正常可用（无孤儿端口占用）
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    expect(server.isClientConnected()).toBe(false);
    expect(server.boundPort).toBeGreaterThan(0);
    await server.stop();
  });

  it('非 EADDRINUSE 错误立即失败，不进入端口占用退避重试', async () => {
    const logger = jest.fn();
    server = createOneBotWsServer({ port: 70000, onEvent: () => undefined, logger });
    await expect(server.start()).rejects.toThrow();
    // info 非法端口不属于端口占用，不应出现「端口占用」重试日志
    expect(logger.mock.calls.filter((call) => call[0] === 'warn')).toHaveLength(0);
  });

  it('已监听时重复 start 抛出可读错误', async () => {
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    await expect(server.start()).rejects.toThrow('已在监听中');
  });

  it('新连接顶替旧连接时旧挂起动作立即 reject 且错误含顶替原因', async () => {
    server = createOneBotWsServer({ port: 0, onEvent: () => undefined });
    await server.start();
    port = (server as unknown as { boundPort: number }).boundPort;
    // info 客户端 A 接入并挂起动作
    const clientA = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => clientA.once('open', resolve));
    // info 顶替发生后 A 的挂起动作应立即 reject 而非等满超时
    const pending = server.sendAction('send_private_msg', { user_id: 1, message: [] });
    // info 先挂断言再触发顶替，避免 unhandled rejection 时序
    const assertion = expect(pending).rejects.toThrow('顶替');
    // info 客户端 B 接入顶替 A
    const clientB = new WebSocket(`ws://127.0.0.1:${port}`);
    await new Promise((resolve) => clientB.once('open', resolve));
    await assertion;
    clientA.close();
    clientB.close();
  });
});
