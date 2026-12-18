/**
 * @jest-environment node
 */
/**
 * 官方工具桥纯文本模型 OCR 转换单测：图片转带坐标文本、失败降级与视觉路径不回归。
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { runOfficialToolCall } from '../cordisOfficialToolBridge';
import { bindDshRootContext } from '../dshSessionCompat';

jest.mock('../../../../chat/imageOcrLayoutRuntime', () => ({
  describeImageOcrForModel: jest.fn(),
}));

import { describeImageOcrForModel } from '../../../../chat/imageOcrLayoutRuntime';

const mockedDescribe = describeImageOcrForModel as jest.MockedFunction<
  typeof describeImageOcrForModel
>;

/** 绑定含执行结果与附件服务的假根上下文 */
function bindServices(execute: (input: unknown) => unknown, readImage: (attachment: unknown) => unknown): void {
  bindDshRootContext({
    get: (name: string) => {
      if (name === 'tools') return { execute };
      if (name === 'attachments') return { readImage };
      return undefined;
    },
  });
}

/** 构造只返回文本与图片的官方执行结果 */
function imageExecute(): (input: unknown) => unknown {
  return () => ({
    results: [
      {
        callId: 'c1',
        result: {
          isError: false,
          content: [
            { type: 'text', text: '前序文本' },
            { type: 'image', attachment: { id: 'att-1', mediaType: 'image/png' } },
          ],
        },
      },
    ],
  });
}

beforeEach(() => {
  mockedDescribe.mockReset();
});

afterEach(() => {
  bindDshRootContext(undefined);
});

describe('runOfficialToolCall imageTextOnly', () => {
  it('非视觉模型把图片块替换为带坐标 OCR 文本且不下发 media 块', async () => {
    const readImage = jest.fn(async () => ({ ref: { mediaType: 'image/png' }, data: new Uint8Array([1, 2, 3]) }));
    mockedDescribe.mockResolvedValue('<image_ocr width="2560" height="1032">\n[10,20,30,40] 按钮\n</image_ocr>');
    bindServices(imageExecute(), readImage);

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: { code: 'inspect(1)' },
      callId: 'c1',
      agent: {},
      imageTextOnly: true,
    });

    expect(mockedDescribe).toHaveBeenCalledWith({
      data: Buffer.from([1, 2, 3]),
      mediaType: 'image/png',
      signal: undefined,
    });
    expect(outcome.isError).toBe(false);
    expect(outcome.content).toEqual([
      { type: 'text', text: '前序文本' },
      { type: 'text', text: '<image_ocr width="2560" height="1032">\n[10,20,30,40] 按钮\n</image_ocr>' },
    ]);
  });

  it('OCR 返回空串时使用省略占位文本', async () => {
    mockedDescribe.mockResolvedValue('');
    bindServices(imageExecute(), async () => ({ ref: { mediaType: 'image/png' }, data: new Uint8Array([1]) }));

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
      imageTextOnly: true,
    });

    expect(outcome.content[1]).toEqual({
      type: 'text',
      text: '[image omitted: model does not support vision; OCR unavailable]',
    });
  });

  it('OCR 抛错时不中断工具结果并给出降级文本', async () => {
    mockedDescribe.mockRejectedValue(new Error('ocr boom'));
    bindServices(imageExecute(), async () => ({ ref: { mediaType: 'image/png' }, data: new Uint8Array([1]) }));

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
      imageTextOnly: true,
    });

    expect(outcome.isError).toBe(false);
    expect(outcome.content[0]).toEqual({ type: 'text', text: '前序文本' });
    expect(outcome.content[1]).toEqual({
      type: 'text',
      text: '[image omitted: model does not support vision; OCR unavailable]',
    });
  });

  it('附件读取失败时图片块降级为占位文本', async () => {
    bindServices(imageExecute(), async () => {
      throw new Error('attachment missing');
    });

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
      imageTextOnly: true,
    });

    expect(mockedDescribe).not.toHaveBeenCalled();
    expect(outcome.content[1]).toEqual({
      type: 'text',
      text: '[image omitted: model does not support vision; OCR unavailable]',
    });
  });

  it('视觉模型保持原有 media 块转换', async () => {
    const readImage = jest.fn(async () => ({ ref: { mediaType: 'image/webp' }, data: new Uint8Array([9, 8]) }));
    bindServices(imageExecute(), readImage);

    const outcome = await runOfficialToolCall({
      name: 'cua_run_code',
      args: {},
      callId: 'c1',
      agent: {},
    });

    expect(mockedDescribe).not.toHaveBeenCalled();
    expect(outcome.content[1]).toEqual({
      type: 'media',
      data: Buffer.from([9, 8]).toString('base64'),
      mediaType: 'image/webp',
    });
  });
});
