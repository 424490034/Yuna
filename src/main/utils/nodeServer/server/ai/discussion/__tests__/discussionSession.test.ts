/**
 * discussionSession 会话指令 handler 测试
 *
 * 覆盖简报要求的五个关键面：
 * - start 返回 ok + sessionId + phase listening
 * - 连续 start 两个 sessionId 不同
 * - depth/setMuted/end 缺 sessionId 抛错
 * - 未知 action 抛错
 * - end 后 phase converging
 */

import type { Request } from 'express';
import type { DiscussionSessionResponse } from '../session';
import discussionSessionHandler, { getSessionForTest, resetForTest } from '../session';

type Props = Parameters<typeof discussionSessionHandler>[0];

/** 构造 LogicFuncProps 形状的伪请求（body 按用例注入） */
function makeProps(body: unknown): Props {
  return {
    source: 'renderer' as Props['source'],
    requestBody: { body } as unknown as Request<DiscussionSessionResponse>,
    responseBody: { body: {} },
  } as unknown as Props;
}

/** 调用 handler 并取回响应体 */
async function invoke(body: unknown): Promise<{
  ok: boolean;
  sessionId: string;
  phase: string;
}> {
  return (await discussionSessionHandler(makeProps(body))) as {
    ok: boolean;
    sessionId: string;
    phase: string;
  };
}

beforeEach(() => {
  // info 清空模块级会话表，保证用例隔离
  resetForTest();
});

describe('discussionSessionHandler', () => {
  it('start 返回 ok + sessionId + phase listening', async () => {
    const result = await invoke({ action: 'start' });

    expect(result.ok).toBe(true);
    expect(result.sessionId).toMatch(/^disc-\d+-/);
    expect(result.phase).toBe('listening');
  });

  it('连续 start 两个 sessionId 不同', async () => {
    const first = await invoke({ action: 'start' });
    const second = await invoke({ action: 'start' });

    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.phase).toBe('listening');
  });

  it('depth 无 sessionId 抛错', async () => {
    await expect(invoke({ action: 'depth', depth: 2 })).rejects.toThrow();
  });

  it('setMuted 无 sessionId 抛错', async () => {
    await expect(invoke({ action: 'setMuted', muted: true })).rejects.toThrow();
  });

  it('end 无 sessionId 抛错', async () => {
    await expect(invoke({ action: 'end' })).rejects.toThrow();
  });

  it('未知 action 抛错', async () => {
    await expect(invoke({ action: 'attach' })).rejects.toThrow();
    await expect(invoke({ action: '不存在的action' })).rejects.toThrow();
  });

  it('end 后 phase converging', async () => {
    const { sessionId } = await invoke({ action: 'start' });
    const result = await invoke({ action: 'end', sessionId });

    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe(sessionId);
    expect(result.phase).toBe('converging');
  });

  it('depth 更新会话深度记录', async () => {
    const { sessionId } = await invoke({ action: 'start' });
    const result = await invoke({ action: 'depth', sessionId, depth: 3 });

    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe(sessionId);
    // info 深度指令响应 phase 不变（保持 listening）
    expect(result.phase).toBe('listening');
    expect(getSessionForTest(sessionId)?.depth).toBe(3);
  });

  it('setMuted 更新会话静音记录', async () => {
    const { sessionId } = await invoke({ action: 'start' });
    await invoke({ action: 'setMuted', sessionId, muted: true });

    expect(getSessionForTest(sessionId)?.muted).toBe(true);
  });

  it('depth 指令缺 depth 抛错', async () => {
    const { sessionId } = await invoke({ action: 'start' });
    await expect(invoke({ action: 'depth', sessionId })).rejects.toThrow();
  });

  it('操作不存在的 sessionId 抛错', async () => {
    await expect(invoke({ action: 'depth', sessionId: 'disc-none', depth: 1 })).rejects.toThrow();
    await expect(invoke({ action: 'end', sessionId: 'disc-none' })).rejects.toThrow();
  });
});
