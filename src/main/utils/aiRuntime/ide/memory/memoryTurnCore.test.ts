/** 压缩前记忆召回快照：创建加载器后并发会话改写模块态不影响各自召回 */
jest.mock('./memoryRuntimeCore', () => {
  class MemoryRuntimeCore {
    /** 当前实例启动时固化的工作区 */
    private cwd?: string;

    /** 当前实例启动时固化的任务深度 */
    private taskDepth = 0;

    /** 构造时不读取设置 */
    constructor() {}

    /** 运行时 id */
    get id(): string {
      return 'fake';
    }

    /** 记录启动工作区与任务深度（召回时据此返回上下文） */
    start(options: { cwd: string; agentDir: string; taskDepth?: number }): void {
      this.cwd = options.cwd;
      this.taskDepth = options.taskDepth ?? 0;
    }

    /** 轮首提示钩子：不注入 */
    prepareFirstTurnPrompt(): Promise<undefined> {
      return Promise.resolve(undefined);
    }

    /** 系统提示段：回显任务深度 */
    buildDeveloperInstructions(): Promise<string> {
      return Promise.resolve(`memory-prompt:${this.taskDepth}`);
    }

    /** 压缩前上下文：回显启动工作区与任务深度 */
    preCompactionContext(): Promise<string | undefined> {
      if (!this.cwd) return Promise.resolve(undefined);
      return Promise.resolve(
        this.taskDepth > 0 ? `cwd=${this.cwd};depth=${this.taskDepth}` : `cwd=${this.cwd}`,
      );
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

  it('任务深度透传到运行时与压缩前快照', async () => {
    await expect(
      buildMemoryPromptSection({ cwd: '/ws/sub', agentDir: '/agent/sub', taskDepth: 2 }),
    ).resolves.toBe('memory-prompt:2');
    const load = createPreCompactionMemoryLoader(['x']);
    const context = await load();
    expect(context).toBe('cwd=/ws/sub;depth=2');
  });
});

