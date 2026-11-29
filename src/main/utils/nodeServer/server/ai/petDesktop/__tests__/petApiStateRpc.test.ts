/**
 * petApiStateRpc — 状态长轮询入口：超时校验、since 收窄、首拉标记。
 *
 * @jest-environment node
 */
import petApiStateRpc from '../petApiStateRpc';
import { pushPetApiSection, resetPetApiState } from '../../../../../petDesktop/petApiState';

/** 构造请求（body 直传） */
const call = (body: Record<string, unknown>) =>
  petApiStateRpc({ requestBody: { body }, responseBody: {} } as never);

beforeEach(() => {
  resetPetApiState();
});

describe('petApiStateRpc 状态长轮询', () => {
  test('未提供 since 视为首拉', async () => {
    const resp = await call({});
    expect(resp.ok).toBe(true);
    expect(resp.initial).toBe(true);
  });

  test('since 之后无变化时按超时返回（短超时避免悬挂）', async () => {
    const resp = await call({ sinceCounters: { sections: { balance: 0 }, pets: {} }, timeoutMs: 30 });
    expect(resp.ok).toBe(true);
    expect(resp.initial).toBe(false);
    expect(resp.timeoutMs).toBe(30);
  });

  test('since 落后于当前版本时立即返回最新状态', async () => {
    pushPetApiSection('balance', { percent: 80 });
    const resp = await call({ sinceCounters: { sections: { balance: 0 }, pets: {} }, timeoutMs: 30 });
    expect(resp.ok).toBe(true);
    expect(resp.state.sections.balance.counter).toBe(1);
  });

  test('超时越界或非法类型显式拒绝', async () => {
    expect((await call({ timeoutMs: 0 })).error).toBe('invalid-timeout');
    expect((await call({ timeoutMs: 10_001 })).error).toBe('invalid-timeout');
    expect((await call({ timeoutMs: 'abc' })).error).toBe('invalid-timeout');
  });

  test('since 结构非法时按首拉处理而非报错', async () => {
    const resp = await call({ sinceCounters: 'not-an-object', timeoutMs: 30 });
    expect(resp.ok).toBe(true);
    expect(resp.initial).toBe(true);
  });
});
