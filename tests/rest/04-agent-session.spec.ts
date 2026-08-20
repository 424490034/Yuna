/**
 * agent-session 运行时端点测试
 *
 * 覆盖：prewarm / close-warm / begin-turn / enqueue-user-message(steer) /
 *       dispatch-approval / mark-turn-terminal / close-session / resolve
 *
 * 断言策略：
 * - 参数缺失路径（验证参数校验不崩溃）
 * - 未知 sessionId 路径（验证端点幂等处理，不抛 5xx）
 * - 返回结构 {data:{success:boolean}}
 */

import { resolveServerPort } from './helpers/serverEnv';
import { postApi } from './helpers/http';

describe('agent-session 运行时', () => {
  let port: number | null = null;
  let serviceDown = false;

  beforeAll(async () => {
    port = await resolveServerPort();
    serviceDown = port === null;
    if (serviceDown) {
      console.warn(
        '[04] nodeServer 不可用，agent-session 测试整组跳过。请启动应用后重试。',
      );
    }
  }, 130_000);

  // 参数缺失：无 sessionId → {data:{success:false}}
  it('prewarm 参数缺失返回 success:false', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/prewarm', {}, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data?.success).toBe(false);
  }, 15_000);

  it('close-warm 参数缺失返回 success:false', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/close-warm', {}, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data?.success).toBe(false);
  }, 15_000);

  it('begin-turn 参数缺失返回 success:false', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/begin-turn', {}, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data?.success).toBe(false);
  }, 15_000);

  it('enqueue-user-message 参数缺失返回 success:false', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/enqueue-user-message', {}, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data?.success).toBe(false);
  }, 15_000);

  // 未知 sessionId 幂等路径（不存在的会话，端点不应崩溃）
  const UNKNOWN_SESSION = 'test-unknown-session-0001';

  it('prewarm 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/prewarm', {
      sessionId: UNKNOWN_SESSION,
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('close-warm 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/close-warm', {
      sessionId: UNKNOWN_SESSION,
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('begin-turn 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/begin-turn', {
      sessionId: UNKNOWN_SESSION,
      topicId: 'test-topic',
      agentId: 'app',
      agentType: 'app',
      userMessage: '测试消息',
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('enqueue-user-message 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/enqueue-user-message', {
      sessionId: UNKNOWN_SESSION,
      message: '测试 steer 消息',
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('mark-turn-terminal 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/mark-turn-terminal', {
      sessionId: UNKNOWN_SESSION,
      status: 'complete',
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('close-session 未知 session 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/close-session', {
      sessionId: UNKNOWN_SESSION,
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('dispatch-approval 未知 approvalId 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/dispatch-approval', {
      approvalId: 'test-unknown-approval',
      approved: false,
    }, 10_000);
    expect(status).toBe(200);
    expect((data as { data?: { success?: boolean } })?.data).toHaveProperty('success');
  }, 15_000);

  it('resolve 未知 agent 幂等返回结构', async () => {
    if (serviceDown || port === null) {
      return;
    }
    const { status, data } = await postApi(port, '/ai/agent-session/resolve', {
      agentId: 'test-unknown-agent',
      workspacePath: 'C:\\temp\\test-ws',
    }, 10_000);
    expect(status).toBe(200);
    expect(typeof data).toBe('object');
  }, 15_000);
});
