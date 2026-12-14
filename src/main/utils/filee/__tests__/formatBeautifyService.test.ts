/**
 * formatBeautifyService 单测 — 模型解析、大纲提炼、产物落盘与 CLI 临时源
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { generateText } from 'ai';

import { resolveIdeAuxiliaryModelSelection } from '../../aiRuntime/ide/chat/ideChatService';
import type { AIAssistantRuntimeConfig } from '../../aiRuntime/core/types';
import { getFileeSettings } from '../fileeSettings';
import {
  beautifyText,
  createBeautifyTempDir,
  prepareBeautifiedSource,
  removeBeautifyTempDir,
  resolveFormatBeautifyModelConfig,
} from '../formatBeautifyService';

jest.mock('ai', () => ({ generateText: jest.fn() }));
jest.mock('../../aiRuntime/core/modelFactory', () => ({ createLanguageModel: jest.fn(() => ({})) }));
jest.mock('../fileeSettings', () => ({
  getFileeSettings: jest.fn(() => ({ beautifyEnabled: true })),
}));
jest.mock('../../aiRuntime/ide/chat/ideChatService', () => ({
  resolveIdeAuxiliaryModelSelection: jest.fn(),
}));

/** 模拟模型输出 */
const mockedGenerate = generateText as unknown as jest.Mock;

/** 模拟角色模型解析 */
const mockedResolveRole = resolveIdeAuxiliaryModelSelection as unknown as jest.Mock;

/** 模拟设置读取 */
const mockedSettings = getFileeSettings as unknown as jest.Mock;

/** 假模型配置 */
const MODEL = { modelId: 'fake' } as unknown as AIAssistantRuntimeConfig;

/** 具备足够长度的测试原文（满足守卫最短长度与膨胀比要求） */
const LONG_SOURCE = '这是用于测试内容美化的原文段落，包含业务结论、关键数据与背景说明。\n'.repeat(6);

/** 结构化大纲样例（长度足以通过最短输出校验） */
const OUTLINE = '# 标题\n\n## 要点\n- 要点一\n- 要点二\n- 要点三';

/** 假角色解析结果 */
function selection(
  entryId: string,
  explicit: boolean,
): { entryId: string; displayName: string; explicit: boolean; config: AIAssistantRuntimeConfig } {
  return { entryId, displayName: entryId, explicit, config: MODEL };
}

describe('resolveFormatBeautifyModelConfig', () => {
  beforeEach(() => {
    mockedResolveRole.mockReset();
    mockedSettings.mockReturnValue({ beautifyEnabled: true });
  });

  it('开关关闭时返回 null', async () => {
    mockedSettings.mockReturnValue({ beautifyEnabled: false });
    await expect(resolveFormatBeautifyModelConfig('task-1')).resolves.toBeNull();
  });

  it('显式配置 formatBeautify 优先', async () => {
    mockedResolveRole.mockImplementation((role: string) =>
      role === 'formatBeautify' ? selection('beautify-entry', true) : selection('clean-entry', true),
    );
    await expect(resolveFormatBeautifyModelConfig('task-1')).resolves.toBe(MODEL);
  });

  it('未显式配置时回退显式 formatClean', async () => {
    mockedResolveRole.mockImplementation((role: string) =>
      role === 'formatBeautify' ? selection('beautify-entry', false) : selection('clean-entry', true),
    );
    await expect(resolveFormatBeautifyModelConfig('task-1')).resolves.toBe(MODEL);
  });

  it('两者均无显式配置时回退默认模型', async () => {
    mockedResolveRole.mockImplementation(() => selection('default-entry', false));
    await expect(resolveFormatBeautifyModelConfig('task-1')).resolves.toBe(MODEL);
  });

  it('全部不可用返回 null', async () => {
    mockedResolveRole.mockReturnValue(null);
    await expect(resolveFormatBeautifyModelConfig('task-1')).resolves.toBeNull();
  });
});

