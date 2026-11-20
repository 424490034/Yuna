/**
 * phase7RuntimeRpc 路由测试 — 路由注册、请求转发与结构化错误。
 */

import { NodeIPCServerUrl } from '../../../consts/router';
import phase7RuntimeRpc, { phase7RuntimeRoute } from '../phase7RuntimeRpc';

/** 构造路由入参 */
function makeProps(body?: Record<string, unknown>): Parameters<typeof phase7RuntimeRpc>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof phase7RuntimeRpc>[0];
}

describe('phase7RuntimeRpc 路由注册', () => {
  it('新增唯一路由枚举并指向固定路径', () => {
    expect(NodeIPCServerUrl.IdePhase7RuntimeRpc).toBe('/ide/phase7-runtime/rpc');
  });

  it('路由注册表包含该处理器', () => {
    expect(phase7RuntimeRoute[NodeIPCServerUrl.IdePhase7RuntimeRpc]).toBe(phase7RuntimeRpc);
  });
});

describe('phase7RuntimeRpc 请求转发', () => {
  it('按 domain/action/payload 调度并返回结构化结果', async () => {
    const response = await phase7RuntimeRpc(
      makeProps({ domain: 'eval', action: 'status' }),
    );
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect((response.data as Record<string, unknown>).domain).toBe('eval');
    }
  });

  it('未知域返回 unknown-domain 而不抛出', async () => {
    const response = await phase7RuntimeRpc(
      makeProps({ domain: 'nope', action: 'status' }),
    );
    expect(response).toMatchObject({ ok: false, code: 'unknown-domain' });
  });
});

describe('phase7RuntimeRpc 非法入参', () => {
  it('缺少 requestBody 时返回 invalid-request', async () => {
    const response = await phase7RuntimeRpc(undefined as unknown as Parameters<typeof phase7RuntimeRpc>[0]);
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });

  it('body 不是对象时返回 invalid-request', async () => {
    const response = await phase7RuntimeRpc(makeProps(undefined));
    expect(response).toMatchObject({ ok: false, code: 'invalid-request' });
  });
});
