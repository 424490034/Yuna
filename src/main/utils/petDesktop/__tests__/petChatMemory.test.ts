/**
 * 桌宠对话记忆：轮次成对删除、清空、残留清理、专属线程映射。
 *
 * @jest-environment node
 */

// info 用内存桩替代 electron-store：数据跨构造共享，模拟磁盘持久化（重载模块即重启）
jest.mock('electron-store', () =>
  jest.fn().mockImplementation((options?: { defaults?: Record<string, unknown> }) => {
    /** 首次构造按默认值初始化共享数据 */
    if (sharedStoreData === null) {
      sharedStoreData = JSON.parse(JSON.stringify(options?.defaults ?? {}));
    }
    return {
      get: (key: string): unknown => sharedStoreData?.[key],
      set: (key: string, value: unknown): void => {
        if (sharedStoreData) {
          sharedStoreData[key] = value;
        }
      },
    };
  }),
);

/** 共享存储数据（跨 Store 构造与模块重载保持） */
let sharedStoreData: Record<string, unknown> | null = null;

/** 每用例重新加载模块，获得全新单例与内存存储 */
const loadMemory = async () => {
  let mod = {} as typeof import('../petChatMemory');
  await jest.isolateModulesAsync(async () => {
    mod = (await import('../petChatMemory')) as typeof import('../petChatMemory');
  });
  return mod;
};

describe('petChatMemory 记忆持久化', () => {
  afterEach(() => {
    // info 每用例重置共享存储，避免串扰
    sharedStoreData = null;
  });

  test('追加后按顺序读回（含附件引用）', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('main', { ts: 1, role: 'user', text: '你好' });
    mem.appendPetMemory('main', { ts: 1, role: 'assistant', text: '你好呀', attachmentId: 'sha-1' });
    expect(mem.listPetMemory('main')).toEqual([
      { ts: 1, role: 'user', text: '你好' },
      { ts: 1, role: 'assistant', text: '你好呀', attachmentId: 'sha-1' },
    ]);
    expect(mem.listPetMemory('ghost')).toEqual([]);
  });

  test('助手配图与动作字段随记忆持久化（空白值丢弃）', async () => {
    const mem = await loadMemory();
    mem.appendPetMemoryTurn('main', [
      { ts: 5, role: 'user', text: '来点反应' },
      { ts: 5, role: 'assistant', text: '好呀', meme: '开心', action: '女仆屈膝礼仪' },
      { ts: 6, role: 'assistant', text: '纯文字', meme: '  ', action: '' },
    ]);
    expect(mem.listPetMemory('main')).toEqual([
      { ts: 5, role: 'user', text: '来点反应' },
      { ts: 5, role: 'assistant', text: '好呀', meme: '开心', action: '女仆屈膝礼仪' },
      { ts: 6, role: 'assistant', text: '纯文字' },
    ]);
  });

  test('超长正文按上限截断（4000 字符）', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('main', { ts: 1, role: 'user', text: 'x'.repeat(5000) });
    /** 读回的消息列表 */
    const list = mem.listPetMemory('main');
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe('x'.repeat(4000));
  });

  test('成对追加一轮记忆：一次写入 user+assistant（含非法条目剔除）', async () => {
    const mem = await loadMemory();
    mem.appendPetMemoryTurn('main', [
      { ts: 10, role: 'user', text: '本轮问' },
      { ts: 10, role: 'assistant', text: '本轮答' },
    ]);
    expect(mem.listPetMemory('main')).toEqual([
      { ts: 10, role: 'user', text: '本轮问' },
      { ts: 10, role: 'assistant', text: '本轮答' },
    ]);
    // info 非法条目（缺角色 / ts 非法）逐条丢弃，不污染本轮
    mem.appendPetMemoryTurn('main', [
      { ts: 20, role: 'user', text: '问' },
      { ts: 0, role: 'assistant', text: '坏时间戳' },
    ]);
    expect(mem.listPetMemory('main').map((item) => item.ts)).toEqual([10, 10, 20]);
  });

  test('轮次成对删除：user+assistant 共享 ts 一并删除', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('main', { ts: 10, role: 'user', text: '第一轮' });
    mem.appendPetMemory('main', { ts: 10, role: 'assistant', text: '回应一' });
    mem.appendPetMemory('main', { ts: 20, role: 'user', text: '第二轮' });
    mem.appendPetMemory('main', { ts: 20, role: 'assistant', text: '回应二' });
    mem.deletePetMemoryPairs('main', [10]);
    expect(mem.listPetMemory('main').map((item) => item.ts)).toEqual([20, 20]);
    // info 未知 ts 不误删
    mem.deletePetMemoryPairs('main', [999]);
    expect(mem.listPetMemory('main')).toHaveLength(2);
  });

  test('清空单只宠物记忆', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('a', { ts: 1, role: 'user', text: 'a' });
    mem.appendPetMemory('b', { ts: 2, role: 'user', text: 'b' });
    mem.clearPetMemory('a');
    expect(mem.listPetMemory('a')).toEqual([]);
    expect(mem.listPetMemory('b')).toHaveLength(1);
  });

  test('已删宠物残留可列出并一键清理', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('alive', { ts: 1, role: 'user', text: '在' });
    mem.appendPetMemory('ghost', { ts: 2, role: 'user', text: '残留' });
    expect(mem.listResidualMemory(['alive'])).toEqual(['ghost']);
    mem.clearResidualMemory(['alive']);
    expect(mem.listResidualMemory(['alive'])).toEqual([]);
    expect(mem.listPetMemory('alive')).toHaveLength(1);
  });

  test('派生命名空间随宿主实例存活，不被残留清理误删', async () => {
    const mem = await loadMemory();
    mem.appendPetMemory('main', { ts: 1, role: 'user', text: '闲聊' });
    mem.appendPetMemory('main#whisper', { ts: 2, role: 'user', text: '碎碎念' });
    // info 宿主实例存活时，其派生记忆不属于残留
    expect(mem.listResidualMemory(['main'])).toEqual([]);
    mem.clearResidualMemory(['main']);
    expect(mem.listPetMemory('main')).toHaveLength(1);
    expect(mem.listPetMemory('main#whisper')).toHaveLength(1);
    // info 宿主实例被删后，派生记忆一并视为残留并清理
    expect(mem.listResidualMemory([])).toEqual(
      expect.arrayContaining(['main', 'main#whisper']),
    );
    mem.clearResidualMemory([]);
    expect(mem.listPetMemory('main#whisper')).toEqual([]);
  });

  test('专属线程映射读写（重启后仍复用同一线程）', async () => {
    const mem = await loadMemory();
    expect(mem.getPetThreadId('main')).toBe('');
    mem.setPetThreadId('main', 'thread-1');
    expect(mem.getPetThreadId('main')).toBe('thread-1');
    // info 重新加载模块即模拟重启：映射仍在
    const reloaded = await loadMemory();
    expect(reloaded.getPetThreadId('main')).toBe('thread-1');
  });
});
