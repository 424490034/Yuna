/**
 * @jest-environment node
 */
// info painting 单元测试
// info 覆盖：paintingModelOutput、isPaintingError、resolveConfiguredPaintingModel、generateImageFromPrompt

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn(),
    silly: jest.fn(),
  },
}));

// info mock AIControlModel 隔离配置读取
jest.mock('../../../../nodeServer/store/ai/control', () => ({
  AIControlModel: {
    query: jest.fn(),
  },
}));

// info mock aiImageAgent 隔离图像生成服务
jest.mock('../../../../ai/aiImage', () => ({
  aiImageAgent: {
    generateImage: jest.fn(),
  },
}));

import {
  paintingModelOutput,
  isPaintingError,
  resolveConfiguredPaintingModel,
  generateImageFromPrompt,
  PAINTING_MODEL_NOT_CONFIGURED_NOTE,
  PAINTING_ERROR_NOTE,
  type PaintingResult,
  type PaintingError,
} from '../painting';
import { AIControlModel } from '../../../../nodeServer/store/ai/control';
import { aiImageAgent } from '../../../../ai/aiImage';

// info 取被 mock 模块的引用
const mockedQuery = AIControlModel.query as jest.MockedFunction<typeof AIControlModel.query>;
const mockedGenerateImage = aiImageAgent.generateImage as jest.MockedFunction<typeof aiImageAgent.generateImage>;

// info paintingModelOutput 测试
describe('painting - paintingModelOutput', () => {
  // info 错误结果转换为文本
  it('错误结果应转换为文本', () => {
    const errorResult: PaintingResult = { error: '失败信息' };
    const output = paintingModelOutput(errorResult);
    expect(output.type).toBe('text');
    expect(output.value).toBe('失败信息');
  });

  // info 空数组提示
  it('空数组应返回无图像提示', () => {
    const output = paintingModelOutput([]);
    expect(output.type).toBe('text');
    expect(output.value).toContain('no images');
  });

  // info 成功结果列出 URL
  it('成功结果应列出图像 URL', () => {
    const successResult: PaintingResult = [
      { url: 'https://example.com/1.png' },
      { url: 'https://example.com/2.png' },
    ];
    const output = paintingModelOutput(successResult);
    expect(output.type).toBe('text');
    expect(output.value).toContain('Generated 2 image(s)');
    expect(output.value).toContain('https://example.com/1.png');
    expect(output.value).toContain('https://example.com/2.png');
  });
});

// info isPaintingError 测试
describe('painting - isPaintingError', () => {
  // info 错误对象返回 true
  it('错误对象应返回 true', () => {
    const errorResult: PaintingError = { error: 'err' };
    expect(isPaintingError(errorResult)).toBe(true);
  });

  // info 数组返回 false
  it('数组应返回 false', () => {
    const successResult = [{ url: 'https://example.com/1.png' }];
    expect(isPaintingError(successResult)).toBe(false);
  });

  // info 空数组返回 false
  it('空数组应返回 false', () => {
    expect(isPaintingError([])).toBe(false);
  });
});

// info resolveConfiguredPaintingModel 测试
describe('painting - resolveConfiguredPaintingModel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 未配置 imageModelId 时返回 null
  it('imageModelId 为空应返回 null', () => {
    mockedQuery.mockReturnValue({ imageModelId: '' } as never);
    expect(resolveConfiguredPaintingModel()).toBeNull();
  });

  // info 配置了 imageModelId 时返回模型信息
  it('imageModelId 非空应返回模型信息', () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    const result = resolveConfiguredPaintingModel();
    expect(result).not.toBeNull();
    expect(result?.modelId).toBe('gpt-4o-image');
  });
});

