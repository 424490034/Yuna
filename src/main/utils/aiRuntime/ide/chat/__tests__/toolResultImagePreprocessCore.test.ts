/**
 * @jest-environment node
 */
/**
 * toolResultImagePreprocessCore 单测：
 * - 预算内图片原样保留（不触发重编码）
 * - 超预算图片按 provider 预算重编码并回写 base64 与媒体类型
 * - data URL 前缀兼容、非法载荷与预处理失败保持原图不丢内容
 */
import type { ProviderImageBudgetIdentity } from '../../../core/providerImageBudgetCore';
import {
  preprocessToolResultImages,
  preprocessToolResultMediaBlocks,
  type ToolResultImagePreprocessor,
} from '../toolResultImagePreprocessCore';
import type { AgentToolResultContent } from '../structuredAssistantCore';

/** 通用 custom openai-completions 网关身份（单图原始字节预算 786,432） */
const customIdentity: ProviderImageBudgetIdentity = {
  vendorId: 'custom',
  apiProtocol: 'openai-completions',
  baseUrl: 'https://api.example.com/v1',
};

/** 构造指定原始字节数的 base64 图片块 */
function imageBlock(rawBytes: number, asDataUrl = false): AgentToolResultContent {
  const base64 = Buffer.alloc(rawBytes, 7).toString('base64');
  return [
    { type: 'text', text: '截图结果' },
    {
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/png',
        ...(asDataUrl ? { data: `data:image/png;base64,${base64}` } : { data: base64 }),
      },
    },
  ];
}

