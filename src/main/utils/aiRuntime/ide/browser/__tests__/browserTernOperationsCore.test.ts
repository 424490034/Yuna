/**
 * @jest-environment node
 */
// info Tern 目标操作测试：真实套接字上的列表、选择、开关、聚焦、输入、错误、超时与并发

import { type TernTarget } from '../browserTernCore';
import { TernOperations, TernOperationError } from '../browserTernOperationsCore';
import { TernWireClient } from '../browserTernWireCore';
import { startTernOperationsServer } from './helpers/ternOperationsServer';
import { startTernTestServer } from './helpers/ternWireServer';

/** 构造测试目标 */
function makeTargets(): TernTarget[] {
  return [
    { target: '7', title: 'Docs', url: 'https://example.com/docs', shown: true, driven: false },
    { target: '9', title: 'Mail', url: 'https://example.com/mail', shown: false, driven: true },
  ];
}

describe('TernOperations 目标操作', () => {
  it('列出目标、块与状态', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({
      targets: makeTargets(),
      blocks: [{ id: 'b1', target: '7', title: 'Docs', url: 'https://example.com/docs' }],
    });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      /** 目标列表 */
      const targets = await operations.listTargets();
      expect(targets.map((item) => item.target)).toEqual(['7', '9']);

      /** 块列表 */
      const blocks = await operations.listBlocks();
      expect(blocks).toEqual([
        { id: 'b1', target: '7', title: 'Docs', url: 'https://example.com/docs' },
      ]);

      /** 面板状态 */
      const status = await operations.status();
      expect(status).toEqual({
        ready: true,
        pane: 3,
        version: 'test',
        targetCount: 2,
      });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('按目标选择、打开、关闭与聚焦', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      /** 选中的目标 */
      const selected = await operations.selectTarget('7');
      expect(selected.target).toBe('7');

      /** 打开后的目标 */
      const opened = await operations.openTarget('7', 'https://example.com/next');
      expect(opened.url).toBe('https://example.com/next');

      /** 关闭与聚焦结果 */
      await expect(operations.closeTarget('7')).resolves.toMatchObject({ target: '7' });
      await expect(operations.focusTarget('7')).resolves.toMatchObject({ target: '7' });

      expect(server.targets[0]).toMatchObject({ target: '7', url: 'https://example.com/next' });
      expect(server.calls.map((item) => item.op)).toEqual([
        'select',
        'open',
        'close',
        'focus',
      ]);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('按目标发送点击、文本与按键', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      await operations.clickTarget('9', { x: 12, y: 34 });
      await operations.typeTarget('9', 'hello');
      await operations.keyTarget('9', 'Enter');

      expect(server.calls).toEqual([
        expect.objectContaining({ op: 'click', target: '9', x: 12, y: 34 }),
        expect.objectContaining({ op: 'type', target: '9', text: 'hello' }),
        expect.objectContaining({ op: 'key', target: '9', key: 'Enter' }),
      ]);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('远端错误映射为 remote', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      server.failNext('focus', 'target detached');
      await expect(operations.focusTarget('7')).rejects.toMatchObject({
        kind: 'remote',
        target: '7',
        message: expect.stringContaining('target detached'),
      });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('请求超时映射为 timeout', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      server.hangNext('status');
      await expect(operations.status({ timeoutMs: 30 })).rejects.toMatchObject({
        kind: 'timeout',
      });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('空目标直接拒绝且不发送请求', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      await expect(operations.selectTarget('   ')).rejects.toMatchObject({ kind: 'invalid' });
      expect(server.calls).toHaveLength(0);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('响应目标与请求目标不一致时按 protocol 拒绝', async () => {
    /** 真实测试服务：始终回显错误目标 */
    const server = await startTernTestServer((line, socket) => {
      /** 请求帧 */
      const frame = JSON.parse(line) as { id: number };
      socket.write(
        `${JSON.stringify({
          id: frame.id,
          result: { target: { target: '99', title: 'Other', url: 'https://other' } },
        })}\n`,
      );
    });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      await expect(operations.selectTarget('7')).rejects.toBeInstanceOf(TernOperationError);
      await expect(operations.selectTarget('7')).rejects.toMatchObject({
        kind: 'protocol',
        target: '7',
      });
    } finally {
      client.close();
      await server.close();
    }
  });

  it('并发操作各自返回正确结果', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      /** 并发输入结果 */
      const results = await Promise.all([
        operations.typeTarget('7', 'first'),
        operations.typeTarget('7', 'second'),
        operations.clickTarget('7', { x: 1, y: 2 }),
      ]);
      expect(results).toHaveLength(3);
      /** 输入请求记录 */
      const typed = server.calls.filter((item) => item.op === 'type').map((item) => item.text);
      expect(typed).toEqual(['first', 'second']);
    } finally {
      client.close();
      await server.close();
    }
  });

  it('关闭操作客户端后线路断开', async () => {
    /** 真实测试服务 */
    const server = await startTernOperationsServer({ targets: makeTargets() });
    /** 线路客户端 */
    const client = new TernWireClient({ socketPath: server.socketPath });
    /** 被测操作客户端 */
    const operations = new TernOperations({ transport: client });
    try {
      await operations.status();
      expect(client.connected).toBe(true);
      operations.close();
      expect(client.connected).toBe(false);
    } finally {
      await server.close();
    }
  });
});
