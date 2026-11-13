/** 压缩前记忆召回快照：创建加载器后并发会话改写模块态不影响各自召回 */
jest.mock('./memoryRuntimeCore', () => {
  class MemoryRuntimeCore {
    /** 当前实例启动时固化的工作区 */
    private cwd?: string;

    /** 构造时不读取设置 */
    constructor() {}

    /** 运行时 id */
    get id(): string {
      return 'fake';
    }

    /** 记录启动工作区（召回时据此返回上下文） */
    start(options: { cwd: string; agentDir: string }): void {
      this.cwd = options.cwd;
    }

    /** 轮首提示钩子：不注入 */
    prepareFirstTurnPrompt(): Promise<undefined> {
      return Promise.resolve(undefined);
    }

    /** 系统提示段：固定文本 */
    buildDeveloperInstructions(): Promise<string> {
      return Promise.resolve('memory-prompt');
    }

    /** 压缩前上下文：回显启动工作区 */
    preCompactionContext(): Promise<string | undefined> {
      return Promise.resolve(this.cwd ? `cwd=${this.cwd}` : undefined);
    }
  }
  return {
    MemoryRuntimeCore,
    commitRecall: jest.fn(() => true),
    findPersistedRecall: jest.fn(() => undefined),
  };
});

import { buildMemoryPromptSection, createPreCompactionMemoryLoader } from './memoryTurnCore';

describe('memoryTurnCore 压缩前召回快照', () => {
  it('两个 loader 交错召回时各自使用创建时上下文', async () => {
    await buildMemoryPromptSection({ cwd: '/ws/a', agentDir: '/agent/a' });
    const loadA = createPreCompactionMemoryLoader(['a']);
    await buildMemoryPromptSection({ cwd: '/ws/b', agentDir: '/agent/b' });
    const loadB = createPreCompactionMemoryLoader(['b']);

    const [contextA, contextB] = await Promise.all([loadA(), loadB()]);

    expect(contextA).toBe('cwd=/ws/a');
    expect(contextB).toBe('cwd=/ws/b');
  });

  it('创建 loader 后再切换轮次，召回仍用创建时快照', async () => {
    await buildMemoryPromptSection({ cwd: '/ws/old', agentDir: '/agent/old' });
    const load = createPreCompactionMemoryLoader(['x']);
    await buildMemoryPromptSection({ cwd: '/ws/new', agentDir: '/agent/new' });

    await expect(load()).resolves.toBe('cwd=/ws/old');
  });
});
