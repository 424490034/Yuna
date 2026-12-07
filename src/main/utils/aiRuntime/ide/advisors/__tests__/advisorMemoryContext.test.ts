/**
 * advisor 记忆上下文单测 — 记忆块渲染、拼接顺序与摘要加载
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { MEMORY_DIR, MEMORY_ENTRYPOINT_NAME } from '../../memory/memdir';
import {
  ADVISOR_MEMORY_MAX_BYTES,
  buildAdvisorMemoryContextBlock,
  composeAdvisorSystemPrompt,
} from '../advisorContextCore';
import { loadAdvisorMemorySummary } from '../advisorContextLoader';

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'yuna-advisor-memory-'));
}

describe('buildAdvisorMemoryContextBlock', () => {
  it('空记忆返回空串', () => {
    expect(buildAdvisorMemoryContextBlock('')).toBe('');
    expect(buildAdvisorMemoryContextBlock('   \n ')).toBe('');
  });

  it('包裹标记并声明背景知识、可能过期与以对话为准', () => {
    const block = buildAdvisorMemoryContextBlock('- 项目使用 pnpm');
    expect(block).toContain('<memory-context>');
    expect(block).toContain('</memory-context>');
    expect(block).toContain('背景知识');
    expect(block).toContain('过期');
    expect(block).toContain('优先');
    expect(block).toContain('- 项目使用 pnpm');
  });

  it('遵守字节上限且不产生替换字符', () => {
    const block = buildAdvisorMemoryContextBlock('记忆'.repeat(2000), 512);
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThanOrEqual(512);
    expect(block).not.toContain('\uFFFD');
  });

  it('预算不足以容纳头尾时返回空串', () => {
    expect(buildAdvisorMemoryContextBlock('内容', 10)).toBe('');
  });

  it('默认上限对超长记忆生效', () => {
    const block = buildAdvisorMemoryContextBlock('a'.repeat(ADVISOR_MEMORY_MAX_BYTES * 2));
    expect(Buffer.byteLength(block, 'utf8')).toBeLessThanOrEqual(ADVISOR_MEMORY_MAX_BYTES);
  });
});

describe('composeAdvisorSystemPrompt（记忆块）', () => {
  it('记忆块追加在上下文块之后', () => {
    expect(
      composeAdvisorSystemPrompt({
        base: 'BASE',
        contextBlock: 'CTX',
        memoryBlock: 'MEM',
      }),
    ).toBe('BASE\n\nCTX\n\nMEM');
  });

  it('未传记忆块时保持旧行为', () => {
    expect(composeAdvisorSystemPrompt({ base: 'BASE', contextBlock: 'CTX' })).toBe(
      'BASE\n\nCTX',
    );
  });
});

describe('loadAdvisorMemorySummary', () => {
  it('缺失记忆返回空串', async () => {
    const root = await makeTempDir();
    try {
      expect(await loadAdvisorMemorySummary(root)).toBe('');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('读取 MEMORY.md 入口索引', async () => {
    const root = await makeTempDir();
    try {
      await mkdir(path.join(root, MEMORY_DIR), { recursive: true });
      await writeFile(
        path.join(root, MEMORY_DIR, MEMORY_ENTRYPOINT_NAME),
        '- [项目约定](project.md) - 使用 pnpm\n',
        'utf8',
      );
      expect(await loadAdvisorMemorySummary(root)).toBe('- [项目约定](project.md) - 使用 pnpm');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
