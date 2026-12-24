/**
 * 手机 WebSocket 服务测试：配对码验证、通道应答与拒绝。
 * @jest-environment node
 */
import { WebSocket } from 'ws';
import { newToken, PhoneServer, tokenMatches } from '../phoneServer';
import { PHONE_PATH } from '../../../../shared/localLlm/phone';

describe('phoneServer', () => {
  it('配对后按通道应答，未知通道报错', async () => {
    const token = newToken();
    expect(tokenMatches(token, token)).toBe(true);
    expect(tokenMatches('wrong', token)).toBe(false);
    let changed = 0;
    const server = new PhoneServer(
      {
        version: 'test',
        name: 'test-box',
        invoke: async (_owner, channel, args) => {
          if (channel === 'app:ping') return { ok: true, echo: args[0] ?? null };
          throw new Error('That is not available from the phone.');
        },
      },
      () => {
        changed += 1;
      },
    );
    await server.listen(['127.0.0.1'], 0, token);
    const port = server.port as number;
    try {
      const open = (url: string): Promise<WebSocket> =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(url);
          ws.once('open', () => resolve(ws));
          ws.once('error', reject);
        });
      // 错码：收到 denied
      const bad = await open(`ws://127.0.0.1:${port}${PHONE_PATH}`);
      bad.send(JSON.stringify({ t: 'hello', token: 'wrong-token', device: 'bad', protocol: 1 }));
      const badMsg = await new Promise<Record<string, unknown>>((resolve) => bad.once('message', (d) => resolve(JSON.parse(String(d)))));
      expect(badMsg).toEqual({ t: 'denied', reason: 'wrong-code' });
      bad.close();
      // 对码：welcome → invoke → result
      const ws = await open(`ws://127.0.0.1:${port}${PHONE_PATH}`);
      const queue: Record<string, unknown>[] = [];
      const waiters: ((m: Record<string, unknown>) => void)[] = [];
      ws.on('message', (d) => {
        const m = JSON.parse(String(d)) as Record<string, unknown>;
        const next = waiters.shift();
        if (next) next(m);
        else queue.push(m);
      });
      const next = (): Promise<Record<string, unknown>> =>
        new Promise((resolve) => {
          const item = queue.shift();
          if (item) resolve(item);
          else waiters.push(resolve);
        });
      ws.send(JSON.stringify({ t: 'hello', token, device: 'unit', protocol: 1 }));
      const welcome = await next();
      expect(welcome).toMatchObject({ t: 'welcome', version: 'test', name: 'test-box' });
      ws.send(JSON.stringify({ t: 'invoke', id: 'r1', channel: 'app:ping', args: ['x'] }));
      expect(await next()).toMatchObject({ t: 'result', id: 'r1', ok: true, value: { ok: true, echo: 'x' } });
      ws.send(JSON.stringify({ t: 'invoke', id: 'r2', channel: 'nope:channel', args: [] }));
      const denied = await next();
      expect(denied).toMatchObject({ t: 'result', id: 'r2', ok: false });
      expect(server.clients()).toHaveLength(1);
      ws.close();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(changed).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });
});
