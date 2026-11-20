/**
 * phase7Runtime 调度核心测试 — 域/动作校验、结构化响应与错误映射。
 */

import { dispatchPhase7Runtime, mapPhase7RuntimeFailure } from '../core';

describe('phase7Runtime 调度核心', () => {
  it('缺少 domain 时返回 invalid-request', async () => {
    const response = await dispatchPhase7Runtime({ action: 'status' });
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('缺少 action 时返回 invalid-request', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'eval' });
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('payload 非对象时返回 invalid-request', async () => {
    const response = await dispatchPhase7Runtime({
      domain: 'eval',
      action: 'status',
      payload: 'not-an-object',
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('未知域返回 unknown-domain', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'unknown-domain', action: 'status' });
    expect(response).toMatchObject({ ok: false, code: 'unknown-domain' });
  });

  it('已知域的未知动作返回 unknown-action', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'eval', action: 'not-exists' });
    expect(response).toMatchObject({ ok: false, code: 'unknown-action' });
  });

  it('域内可预期校验错误映射为 invalid-payload', async () => {
    const response = await dispatchPhase7Runtime({
      domain: 'eval',
      action: 'status',
      payload: { settings: { allowedRoots: ['../escape'] } },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('域内未预期异常映射为 domain-error', () => {
    const response = mapPhase7RuntimeFailure(new Error('boom'));
    expect(response).toEqual({ ok: false, code: 'domain-error', error: 'boom' });
  });

  it('域内校验失败保留 invalid-payload', async () => {
    const response = await dispatchPhase7Runtime({
      domain: 'spotlight',
      action: 'query',
      payload: { root: '', query: 'x', policy: { enabled: true } },
    });
    expect(response).toMatchObject({ ok: false, code: 'invalid-payload' });
  });

  it('成功响应固定为 { ok: true, data }', async () => {
    const response = await dispatchPhase7Runtime({ domain: 'eval', action: 'status' });
    expect(response.ok).toBe(true);
    if (!response.ok) {
      return;
    }
    expect(response.data).toBeDefined();
    expect(Object.keys(response).sort()).toEqual(['data', 'ok']);
  });
});
