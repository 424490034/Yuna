/**
 * 预测域写入动作测试 — 默认关闭、显式启动、补全、反馈、同步与停止。
 */

import { dispatchPhase7Runtime } from '../core';

jest.setTimeout(20000);

/** 读取动作数据 */
async function readAction(
  action: string,
  payload?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain: 'predict', action, payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

describe('predict 域默认关闭', () => {
  it('未显式启用时状态关闭且本地限定', async () => {
    /** 状态数据 */
    const data = await readAction('status');
    expect(data.domain).toBe('predict');
    expect(data.running).toBe(false);
    expect(data.mode).toBe('stopped');
    expect(data.enabled).toBe(false);
    expect(data.localOnly).toBe(true);
  });

  it('未显式启用时 start 被拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({ domain: 'predict', action: 'start', payload: {} });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });

  it('未启动时 complete 被拒绝', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'predict',
      action: 'complete',
      payload: { before: 'hello', prefix: 'he' },
    });
    expect(response).toMatchObject({ ok: false, code: 'denied' });
  });
});

describe('predict 域显式启动与操作', () => {
  it('启动后执行补全、反馈、同步并停止', async () => {
    /** 启动数据 */
    const started = await readAction('start', {
      enabled: true,
      method: 'ngram',
      timeoutMs: 1000,
      maxTokens: 16,
      maxContextChars: 256,
    });
    expect(started.running).toBe(true);
    expect(started.mode).toBe('local');
    expect(started.enabled).toBe(true);

    /** 补全数据 */
    const completed = await readAction('complete', {
      before: 'hello wor',
      prefix: 'wo',
      maxTokens: 8,
    });
    expect(completed.mode).toBe('local');
    expect(Object.prototype.hasOwnProperty.call(completed, 'suggestion')).toBe(true);

    /** 反馈数据 */
    const feedback = await readAction('feedback', {
      before: 'hello ',
      suggestion: 'world',
      accepted: true,
    });
    expect(feedback.stats).toBeDefined();

    /** 同步数据 */
    const synced = await readAction('sync', {
      texts: ['alpha beta gamma'],
      ingestHistory: false,
    });
    expect(Number(synced.ingested)).toBeGreaterThan(0);

    /** 停止数据 */
    const stopped = await readAction('stop');
    expect(stopped.running).toBe(false);
    expect(stopped.mode).toBe('stopped');
  });

  it('停止后状态回到默认关闭', async () => {
    /** 状态数据 */
    const data = await readAction('status');
    expect(data.running).toBe(false);
    expect(data.enabled).toBe(false);
  });
});

describe('predict 域非法输入', () => {
  it('enabled 非布尔值映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'predict',
      action: 'start',
      payload: { enabled: 'yes' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('补全缺少前缀映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'predict',
      action: 'complete',
      payload: { before: 'hello' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('反馈缺少接受标记映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'predict',
      action: 'feedback',
      payload: { before: 'hello', suggestion: 'world' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('同步文本不是数组映射为 invalid-payload', async () => {
    /** 拒绝响应 */
    const response = await dispatchPhase7Runtime({
      domain: 'predict',
      action: 'sync',
      payload: { texts: 'not-an-array' },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });
});
