/**
 * ChannelThreadService — 渠道线程解析与生命周期编排
 *
 * 负责把渠道会话绑定到 yuna 线程：存活则复用，失效则重建；
 * 工作区根只来自渠道配置或 userData 沙箱，禁止回落到 IDE 当前工作区。
 */

import { app } from 'electron';
import type { IdeChatRpcResp } from '../../ideAsync/chatRpc';
import { registerWindowRoot } from '../../ideAsync/workspaceWindowRoots';
import {
  channelThreadBindingStore,
  type ChannelThreadBindingStore,
} from './ChannelThreadBindingStore';
import {
  buildChannelThreadBindingKey,
  buildChannelThreadWindowId,
  channelWorkspaceIdentityOf,
  isChannelBindingExpired,
  resolveChannelThreadChatKind,
  resolveChannelWorkspaceRoot,
  type ChannelChatKind,
  type ChannelThreadBinding,
} from './channelThreadCore';

/** 线程解析入参 */
export interface ResolveChannelThreadInput {
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 显式聊天类型（缺省按渠道规则推断） */
  chatKind?: ChannelChatKind;
  /** 渠道配置的默认工作区 */
  defaultWorkspaceRoot?: string;
  /** 渠道配置的工作区候选列表 */
  workspaceRoots?: readonly string[];
}

/** 服务依赖（可注入以便单测） */
export interface ChannelThreadServiceDeps {
  /** 绑定存储 */
  bindingStore: ChannelThreadBindingStore;
  /** 无窗口聊天 RPC 分发 */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 线程是否仍存活 */
  isThreadAlive: (threadId: string) => Promise<boolean>;
  /** 注册渠道窗口工作区根 */
  registerWindowRoot: (yunaWinId: string, root: string) => void;
  /** 解析应用 userData 目录 */
  resolveUserDataDir: () => string;
  /** 时钟 */
  now: () => number;
}

