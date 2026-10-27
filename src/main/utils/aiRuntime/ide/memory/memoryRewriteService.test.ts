/**
 * 记忆 LLM 重写服务单测：真实落盘、LLM 失败规则降级、上限淘汰
 */

import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { appendMemoryNotes, MEMORY_DIR, scanMemoryTopicFiles } from './memdir';
import {
  createMemoryRetryBudget,
  type MemoryBoundedRetrySettings,
} from './memoryRetryCore';
import { consolidateMemoryDirectory, type MemoryRewriteGenerator } from './memoryRewriteService';

/** 读取主题文件正文（剥离 frontmatter） */
function bodyOf(raw: string): string {
  return /^---[\s\S]*?\n---\n\n([\s\S]*)$/.exec(raw)?.[1] ?? raw;
}

describe('记忆 LLM 重写服务', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-memory-rewrite-test', randomUUID());
    await fs.mkdir(root, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  /** 写入两条相近主题记忆 */
  async function seedConflictingNotes(): Promise<void> {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '旧构建命令',
        type: 'project',
        content: '构建命令: npm run build\n旧依赖: npm',
      },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await appendMemoryNotes(root, [
      {
        title: '构建命令约定',
        description: '新构建命令',
        type: 'project',
        content: '构建命令: pnpm run build\n新依赖: pnpm',
      },
    ]);
  }

  it('LLM 重写成功时覆盖目标文件并删除被归并文件', async () => {
    await seedConflictingNotes();
    const generate: MemoryRewriteGenerator = async () =>
      '{"title":"构建命令","description":"构建命令约定","type":"project","content":"构建命令: pnpm run build\\n依赖: pnpm"}';
    const stats = await consolidateMemoryDirectory({
      root,
      generate,
      options: { similarity: 0.4 },
    });
    expect(stats.rewritten).toBe(1);
    expect(stats.mergedFiles).toBe(1);
    expect(stats.llmCalls).toBe(1);
    expect(stats.fallbackUsed).toBe(0);
    const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
    expect(headers).toHaveLength(1);
    const raw = await fs.readFile(headers[0].filePath, 'utf-8');
    expect(raw).toContain('pnpm run build');
    expect(bodyOf(raw)).not.toContain('构建命令: npm run build');
  });

  it('LLM 抛错时降级规则合并并持久化', async () => {
    await seedConflictingNotes();
    const generate: MemoryRewriteGenerator = async () => {
      throw new Error('llm unavailable');
    };
    const stats = await consolidateMemoryDirectory({
      root,
      generate,
      options: { similarity: 0.4 },
    });
    expect(stats.fallbackUsed).toBe(1);
    expect(stats.llmFailures).toBe(1);
    const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
    expect(headers).toHaveLength(1);
    const body = bodyOf(await fs.readFile(headers[0].filePath, 'utf-8'));
    expect(body).toContain('构建命令: pnpm run build');
    expect(body).not.toContain('构建命令: npm run build');
    expect(body).toContain('旧依赖: npm');
    expect(body).toContain('新依赖: pnpm');
  });

  it('超长文件在 LLM 失败时按行上限截断持久化', async () => {
    const longBody = Array.from({ length: 40 }, (_, i) => `第 ${i} 行内容`).join('\n');
    await appendMemoryNotes(root, [
      { title: '长记忆', description: '超长正文', type: 'project', content: longBody },
    ]);
    const generate: MemoryRewriteGenerator = async () => {
      throw new Error('llm unavailable');
    };
    const stats = await consolidateMemoryDirectory({
      root,
      generate,
      options: { maxLines: 10 },
    });
    expect(stats.rewritten).toBe(1);
    const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
    const body = bodyOf(await fs.readFile(headers[0].filePath, 'utf-8'));
    expect(body.split('\n').filter((line) => line.trim().length > 0)).toHaveLength(10);
  });

  it('无重写候选时不调用 LLM', async () => {
    await appendMemoryNotes(root, [
      { title: '构建命令', description: '构建命令', type: 'project', content: '构建命令: pnpm run build' },
      { title: '测试框架', description: '测试框架', type: 'project', content: '单元测试使用 jest' },
    ]);
    const generate = jest.fn<ReturnType<MemoryRewriteGenerator>, Parameters<MemoryRewriteGenerator>>();
    const stats = await consolidateMemoryDirectory({
      root,
      generate,
      options: { similarity: 0.99, maxLines: 100 },
    });
    expect(generate).not.toHaveBeenCalled();
    expect(stats).toEqual({
      rewritten: 0,
      mergedFiles: 0,
      evicted: 0,
      llmCalls: 0,
      llmFailures: 0,
      fallbackUsed: 0,
    });
  });

  it('文件数超过上限时淘汰最旧条目', async () => {
    for (const [index, title] of ['甲主题', '乙主题', '丙主题'].entries()) {
      await appendMemoryNotes(root, [
        { title, description: `${title} 描述`, type: 'project', content: `${title} 内容` },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 5 - index));
    }
    const stats = await consolidateMemoryDirectory({
      root,
      options: { maxFiles: 2, similarity: 0.99, maxLines: 100 },
    });
    expect(stats.evicted).toBe(1);
    const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
    expect(headers).toHaveLength(2);
  });

  describe('有界重试（后台链路）', () => {
    /** 构造瞬时退避设置（注入即时等待并记录退避序列） */
    function makeRetrySettings(overrides: Partial<MemoryBoundedRetrySettings> = {}): {
      retry: MemoryBoundedRetrySettings;
      sleeps: number[];
    } {
      const sleeps: number[] = [];
      return {
        sleeps,
        retry: {
          baseDelayMs: 500,
          sleep: async (ms) => {
            sleeps.push(ms);
          },
          ...overrides,
        },
      };
    }

    /** 写入两组相近主题记忆（形成两个重写组） */
    async function seedTwoGroups(): Promise<void> {
      await appendMemoryNotes(root, [
        {
          title: '构建命令',
          description: '旧构建命令',
          type: 'project',
          content: '构建命令: npm run build\n旧依赖: npm',
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await appendMemoryNotes(root, [
        {
          title: '构建命令约定',
          description: '新构建命令',
          type: 'project',
          content: '构建命令: pnpm run build\n新依赖: pnpm',
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await appendMemoryNotes(root, [
        {
          title: '测试框架',
          description: '旧测试框架',
          type: 'project',
          content: '测试框架: jest\n断言: expect',
        },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await appendMemoryNotes(root, [
        {
          title: '测试框架约定',
          description: '新测试框架',
          type: 'project',
          content: '测试框架: vitest\n断言: expect',
        },
      ]);
    }

    it('瞬时失败后重试成功不降级', async () => {
      await seedConflictingNotes();
      const { retry, sleeps } = makeRetrySettings();
      let calls = 0;
      const generate: MemoryRewriteGenerator = async () => {
        calls += 1;
        if (calls === 1) {
          throw Object.assign(new Error('rate limited'), { status: 429 });
        }
        return '{"title":"构建命令","description":"构建命令约定","type":"project","content":"构建命令: pnpm run build"}';
      };
      const stats = await consolidateMemoryDirectory({ root, generate, retry, options: { similarity: 0.4 } });
      expect(stats.rewritten).toBe(1);
      expect(stats.fallbackUsed).toBe(0);
      expect(stats.llmFailures).toBe(0);
      expect(stats.llmCalls).toBe(1);
      expect(calls).toBe(2);
      expect(sleeps).toEqual([500]);
    });

    it('重试耗尽后触达确定性降级路径', async () => {
      await seedConflictingNotes();
      const { retry } = makeRetrySettings();
      let calls = 0;
      const generate: MemoryRewriteGenerator = async () => {
        calls += 1;
        throw Object.assign(new Error('rate limited'), { status: 429 });
      };
      const stats = await consolidateMemoryDirectory({ root, generate, retry, options: { similarity: 0.4 } });
      expect(calls).toBe(3);
      expect(stats.fallbackUsed).toBe(1);
      expect(stats.llmFailures).toBe(1);
      expect(stats.rewritten).toBe(1);
      const headers = await scanMemoryTopicFiles(path.join(root, MEMORY_DIR));
      const body = bodyOf(await fs.readFile(headers[0].filePath, 'utf-8'));
      expect(body).toContain('构建命令: pnpm run build');
      expect(body).toContain('旧依赖: npm');
    });

    it('重试预算跨重写组共享不重置', async () => {
      await seedTwoGroups();
      const { retry } = makeRetrySettings();
      let calls = 0;
      const generate: MemoryRewriteGenerator = async () => {
        calls += 1;
        throw Object.assign(new Error('rate limited'), { status: 429 });
      };
      const stats = await consolidateMemoryDirectory({
        root,
        generate,
        retry: { ...retry, budget: createMemoryRetryBudget(3) },
        options: { similarity: 0.4 },
      });
      // info 总预算固定：两组合计最多 3 次尝试，不因换组重置
      expect(calls).toBe(3);
      expect(stats.fallbackUsed).toBe(2);
      expect(stats.llmCalls).toBe(1);
      expect(stats.llmFailures).toBe(1);
    });

    it('信号已中止时零尝试直达确定性降级', async () => {
      await seedConflictingNotes();
      const controller = new AbortController();
      controller.abort();
      const { retry } = makeRetrySettings({ signal: controller.signal });
      const generate = jest.fn<ReturnType<MemoryRewriteGenerator>, Parameters<MemoryRewriteGenerator>>();
      const stats = await consolidateMemoryDirectory({ root, generate, retry, options: { similarity: 0.4 } });
      expect(generate).not.toHaveBeenCalled();
      expect(stats.fallbackUsed).toBe(1);
      expect(stats.llmCalls).toBe(0);
      expect(stats.llmFailures).toBe(0);
    });

    it('未注入重试设置时保持单次尝试语义', async () => {
      await seedConflictingNotes();
      let calls = 0;
      const generate: MemoryRewriteGenerator = async () => {
        calls += 1;
        throw Object.assign(new Error('rate limited'), { status: 429 });
      };
      const stats = await consolidateMemoryDirectory({ root, generate, options: { similarity: 0.4 } });
      expect(calls).toBe(1);
      expect(stats.fallbackUsed).toBe(1);
      expect(stats.llmFailures).toBe(1);
    });
  });
});
