/**
 * petChatMemoryRpc — 记忆读写删与人设策略动作分发测试。
 *
 * @jest-environment node
 */

// info electron 仅在策略动作里懒加载 chatRpc，本用例不触发建线程
jest.mock('electron', () => ({}));

// info 会话快照读写以桩替代（thread:ensure 登记专属线程；不加载完整对话服务）
const mockThreads: Array<{ id: string; workspaceRoot?: string | null }> = [];
jest.mock('../../../ideAsync/chatRpc', () => ({
  readSnapshot: jest.fn(() => ({ threads: mockThreads })),
  writeSnapshot: jest.fn(),
  relocateThreadSessionFile: jest.fn(),
}));

// info 桌宠工作区固定路径以桩替代（避免测试创建真实主目录）
jest.mock('../../../ideAsync/yunaFeatureWorkspaces', () => ({
  resolveYunaAiFeatureRoot: jest.fn(() => 'C:/tmp/yuna-ai/pet'),
}));

// info 身份键生成以桩替代（不加载工作区快照存储）
jest.mock('../../../ideAsync/workspaceSnapshot', () => ({
  folderIdentityOf: (absPath: string) => `folder:${absPath.toLowerCase()}`,
}));

// info 记忆层以桩替代，断言 handler 的转发参数与响应形状
jest.mock('../../../../../petDesktop/petChatMemory', () => ({
  appendPetMemory: jest.fn(),
  appendPetMemoryTurn: jest.fn(),
  clearPetMemory: jest.fn(),
  clearResidualMemory: jest.fn(),
  deletePetMemoryPairs: jest.fn(),
  getPetThreadId: jest.fn(() => ''),
  listPetMemory: jest.fn(() => []),
  listResidualMemory: jest.fn(() => []),
  listResidualMemoryDetailed: jest.fn(() => []),
  setPetThreadId: jest.fn(),
}));

// info 人设策略注册表以桩替代（进程内注册表写读断言）
jest.mock('../../../ideAsync/headlessTurnPolicy', () => ({
  setHeadlessTurnPolicy: jest.fn(),
  clearHeadlessTurnPolicy: jest.fn(),
}));

import petChatMemoryRpc from '../petChatMemoryRpc';
import * as memory from '../../../../../petDesktop/petChatMemory';
import * as policy from '../../../ideAsync/headlessTurnPolicy';

/** 构造请求（body 直传） */
const call = (body: Record<string, unknown>) =>
  petChatMemoryRpc({
    requestBody: { body },
    responseBody: {},
  } as never);

