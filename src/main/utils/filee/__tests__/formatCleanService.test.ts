/**
 * formatCleanService 单测 — 清洗应用/守卫/前置临时副本
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../aiRuntime/core/types';
import { cleanText, preCleanSource } from '../formatCleanService';

jest.mock('ai', () => ({ generateText: jest.fn() }));
jest.mock('../../aiRuntime/core/modelFactory', () => ({ createLanguageModel: jest.fn(() => ({})) }));

/** 模拟模型输出 */
const mockedGenerate = generateText as unknown as jest.Mock;

/** 假模型配置 */
const MODEL = { modelId: 'fake' } as unknown as AIAssistantRuntimeConfig;

describe('cleanText', () => {
  beforeEach(() => {
    mockedGenerate.mockReset();
  });

  it('格式变化但内容一致时采用', async () => {
    mockedGenerate.mockResolvedValue({ text: '# 标题\n\n- 正文一\n- 正文二' });
    const result = await cleanText({
      text: '标题\n正文一\n正文二',
      mode: 'markdown',
      ext: 'md',
      modelConfig: MODEL,
    });
    expect(result.error).toBeUndefined();
    expect(result.applied).toBe(true);
    expect(result.text).toContain('# 标题');
  });

  it('内容被大幅删改时回退原文', async () => {
    mockedGenerate.mockResolvedValue({ text: '短' });
    const result = await cleanText({
      text: '这是一段足够长的正文内容，用于验证守卫会拒绝大幅改写。',
      mode: 'same-format',
      ext: 'txt',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.text).toContain('足够长');
  });

  it('整体代码围栏包裹时回退原文', async () => {
    mockedGenerate.mockResolvedValue({ text: '```\n# 标题\n正文\n```' });
    const result = await cleanText({
      text: '# 标题\n正文',
      mode: 'same-format',
      ext: 'md',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
  });

  it('超大文本直接跳过', async () => {
    const result = await cleanText({
      text: 'a'.repeat(200_001),
      mode: 'same-format',
      ext: 'txt',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('too-large');
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('超大 HTML 直接跳过', async () => {
    const result = await cleanText({
      text: `<p>${'a'.repeat(50_001)}</p>`,
      mode: 'same-format',
      ext: 'html',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('too-large-html');
  });
});

describe('preCleanSource', () => {
  beforeEach(() => {
    mockedGenerate.mockReset();
  });

  it('写入临时副本且不改原文件', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-clean-'));
    const tempDir = await mkdtemp(path.join(tmpdir(), 'yuna-clean-temp-'));
    try {
      const source = path.join(root, 'note.md');
      await writeFile(source, '标题\n正文', 'utf8');
      mockedGenerate.mockResolvedValue({ text: '# 标题\n\n正文' });
      const result = await preCleanSource({
        sourcePath: source,
        target: 'pdf',
        modelConfig: MODEL,
        tempDir,
        slot: 0,
      });
      expect(result.error).toBeUndefined();
      expect(result.applied).toBe(true);
      expect(result.path).not.toBe(source);
      expect(await readFile(source, 'utf8')).toBe('标题\n正文');
      expect(await readFile(result.path, 'utf8')).toContain('# 标题');
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('不适用阶段返回原路径', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-clean-'));
    const tempDir = await mkdtemp(path.join(tmpdir(), 'yuna-clean-temp-'));
    try {
      const source = path.join(root, 'a.pdf');
      await writeFile(source, 'pdf', 'utf8');
      const result = await preCleanSource({
        sourcePath: source,
        target: 'png',
        modelConfig: MODEL,
        tempDir,
        slot: 0,
      });
      expect(result).toEqual({ path: source, applied: false });
      expect(mockedGenerate).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
