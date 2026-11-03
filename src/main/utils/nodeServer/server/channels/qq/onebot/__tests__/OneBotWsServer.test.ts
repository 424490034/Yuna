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
});
