/**
 * 本地预测 daemon 服务端测试：真实命名管道/Unix 套接字生命周期、补全、反馈、同步、并发、异常请求与关闭策略。
 */

import { connectPredictDaemonClient } from '../predictDaemonClientCore';
import { startPredictDaemon } from '../predictDaemonCore';
import { runWithPredictTimeout } from '../predictDaemonHandlerCore';
import { resolvePredictDaemonEndpoint } from '../predictDaemonWire';
import { resolvePredictPolicy } from '../predictPolicyCore';
import { exchangeRawPredict } from './helpers/predictDaemonRaw';

/** 构造启用策略 */
function enabledPolicy() {
  return resolvePredictPolicy({ enabled: true, method: 'ngram', timeoutMs: 2_000 });
}

/** 构造随机端点 */
function endpoint(): string {
  return resolvePredictDaemonEndpoint();
}

/** 训练文本 */
const TRAINING_TEXTS = [
  'can you refactor the parser module',
  'can you refactor the parser module',
  'can you refactor the parser module',
  'I need to refactor the parser tests',
];

describe('predictDaemonCore 生命周期', () => {
  it('start/status/stop 反映真实监听与停止状态', async () => {
    /** 监听端点 */
    const target = endpoint();
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: target });

    expect(daemon.status().running).toBe(true);
    expect(daemon.status().endpoint).toBe(target);
    expect(daemon.status().enabled).toBe(true);
    expect(daemon.pid).toBe(process.pid);

    await daemon.stop();
    expect(daemon.status().running).toBe(false);
    expect(daemon.status().connections).toBe(0);

    await daemon.stop();
  });
});

describe('predictDaemonCore 本地预测操作', () => {
  it('ping 返回策略与统计信息', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: endpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** ping 响应 */
      const response = await client.request({ op: 'ping' });

      expect(response).toMatchObject({ ok: true, op: 'ping', enabled: true, method: 'ngram', pid: process.pid });
      if (response.ok && response.op === 'ping') {
        expect(response.stats.enabled).toBe(true);
      }
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('sync 观察真实文本后 complete 给出补全', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: endpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** 同步响应 */
      const sync = await client.request({ op: 'sync', texts: TRAINING_TEXTS });
      expect(sync).toMatchObject({ ok: true, op: 'sync', ingested: TRAINING_TEXTS.length });

      /** 补全响应 */
      const completion = await client.request({ op: 'complete', before: 'can you ', prefix: 're' });
      expect(completion.ok).toBe(true);
      if (completion.ok && completion.op === 'complete') {
        expect(completion.suggestion).toMatchObject({ word: 'refactor', suffix: 'factor' });
      }
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('feedback 调整真实计数并被接受', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: endpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      await client.request({ op: 'sync', texts: TRAINING_TEXTS });
      /** 反馈响应 */
      const feedback = await client.request({
        op: 'feedback',
        before: 'can you ',
        suggestion: 'refactor',
        accepted: true,
      });
      expect(feedback).toMatchObject({ ok: true, op: 'feedback' });

      /** 补全响应 */
      const completion = await client.request({ op: 'complete', before: 'can you ', prefix: 're' });
      expect(completion.ok).toBe(true);
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('并发请求各自按标识返回', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: endpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      await client.request({ op: 'sync', texts: TRAINING_TEXTS });
      /** 并发响应 */
      const responses = await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          index % 2 === 0
            ? client.request({ op: 'complete', before: 'can you ', prefix: 're' })
            : client.request({ op: 'ping' }),
        ),
      );

      expect(responses).toHaveLength(12);
      for (const response of responses) {
        expect(response.ok).toBe(true);
      }
      /** 请求标识 */
      const ids = responses.map((response) => response.id);
      expect(new Set(ids).size).toBe(12);
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('默认关闭策略拒绝补全但 ping 仍可用', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ endpoint: endpoint() });
    /** 客户端 */
    const client = await connectPredictDaemonClient({ endpoint: daemon.endpoint });
    try {
      /** ping 响应 */
      const ping = await client.request({ op: 'ping' });
      expect(ping).toMatchObject({ ok: true, op: 'ping', enabled: false });

      /** 补全响应 */
      const completion = await client.request({ op: 'complete', before: 'hello ', prefix: 'wo' });
      expect(completion).toMatchObject({ ok: false, reason: 'disabled' });
    } finally {
      client.close();
      await daemon.stop();
    }
  });

  it('超时任务返回兜底响应', async () => {
    /** 超时结果 */
    const result = await runWithPredictTimeout({
      task: new Promise<string>((resolve) => setTimeout(() => resolve('late'), 50)),
      timeoutMs: 5,
      onTimeout: () => 'timeout',
    });

    expect(result).toBe('timeout');
  });
});

describe('predictDaemonCore 畸形与超限请求', () => {
  it('非法 JSON 与未知操作返回 malformed 错误', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({ policy: enabledPolicy(), endpoint: endpoint() });
    try {
      /** 非法 JSON 响应 */
      const invalidJson = await exchangeRawPredict({ endpoint: daemon.endpoint, raw: '{not-json}\n' });
      expect(JSON.parse(invalidJson)).toMatchObject({ ok: false });

      /** 未知操作响应 */
      const unknownOp = await exchangeRawPredict({
        endpoint: daemon.endpoint,
        raw: '{"id":7,"op":"bogus"}\n',
      });
      expect(JSON.parse(unknownOp)).toMatchObject({ id: 7, ok: false });
      expect(JSON.parse(unknownOp).error).toMatch(/malformed/);
    } finally {
      await daemon.stop();
    }
  });

  it('超过单行上限的请求返回错误', async () => {
    /** daemon 句柄 */
    const daemon = await startPredictDaemon({
      policy: enabledPolicy(),
      endpoint: endpoint(),
      maxLineBytes: 64,
    });
    try {
      /** 超限请求 */
      const line = `{"id":1,"op":"complete","before":"${'a'.repeat(200)}","prefix":"x"}\n`;
      /** 超限响应 */
      const response = await exchangeRawPredict({ endpoint: daemon.endpoint, raw: line });

      expect(JSON.parse(response)).toMatchObject({ ok: false });
      expect(JSON.parse(response).error).toMatch(/exceeded/);
    } finally {
      await daemon.stop();
    }
  });
});
