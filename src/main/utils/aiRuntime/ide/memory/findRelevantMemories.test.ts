// info findRelevantMemories 集成单测：无辅助模型配置时启发式召回、记忆域未初始化零召回
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { appendMemoryNotes } from './memdir';
import { buildRelevantMemoryContext } from './findRelevantMemories';

describe('findRelevantMemories — 无辅助模型配置启发式召回', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-recall-test', randomUUID());
    await fs.mkdir(root, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('config 缺省时仍按启发式召回并组装记忆块', async () => {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
    ]);
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: 'pnpm 构建命令是什么',
    });
    expect(block).toContain('Relevant memories');
    expect(block).toContain('使用 pnpm run build 构建。');
  });

  it('记忆域未初始化（无 MEMORY.md 入口）零召回', async () => {
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: '任意查询',
    });
    expect(block).toBe('');
  });
});
