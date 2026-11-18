/**
 * generate_image 生成结果落盘接线单测
 *
 * @jest-environment node
 */

jest.mock('../painting', () => ({
  GENERATE_IMAGE_DESCRIPTION: 'test painting description',
  generateImageFromPrompt: jest.fn(),
  paintingModelOutput: jest.fn(() => ({ type: 'text', value: 'mock' })),
  isPaintingError: (value: unknown) => !Array.isArray(value),
  resolveConfiguredPaintingModel: jest.fn(),
}));

import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createGenerateImageToolEntry } from '../builtins/PaintingTool';
import { generateImageFromPrompt, type PaintingFile } from '../painting';

/** 1x1 PNG 字节 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** mock 生成函数 */
const mockedGenerate = generateImageFromPrompt as jest.MockedFunction<typeof generateImageFromPrompt>;

afterAll(async () => {
  await rm(path.join(os.tmpdir(), 'yuna-generated-images'), { recursive: true, force: true });
});

describe('generate_image 落盘接线', () => {
  it('生成成功后写入本地临时目录并返回路径', async () => {
    mockedGenerate.mockResolvedValue([
      { url: `data:image/png;base64,${TINY_PNG.toString('base64')}` },
    ]);
    const entry = createGenerateImageToolEntry();
    const execute = entry.tool.execute as unknown as (
      input: unknown,
      options?: unknown,
    ) => Promise<PaintingFile[]>;

    const result = await execute({ prompt: '一只猫' });

    expect(result).toHaveLength(1);
    expect(result[0].path).toBeTruthy();
    expect(path.extname(result[0].path ?? '')).toBe('.png');
    expect(existsSync(result[0].path ?? '')).toBe(true);
  });
});