/** 默认 RPC 分发：延迟加载聊天 RPC，避免模块初始化耦合 */
async function defaultRunChatRpcAction(
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<IdeChatRpcResp> {
  const { runChatRpcAction } = await import('../../ideAsync/chatRpc');
  return runChatRpcAction(action, args, yunaWinId);
}

/** 默认线程存活判定：读取聊天快照中的线程列表 */
async function defaultIsThreadAlive(threadId: string): Promise<boolean> {
  const { readChatSnapshotReadonly } = await import('../../ideAsync/chatRpc');
  return readChatSnapshotReadonly().threads.some((thread) => thread.id === threadId);
}

/** 构造默认依赖 */
function createDefaultDeps(): ChannelThreadServiceDeps {
  return {
    bindingStore: channelThreadBindingStore,
    runChatRpcAction: defaultRunChatRpcAction,
    isThreadAlive: defaultIsThreadAlive,
    registerWindowRoot,
    resolveUserDataDir: () => app.getPath('userData'),
    now: () => Date.now(),
  };
}

/** 渠道线程服务 */
export class ChannelThreadService {
  /** 合并后的依赖 */
  private readonly deps: ChannelThreadServiceDeps;

  /** 同一绑定的并发解析请求 */
  private readonly pending = new Map<string, Promise<ChannelThreadBinding>>();

  constructor(deps: Partial<ChannelThreadServiceDeps> = {}) {
    this.deps = { ...createDefaultDeps(), ...deps };
  }

  /** 校验并生成绑定 key */
  private buildKey(input: ResolveChannelThreadInput): string {
    const { channelType, accountId, externalChatId } = input;
    if (
      !channelType.trim() ||
      !accountId.trim() ||
      !externalChatId.trim()
    ) {
      throw new Error('渠道线程绑定参数不完整');
    }
    return buildChannelThreadBindingKey(channelType, accountId, externalChatId);
  }

  /** 解析工作区根并注册渠道窗口 */
  private prepareWorkspace(
    input: ResolveChannelThreadInput,
    key: string,
  ): { workspaceRoot: string; yunaWinId: string } {
    const workspaceRoot = resolveChannelWorkspaceRoot({
      defaultWorkspaceRoot: input.defaultWorkspaceRoot,
      workspaceRoots: input.workspaceRoots,
      userDataDir: this.deps.resolveUserDataDir(),
      bindingKey: key,
      channelType: input.channelType,
      accountId: input.accountId,
      chatKind: input.chatKind,
    });
    const yunaWinId = buildChannelThreadWindowId(
      input.channelType,
      input.accountId,
    );
    this.deps.registerWindowRoot(yunaWinId, workspaceRoot);
    return { workspaceRoot, yunaWinId };
  }

  /** 创建线程并写入绑定 */
  private async createAndBind(params: {
    input: ResolveChannelThreadInput;
    key: string;
    workspaceRoot: string;
    yunaWinId: string;
  }): Promise<ChannelThreadBinding> {
    const { input, key, workspaceRoot, yunaWinId } = params;
    const response = await this.deps.runChatRpcAction(
      'threads:create',
      [],
      yunaWinId,
    );
    const threadId = typeof response.id === 'string' ? response.id : '';
    if (!response.ok || !threadId) {
      throw new Error(`渠道线程创建失败: ${response.error ?? 'unknown'}`);
    }
    const now = this.deps.now();
    const binding: ChannelThreadBinding = {
      key,
      channelType: input.channelType.trim(),
      accountId: input.accountId.trim(),
      externalChatId: input.externalChatId.trim(),
      threadId,
      yunaWinId,
      workspaceRoot,
      workspaceIdentity: channelWorkspaceIdentityOf(workspaceRoot),
      chatKind: resolveChannelThreadChatKind(
        input.channelType,
        input.externalChatId,
        input.chatKind,
      ),
      createdAt: now,
      lastActiveAt: now,
      status: 'active',
    };
    this.deps.bindingStore.upsert(binding);
    return binding;
  }

  /** 内部解析：复用存活线程或创建新线程 */
  private async resolveInternal(
    input: ResolveChannelThreadInput,
    key: string,
  ): Promise<ChannelThreadBinding> {
    const now = this.deps.now();
    const { workspaceRoot, yunaWinId } = this.prepareWorkspace(input, key);
    const existing = this.deps.bindingStore.get(key);
    if (
      existing &&
      existing.status === 'active' &&
      !isChannelBindingExpired(existing, now) &&
      existing.workspaceIdentity === channelWorkspaceIdentityOf(workspaceRoot) &&
      (await this.deps.isThreadAlive(existing.threadId))
    ) {
      this.deps.bindingStore.touch(key, now);
      return { ...existing, lastActiveAt: now };
    }
    return this.createAndBind({ input, key, workspaceRoot, yunaWinId });
  }

  /** 解析或创建绑定：同 key 并发请求合并为一次线程创建 */
  async resolveOrCreate(
    input: ResolveChannelThreadInput,
  ): Promise<ChannelThreadBinding> {
    const key = this.buildKey(input);
    const pending = this.pending.get(key);
    if (pending) {
      return pending;
    }
    const promise = this.resolveInternal(input, key);
    this.pending.set(key, promise);
    try {
      return await promise;
    } finally {
      if (this.pending.get(key) === promise) {
        this.pending.delete(key);
      }
    }
  }

  /** 重置绑定（/new）：创建新线程，旧线程保留 */
  async reset(
    input: ResolveChannelThreadInput,
  ): Promise<ChannelThreadBinding> {
    const key = this.buildKey(input);
    // info 先等待同 key 的在途解析，避免重置后的绑定被旧请求覆盖
    const pending = this.pending.get(key);
    if (pending) {
      try {
        await pending;
      } catch {
        // info 在途解析失败不阻塞重置
      }
    }
    const { workspaceRoot, yunaWinId } = this.prepareWorkspace(input, key);
    return this.createAndBind({ input, key, workspaceRoot, yunaWinId });
  }

  /** 读取绑定 */
  getBinding(
    channelType: string,
    accountId: string,
    externalChatId: string,
  ): ChannelThreadBinding | null {
    return this.deps.bindingStore.getByChat(
      channelType,
      accountId,
      externalChatId,
    );
  }

  /** 删除渠道账号的全部绑定 */
  deleteByAccount(channelType: string, accountId: string): number {
    return this.deps.bindingStore.deleteByAccount(channelType, accountId);
  }

  /** 清理线程已不存在的绑定 */
  async pruneOrphans(): Promise<number> {
    const bindings = this.deps.bindingStore.list();
    const alive = new Set<string>();
    await Promise.all(
      bindings.map(async (binding) => {
        if (await this.deps.isThreadAlive(binding.threadId)) {
          alive.add(binding.threadId);
        }
      }),
    );
    return this.deps.bindingStore.pruneOrphans(alive);
  }
}

/** 默认单例 */
export const channelThreadService = new ChannelThreadService();