describe('preprocessToolResultImages', () => {
  it('预算内图片原样保留且不调用预处理器（返回原内容引用）', async () => {
    const content = imageBlock(1024);
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>();
    const result = await preprocessToolResultImages(content, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(result.content).toBe(content);
    expect(preprocessor).not.toHaveBeenCalled();
    expect(result.stats).toEqual({
      total: 1,
      processed: 0,
      skipped: 1,
      failed: 0,
      inputBytes: 1024,
      outputBytes: 1024,
    });
  });

  it('超预算图片重编码回写 base64、media_type 与别名媒体字段', async () => {
    const content: AgentToolResultContent = [
      { type: 'text', text: '截图结果' },
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          mediaType: 'image/png',
          data: Buffer.alloc(786_433, 3).toString('base64'),
        },
      },
    ];
    const converted = Buffer.from([1, 2, 3, 4]);
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>(async () => ({
      ok: true,
      mimeType: 'image/webp',
      buffer: converted,
      width: 16,
      height: 16,
      reencoded: true,
    }));
    const result = await preprocessToolResultImages(content, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(preprocessor).toHaveBeenCalledTimes(1);
    expect(preprocessor.mock.calls[0]?.[1]).toEqual({ providerIdentity: customIdentity });
    const blocks = result.content as Array<Record<string, unknown>>;
    const source = blocks[1]?.source as Record<string, unknown>;
    expect(source.data).toBe(converted.toString('base64'));
    expect(source.media_type).toBe('image/webp');
    expect(source.mediaType).toBe('image/webp');
    expect(result.stats).toEqual({
      total: 1,
      processed: 1,
      skipped: 0,
      failed: 0,
      inputBytes: 786_433,
      outputBytes: 4,
    });
  });

  it('data URL 载荷按解码原始字节判定并兼容识别', async () => {
    const content = imageBlock(786_433, true);
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>(async () => ({
      ok: true,
      mimeType: 'image/jpeg',
      buffer: Buffer.from([9, 8, 7]),
      width: 8,
      height: 8,
      reencoded: true,
    }));
    const result = await preprocessToolResultImages(content, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(preprocessor).toHaveBeenCalledTimes(1);
    expect(result.stats.processed).toBe(1);
    const blocks = result.content as Array<Record<string, unknown>>;
    const source = blocks[1]?.source as Record<string, unknown>;
    expect(source.data).toBe(Buffer.from([9, 8, 7]).toString('base64'));
    expect(source.media_type).toBe('image/jpeg');
  });

  it('预处理失败或非法载荷保持原图不丢内容', async () => {
    const oversized = imageBlock(786_433);
    const invalid: AgentToolResultContent = [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: '***' } },
    ];
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>(async () => ({
      ok: false,
      kind: 'decode_failed',
      detail: 'bad',
    }));
    const failed = await preprocessToolResultImages(oversized, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(failed.content).toBe(oversized);
    expect(failed.stats.failed).toBe(1);
    const invalidResult = await preprocessToolResultImages(invalid, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(invalidResult.content).toBe(invalid);
    expect(invalidResult.stats.failed).toBe(1);
  });

  it('字符串或空内容原样返回且不统计图片', async () => {
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>();
    const result = await preprocessToolResultImages('纯文本', preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(result.content).toBe('纯文本');
    expect(result.stats.total).toBe(0);
    expect(preprocessor).not.toHaveBeenCalled();
  });
});

describe('preprocessToolResultMediaBlocks', () => {
  it('预算内媒体块与文本块原样保留（返回原数组引用）', async () => {
    const blocks = [
      { type: 'text', text: '截图结果' },
      { type: 'media', data: Buffer.alloc(1024, 7).toString('base64'), mediaType: 'image/png' },
    ];
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>();
    const result = await preprocessToolResultMediaBlocks(blocks, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(result.blocks).toBe(blocks);
    expect(result.changed).toBe(false);
    expect(preprocessor).not.toHaveBeenCalled();
    expect(result.stats).toEqual({
      total: 1,
      processed: 0,
      skipped: 1,
      failed: 0,
      inputBytes: 1024,
      outputBytes: 1024,
    });
  });

  it('超预算媒体块重编码回写 base64 与 mediaType 并保留其他字段', async () => {
    const blocks = [
      { type: 'text', text: '截图结果' },
      {
        type: 'media',
        data: Buffer.alloc(786_433, 3).toString('base64'),
        mediaType: 'image/png',
        extra: 'keep',
      },
    ];
    const converted = Buffer.from([1, 2, 3, 4]);
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>(async () => ({
      ok: true,
      mimeType: 'image/jpeg',
      buffer: converted,
      width: 16,
      height: 16,
      reencoded: true,
    }));
    const result = await preprocessToolResultMediaBlocks(blocks, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(result.changed).toBe(true);
    expect(preprocessor).toHaveBeenCalledTimes(1);
    expect(preprocessor.mock.calls[0]?.[1]).toEqual({ providerIdentity: customIdentity });
    expect(result.blocks[0]).toBe(blocks[0]);
    expect(result.blocks[1]).toEqual({
      type: 'media',
      data: converted.toString('base64'),
      mediaType: 'image/jpeg',
      extra: 'keep',
    });
    expect(result.stats).toEqual({
      total: 1,
      processed: 1,
      skipped: 0,
      failed: 0,
      inputBytes: 786_433,
      outputBytes: 4,
    });
  });

  it('预处理失败或非法载荷保持原图不丢内容', async () => {
    const oversized = {
      type: 'media',
      data: Buffer.alloc(786_433, 5).toString('base64'),
      mediaType: 'image/png',
    };
    const invalid = { type: 'media', data: '***', mediaType: 'image/png' };
    const blocks = [oversized, invalid];
    const preprocessor = jest.fn<ReturnType<ToolResultImagePreprocessor>, Parameters<ToolResultImagePreprocessor>>(async () => ({
      ok: false,
      kind: 'decode_failed',
      detail: 'bad',
    }));
    const result = await preprocessToolResultMediaBlocks(blocks, preprocessor, {
      providerIdentity: customIdentity,
    });
    expect(result.blocks).toBe(blocks);
    expect(result.changed).toBe(false);
    expect(result.stats.total).toBe(2);
    expect(result.stats.failed).toBe(2);
  });
});