// info generateImageFromPrompt 测试
describe('painting - generateImageFromPrompt', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 未配置模型时返回错误
  it('未配置模型应返回 PAINTING_MODEL_NOT_CONFIGURED_NOTE', async () => {
    mockedQuery.mockReturnValue({ imageModelId: '' } as never);
    const result = await generateImageFromPrompt({ prompt: 'cat' });
    expect(isPaintingError(result)).toBe(true);
    if (isPaintingError(result)) {
      expect(result.error).toBe(PAINTING_MODEL_NOT_CONFIGURED_NOTE);
    }
  });

  // info 配置模型后调用 aiImageAgent.generateImage
  it('配置模型后应调用 aiImageAgent.generateImage', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    mockedGenerateImage.mockResolvedValue(['https://example.com/result.png']);

    const result = await generateImageFromPrompt({ prompt: 'a cat' });

    expect(mockedGenerateImage).toHaveBeenCalledWith(
      'a cat',
      { model: 'gpt-4o-image', size: undefined },
      undefined,
    );
    expect(isPaintingError(result)).toBe(false);
    if (!isPaintingError(result)) {
      expect(result).toHaveLength(1);
      expect(result[0].url).toBe('https://example.com/result.png');
    }
  });

  // info input.model 覆盖全局配置
  it('input.model 应覆盖全局配置', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'default-model' } as never);
    mockedGenerateImage.mockResolvedValue(['https://example.com/result.png']);

    await generateImageFromPrompt({ prompt: 'cat', model: 'custom-model' });

    expect(mockedGenerateImage).toHaveBeenCalledWith(
      'cat',
      { model: 'custom-model', size: undefined },
      undefined,
    );
  });

  // info input.size 传递给生成服务
  it('input.size 应传递给生成服务', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    mockedGenerateImage.mockResolvedValue(['https://example.com/result.png']);

    await generateImageFromPrompt({ prompt: 'cat', size: '1024x1024' });

    expect(mockedGenerateImage).toHaveBeenCalledWith(
      'cat',
      { model: 'gpt-4o-image', size: '1024x1024' },
      undefined,
    );
  });

  // info 生成返回空 URL 时返回错误
  it('生成返回空 URL 应返回 PAINTING_ERROR_NOTE', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    mockedGenerateImage.mockResolvedValue([]);

    const result = await generateImageFromPrompt({ prompt: 'cat' });
    expect(isPaintingError(result)).toBe(true);
    if (isPaintingError(result)) {
      expect(result.error).toBe(PAINTING_ERROR_NOTE);
    }
  });

  // info 生成服务抛出异常时返回错误
  it('生成服务抛出异常应返回 PAINTING_ERROR_NOTE', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    mockedGenerateImage.mockRejectedValue(new Error('provider error'));

    const result = await generateImageFromPrompt({ prompt: 'cat' });
    expect(isPaintingError(result)).toBe(true);
    if (isPaintingError(result)) {
      expect(result.error).toBe(PAINTING_ERROR_NOTE);
    }
  });

  // info 取消信号应原样抛出
  it('取消信号导致的 AbortError 应原样抛出', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    mockedGenerateImage.mockRejectedValue(abortErr);

    await expect(generateImageFromPrompt({ prompt: 'cat' })).rejects.toThrow('Aborted');
  });

  // info 预先 abort 的信号应原样抛出
  it('预先 abort 的信号应原样抛出', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    const controller = new AbortController();
    controller.abort();

    mockedGenerateImage.mockImplementation(() => {
      if (controller.signal.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      return Promise.resolve(['url']);
    });

    await expect(
      generateImageFromPrompt({ prompt: 'cat' }, controller.signal),
    ).rejects.toThrow('Aborted');
  });

  // info 编辑模式传入 image_ids
  it('编辑模式应将 image_ids 作为 images 传递', async () => {
    mockedQuery.mockReturnValue({ imageModelId: 'gpt-4o-image' } as never);
    mockedGenerateImage.mockResolvedValue(['https://example.com/edited.png']);

    const result = await generateImageFromPrompt({
      prompt: 'make it blue',
      image_ids: ['https://example.com/original.png'],
    });

    expect(mockedGenerateImage).toHaveBeenCalledWith(
      'make it blue',
      { model: 'gpt-4o-image', size: undefined },
      ['https://example.com/original.png'],
    );
    expect(isPaintingError(result)).toBe(false);
  });
});

