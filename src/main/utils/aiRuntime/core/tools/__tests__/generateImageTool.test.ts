/**
 * @jest-environment node
 */
// info generateImageTool 单元测试
// info 覆盖：schema 构建、字段校验、limitGenerateImageInputIds

import {
  buildGenerateImageSchema,
  generateImageInputSchema,
  limitGenerateImageInputIds,
} from '../generateImageTool';

// info schema 构建与基础属性
describe('generateImageTool - schema 构建', () => {
  // info buildGenerateImageSchema 返回 ZodObject
  it('buildGenerateImageSchema 应返回 ZodObject', () => {
    const schema = buildGenerateImageSchema();
    expect(schema).toBeDefined();
    expect(typeof schema.parse).toBe('function');
  });

  // info generateImageInputSchema 已定义
  it('generateImageInputSchema 应已定义', () => {
    expect(generateImageInputSchema).toBeDefined();
  });

  // info prompt 字段必填
  it('应接受包含 prompt 的有效输入', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'a cat' });
    expect(result.success).toBe(true);
  });

  // info 缺少 prompt 应失败
  it('缺少 prompt 应校验失败', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ size: '1024x1024' });
    expect(result.success).toBe(false);
  });

  // info 空字符串 prompt 应失败
  it('空字符串 prompt 应校验失败', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: '' });
    expect(result.success).toBe(false);
  });

  // info 超长 prompt 应失败
  it('超过 4000 字符的 prompt 应校验失败', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'a'.repeat(4001) });
    expect(result.success).toBe(false);
  });

  // info 4000 字符 prompt 应通过
  it('恰好 4000 字符的 prompt 应通过', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'a'.repeat(4000) });
    expect(result.success).toBe(true);
  });
});

// info 可选字段校验
describe('generateImageTool - 可选字段', () => {
  // info size 格式 WIDTHxHEIGHT
  it('应接受有效 size 格式', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'cat', size: '1024x1024' });
    expect(result.success).toBe(true);
  });

  // info 无效 size 格式应失败
  it('应拒绝无效 size 格式', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'cat', size: 'large' });
    expect(result.success).toBe(false);
  });

  // info model 可选字符串
  it('应接受可选 model 字段', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'cat', model: 'dall-e-3' });
    expect(result.success).toBe(true);
  });

  // info image_ids 可选数组
  it('应接受可选 image_ids 数组', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({
      prompt: 'edit this',
      image_ids: ['https://example.com/img.png'],
    });
    expect(result.success).toBe(true);
  });

  // info 空数组 image_ids 应失败（min(1)）
  it('空数组 image_ids 应校验失败', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'edit', image_ids: [] });
    expect(result.success).toBe(false);
  });

  // info strict 模式拒绝未知字段
  it('strict 模式应拒绝未知字段', () => {
    const schema = buildGenerateImageSchema();
    const result = schema.safeParse({ prompt: 'cat', unknown: 'val' });
    expect(result.success).toBe(false);
  });
});

// info limitGenerateImageInputIds
describe('generateImageTool - limitGenerateImageInputIds', () => {
  // info 超过上限时截断
  it('超过上限应截断为 1 个', () => {
    const ids = ['url1', 'url2', 'url3'];
    const result = limitGenerateImageInputIds(ids);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe('url1');
  });

  // info 未超过上限时原样返回
  it('未超过上限应原样返回', () => {
    const ids = ['url1'];
    const result = limitGenerateImageInputIds(ids);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe('url1');
  });

  // info 空数组原样返回
  it('空数组应返回空数组', () => {
    const result = limitGenerateImageInputIds([]);
    expect(result).toHaveLength(0);
  });
});

