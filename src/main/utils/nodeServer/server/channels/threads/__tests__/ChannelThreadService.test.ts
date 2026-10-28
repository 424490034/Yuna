// info 渠道线程服务测试：账号隔离、并发合并、线程重建、/new、账号清理与沙箱根

import path from 'node:path';
import {
  ChannelThreadBindingStore,
} from '../ChannelThreadBindingStore';
import {
  ChannelThreadService,
  type ChannelThreadServiceDeps,
} from '../ChannelThreadService';
import { MemoryThreadBindingBackend } from './helpers/memoryBackend';

/** 测试环境句柄 */
interface TestEnv {
  /** 被测服务 */
  service: ChannelThreadService;
  /** 绑定内存存储 */
  store: ChannelThreadBindingStore;
  /** 构造调用记录 */
  createCalls: string[];
  /** 删除调用记录 */
  deleteCalls: string[];
  /** 存活线程集合 */
  alive: Set<string>;
  /** 工作区注册记录 */
  registered: Array<{ winId: string; root: string }>;
}

/** 构造隔离的测试环境 */
function makeEnv(): TestEnv {
  const backend = new MemoryThreadBindingBackend();
  const store = new ChannelThreadBindingStore({ backend });
  const createCalls: string[] = [];
  const deleteCalls: string[] = [];
  const alive = new Set<string>();
  const registered: Array<{ winId: string; root: string }> = [];
  let seq = 0;
  const deps: Partial<ChannelThreadServiceDeps> = {
    bindingStore: store,
    // info 线程创建/删除走内存模拟，便于统计调用次数
    runChatRpcAction: async (action, args, yunaWinId) => {
      if (action === 'threads:create') {
        seq += 1;
        const id = `thread-${seq}`;
        createCalls.push(id);
        alive.add(id);
        return { ok: true, id, yunaWinId, args };
      }
      if (action === 'threads:delete') {
        const id = String(args[0] ?? '');
        deleteCalls.push(id);
        alive.delete(id);
        return { ok: true };
      }
      return { ok: false, error: 'unsupported-action' };
    },
    isThreadAlive: async (threadId) => alive.has(threadId),
    registerWindowRoot: (winId, root) => {
      registered.push({ winId, root });
    },
    resolveUserDataDir: () => 'C:/userData',
    now: () => 1000,
  };
  return {
    service: new ChannelThreadService(deps),
    store,
    createCalls,
    deleteCalls,
    alive,
    registered,
  };
}

describe('ChannelThreadService 解析与隔离', () => {
  it('同 chat 不同账号使用不同线程与绑定', async () => {
    const env = makeEnv();
    const first = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    const second = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-2',
      externalChatId: 'chat-1',
    });

    expect(first.threadId).not.toBe(second.threadId);
    expect(first.key).not.toBe(second.key);
    expect(env.createCalls).toHaveLength(2);
    expect(env.store.size()).toBe(2);
  });

  it('线程存活时复用既有绑定', async () => {
    const env = makeEnv();
    const first = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    const second = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });

    expect(second.threadId).toBe(first.threadId);
    expect(env.createCalls).toHaveLength(1);
  });

  it('并发 resolve 合并为同一次线程创建', async () => {
    const env = makeEnv();
    const input = {
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    };
    const [a, b, c] = await Promise.all([
      env.service.resolveOrCreate(input),
      env.service.resolveOrCreate(input),
      env.service.resolveOrCreate(input),
    ]);

    expect(a.threadId).toBe(b.threadId);
    expect(b.threadId).toBe(c.threadId);
    expect(env.createCalls).toHaveLength(1);
  });

  it('线程被删除后重新创建并覆盖绑定', async () => {
    const env = makeEnv();
    const first = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    env.alive.delete(first.threadId);

    const second = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });

    expect(second.threadId).not.toBe(first.threadId);
    expect(env.createCalls).toHaveLength(2);
    expect(
      env.store.getByChat('telegram', 'acc-1', 'chat-1')?.threadId,
    ).toBe(second.threadId);
  });

  it('/new 生成新线程且保留旧线程', async () => {
    const env = makeEnv();
    const first = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    const reset = await env.service.reset({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });

    expect(reset.threadId).not.toBe(first.threadId);
    expect(env.alive.has(first.threadId)).toBe(true);
    expect(env.deleteCalls).toHaveLength(0);
    expect(env.store.size()).toBe(1);
  });

  it('pruneOrphans 清理线程已删除的绑定', async () => {
    const env = makeEnv();
    const first = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-2',
    });
    env.alive.delete(first.threadId);

    expect(await env.service.pruneOrphans()).toBe(1);
    expect(env.store.size()).toBe(1);
  });

  it('deleteByAccount 清理该账号全部绑定', async () => {
    const env = makeEnv();
    await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-2',
    });
    await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-2',
      externalChatId: 'chat-1',
    });

    expect(env.service.deleteByAccount('telegram', 'acc-1')).toBe(2);
    expect(env.store.size()).toBe(1);
  });
});

describe('ChannelThreadService 工作区根', () => {
  it('未配置工作区时使用 userData 沙箱并注册渠道窗口', async () => {
    const env = makeEnv();
    const binding = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    const expectedRoot = path.join(
      'C:/userData',
      'yuna-channel-workspaces',
      'telegram_acc-1_chat-1',
    );

    expect(binding.workspaceRoot).toBe(expectedRoot);
    expect(env.registered).toContainEqual({
      winId: 'channel-win:telegram:acc-1',
      root: expectedRoot,
    });
  });

  it('配置默认工作区时优先使用且不回落 IDE 工作区', async () => {
    const env = makeEnv();
    const binding = await env.service.resolveOrCreate({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
      defaultWorkspaceRoot: 'D:/work/main',
      workspaceRoots: ['D:/work/api'],
    });

    expect(binding.workspaceRoot).toBe(path.resolve('D:/work/main'));
    expect(binding.workspaceIdentity).toBe('folder:d:/work/main');
    expect(env.registered[0]).toEqual({
      winId: 'channel-win:telegram:acc-1',
      root: path.resolve('D:/work/main'),
    });
  });
});