describe('beautifyText', () => {
  beforeEach(() => {
    mockedGenerate.mockReset();
  });

  it('结构化输出被采用', async () => {
    mockedGenerate.mockResolvedValue({
      text: '# 总览\n\n## 要点\n- 关键结论一\n- 关键结论二',
    });
    const result = await beautifyText({
      text: LONG_SOURCE,
      ext: 'md',
      targetExt: 'pptx',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(true);
    expect(result.outline).toContain('## 要点');
  });

  it('缺结构时回退原文', async () => {
    mockedGenerate.mockResolvedValue({ text: '只有一段散文本，没有任何标题或列表结构。' });
    const result = await beautifyText({
      text: LONG_SOURCE,
      ext: 'md',
      targetExt: 'docx',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.outline).toBe(LONG_SOURCE);
  });

  it('空正文直接跳过且不调用模型', async () => {
    const result = await beautifyText({
      text: '   ',
      ext: 'md',
      targetExt: 'docx',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('empty');
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('超大正文直接跳过', async () => {
    const result = await beautifyText({
      text: 'a'.repeat(400_001),
      ext: 'txt',
      targetExt: 'docx',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('too-large');
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('模型异常时回退原文', async () => {
    mockedGenerate.mockRejectedValue(new Error('provider down'));
    const result = await beautifyText({
      text: LONG_SOURCE,
      ext: 'md',
      targetExt: 'docx',
      modelConfig: MODEL,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('provider down');
  });

  it('长文分段提炼并在超限时合并', async () => {
    const line = `${'- 原文条目'.padEnd(50, '字')}\n`;
    const text = line.repeat(400);
    // info 两段提炼后再执行一次合并
    mockedGenerate
      .mockResolvedValueOnce({ text: `# 段一\n${'- 条目一\n'.repeat(2400)}` })
      .mockResolvedValueOnce({ text: `# 段二\n${'- 条目二\n'.repeat(2400)}` })
      .mockResolvedValueOnce({ text: `# 合并\n${'- 条目\n'.repeat(100)}` });
    const result = await beautifyText({
      text,
      ext: 'md',
      targetExt: 'docx',
      modelConfig: MODEL,
    });
    expect(mockedGenerate).toHaveBeenCalledTimes(3);
    expect(result.applied).toBe(true);
    expect(result.outline).toContain('合并');
  });
});

describe('prepareBeautifiedSource', () => {
  let root = '';
  let tempDir = '';

  beforeEach(async () => {
    mockedGenerate.mockReset();
    mockedSettings.mockReturnValue({ beautifyEnabled: true });
    root = await mkdtemp(path.join(tmpdir(), 'yuna-beautify-'));
    tempDir = await mkdtemp(path.join(tmpdir(), 'yuna-beautify-temp-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(tempDir, { recursive: true, force: true });
  });

  it('文本源转 pptx 写出直接产物', async () => {
    const source = path.join(root, 'outline.md');
    await writeFile(source, LONG_SOURCE, 'utf8');
    mockedGenerate.mockResolvedValue({
      text: '# 年度总结\n\n## 增长\n- 收入增长 30%\n- 用户增长 20%\n\n## 计划\n- 扩展海外市场\n- 优化交付流程',
    });
    const result = await prepareBeautifiedSource({
      sourcePath: source,
      target: 'pptx',
      modelConfig: MODEL,
      tempDir,
      slot: 0,
    });
    expect(result.applied).toBe(true);
    expect(result.directOutput).toBeTruthy();
    // info 封面页 + 两个二级标题页
    expect(result.slides).toBe(3);
    const content = await readFile(result.directOutput as string);
    // info pptx 为 zip 容器，PK 头可校验产物真实写出
    expect(content.subarray(0, 2).toString()).toBe('PK');
    // info 原文件保持不变
    expect(await readFile(source, 'utf8')).toBe(LONG_SOURCE);
  });

  it('文本源转 docx 写出直接产物', async () => {
    const source = path.join(root, 'note.md');
    await writeFile(source, LONG_SOURCE, 'utf8');
    mockedGenerate.mockResolvedValue({ text: OUTLINE });
    const result = await prepareBeautifiedSource({
      sourcePath: source,
      target: 'docx',
      modelConfig: MODEL,
      tempDir,
      slot: 1,
    });
    expect(result.applied).toBe(true);
    const content = await readFile(result.directOutput as string);
    expect(content.subarray(0, 2).toString()).toBe('PK');
  });

  it('文本源转 Markdown 直接写出大纲', async () => {
    const source = path.join(root, 'plain.txt');
    await writeFile(source, LONG_SOURCE, 'utf8');
    mockedGenerate.mockResolvedValue({ text: OUTLINE });
    const result = await prepareBeautifiedSource({
      sourcePath: source,
      target: 'md',
      modelConfig: MODEL,
      tempDir,
      slot: 2,
    });
    expect(result.applied).toBe(true);
    expect(await readFile(result.directOutput as string, 'utf8')).toContain('# 标题');
  });

  it('文档目标生成 CLI 临时 Markdown 源', async () => {
    const source = path.join(root, 'note.md');
    await writeFile(source, LONG_SOURCE, 'utf8');
    mockedGenerate.mockResolvedValue({ text: OUTLINE });
    const result = await prepareBeautifiedSource({
      sourcePath: source,
      target: 'pdf',
      modelConfig: MODEL,
      tempDir,
      slot: 3,
    });
    expect(result.applied).toBe(true);
    expect(result.cliSource).toBeTruthy();
    expect((result.cliSource as string).toLowerCase().endsWith('.md')).toBe(true);
    expect(await readFile(result.cliSource as string, 'utf8')).toContain('要点一');
  });

  it('不适用目标直接返回未应用', async () => {
    const source = path.join(root, 'note.md');
    await writeFile(source, LONG_SOURCE, 'utf8');
    const result = await prepareBeautifiedSource({
      sourcePath: source,
      target: 'png',
      modelConfig: MODEL,
      tempDir,
      slot: 4,
    });
    expect(result.applied).toBe(false);
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('源文件不可读时返回抽取失败', async () => {
    const result = await prepareBeautifiedSource({
      sourcePath: path.join(root, 'missing.md'),
      target: 'docx',
      modelConfig: MODEL,
      tempDir,
      slot: 5,
    });
    expect(result.applied).toBe(false);
    expect(result.error).toBe('extract-read-failed');
  });
});

describe('临时目录', () => {
  it('创建后可删除', async () => {
    const dir = await createBeautifyTempDir('task-temp-1');
    await expect(readFile(path.join(dir, 'nope'))).rejects.toBeTruthy();
    await removeBeautifyTempDir(dir);
  });
});