describe('petChatMemoryRpc 动作分发', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('memory:list 返回记忆列表', async () => {
    (memory.listPetMemory as jest.Mock).mockReturnValue([{ ts: 1, role: 'user', text: 'hi' }]);
    const resp = await call({ action: 'memory:list', petId: 'main' });
    expect(memory.listPetMemory).toHaveBeenCalledWith('main');
    expect(resp).toEqual({ ok: true, messages: [{ ts: 1, role: 'user', text: 'hi' }] });
  });

  test('memory:append 拒绝非法消息、放行合法消息', async () => {
    expect(await call({ action: 'memory:append', petId: 'main' })).toEqual({
      ok: false,
      error: 'invalid-message',
    });
    const resp = await call({
      action: 'memory:append',
      petId: 'main',
      message: { ts: 1, role: 'user', text: 'hi' },
    });
    expect(resp).toEqual({ ok: true });
    expect(memory.appendPetMemory).toHaveBeenCalledWith('main', { ts: 1, role: 'user', text: 'hi' });
  });

  test('memory:appendTurn 成对一次写入，空列表拒绝', async () => {
    expect(await call({ action: 'memory:appendTurn', petId: 'main' })).toEqual({
      ok: false,
      error: 'invalid-message',
    });
    /** 本轮成对消息 */
    const messages = [
      { ts: 1, role: 'user', text: 'hi' },
      { ts: 1, role: 'assistant', text: 'hello' },
    ];
    expect(await call({ action: 'memory:appendTurn', petId: 'main', messages })).toEqual({
      ok: true,
    });
    expect(memory.appendPetMemoryTurn).toHaveBeenCalledWith('main', messages);
    // info 成对写入不退回两条独立 append
    expect(memory.appendPetMemory).not.toHaveBeenCalled();
  });

  test('policy:set 透传续跑抑制', async () => {
    await call({
      action: 'policy:set',
      threadId: 'thread-1',
      systemPrompt: '你是小鲸鱼',
      historyRounds: 2,
      suppressAutoContinuation: true,
    });
    expect(policy.setHeadlessTurnPolicy).toHaveBeenCalledWith('thread-1', {
      systemPromptOverride: '你是小鲸鱼',
      historyRounds: 2,
      suppressAutoContinuation: true,
    });
    // info 未显式要求时不带该字段（行为完全不变）
    await call({ action: 'policy:set', threadId: 'thread-1', systemPrompt: '你是小鲸鱼' });
    expect(policy.setHeadlessTurnPolicy).toHaveBeenLastCalledWith('thread-1', {
      systemPromptOverride: '你是小鲸鱼',
    });
  });

  test('memory:deletePairs 过滤非法 ts 后成对删除', async () => {
    await call({ action: 'memory:deletePairs', petId: 'main', tsList: [1, 'x', 2] });
    expect(memory.deletePetMemoryPairs).toHaveBeenCalledWith('main', [1, 2]);
  });

  test('memory:clear 清空实例记忆', async () => {
    await call({ action: 'memory:clear', petId: 'main' });
    expect(memory.clearPetMemory).toHaveBeenCalledWith('main');
  });

  test('memory:residual / memory:clearResidual 以存活清单过滤', async () => {
    (memory.listResidualMemoryDetailed as jest.Mock).mockReturnValue([
      { petId: 'ghost', messages: 2 },
    ]);
    expect(await call({ action: 'memory:residual', alivePetIds: ['main'] })).toEqual({
      ok: true,
      petIds: ['ghost'],
      orphans: [{ petId: 'ghost', messages: 2 }],
    });
    await call({ action: 'memory:clearResidual', alivePetIds: ['main'] });
    expect(memory.clearResidualMemory).toHaveBeenCalledWith(['main']);
  });

  test('thread:get / thread:set 读写专属线程映射', async () => {
    (memory.getPetThreadId as jest.Mock).mockReturnValue('thread-1');
    expect(await call({ action: 'thread:get', petId: 'main' })).toEqual({
      ok: true,
      threadId: 'thread-1',
    });
    await call({ action: 'thread:set', petId: 'main', threadId: 'thread-2' });
    expect(memory.setPetThreadId).toHaveBeenCalledWith('main', 'thread-2');
  });

  test('thread:ensure 按固定前缀建立专属线程并记录映射', async () => {
    mockThreads.length = 0;
    const resp = await call({ action: 'thread:ensure', petId: 'main' });
    expect(resp).toEqual({ ok: true, threadId: 'pet-desktop-main' });
    // info 首次登记会话快照（之后复用同一会话），并写入桌宠专属工作区
    const created = mockThreads.find((item) => item.id === 'pet-desktop-main');
    expect(created).toBeDefined();
    expect(created?.workspaceRoot).toMatch(/yuna-ai\/pet$/);
    expect(memory.setPetThreadId).toHaveBeenCalledWith('main', 'pet-desktop-main');
    // info 二次调用不重复登记
    const again = await call({ action: 'thread:ensure', petId: 'main' });
    expect(again).toEqual({ ok: true, threadId: 'pet-desktop-main' });
    expect(mockThreads.filter((item) => item.id === 'pet-desktop-main')).toHaveLength(1);
  });

  test('policy:set 注册人设覆盖，空值拒绝', async () => {
    expect(
      await call({ action: 'policy:set', threadId: 'thread-1', systemPrompt: '  ' }),
    ).toEqual({ ok: false, error: 'invalid-policy' });
    await call({ action: 'policy:set', threadId: 'thread-1', systemPrompt: '你是小鲸鱼' });
    expect(policy.setHeadlessTurnPolicy).toHaveBeenCalledWith('thread-1', {
      systemPromptOverride: '你是小鲸鱼',
    });
  });

  test('policy:clear 清除策略', async () => {
    await call({ action: 'policy:clear', threadId: 'thread-1' });
    expect(policy.clearHeadlessTurnPolicy).toHaveBeenCalledWith('thread-1');
  });

  test('policy:set 携带历史窗口轮数（0 也下发）', async () => {
    await call({
      action: 'policy:set',
      threadId: 'thread-1',
      systemPrompt: '你是小鲸鱼',
      historyRounds: 0,
    });
    expect(policy.setHeadlessTurnPolicy).toHaveBeenCalledWith('thread-1', {
      systemPromptOverride: '你是小鲸鱼',
      historyRounds: 0,
    });
    // info 未传轮数时不带该字段（保持不限历史）
    await call({ action: 'policy:set', threadId: 'thread-1', systemPrompt: '你是小鲸鱼' });
    expect(policy.setHeadlessTurnPolicy).toHaveBeenLastCalledWith('thread-1', {
      systemPromptOverride: '你是小鲸鱼',
    });
  });

  test('未知动作显式报错', async () => {
    expect(await call({ action: 'nope' })).toEqual({ ok: false, error: 'invalid-action' });
  });
});
