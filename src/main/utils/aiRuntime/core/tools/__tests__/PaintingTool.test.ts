/**
 * @jest-environment node
 */
// info PaintingTool 单元测试
// info 覆盖：ToolEntry 结构、applies 双门控逻辑

// info mock painting 核心避免加载 AIControlModel/aiImageAgent 依赖链
jest.mock('../painting', () => ({
  GENERATE_IMAGE_DESCRIPTION: 'test painting description',
  generateImageFromPrompt: jest.fn(),
  paintingModelOutput: jest.fn(() => ({ type: 'text', value: 'mock' })),
  isPaintingError: jest.fn(),
  resolveConfiguredPaintingModel: jest.fn(),
}));

import { createGenerateImageToolEntry, GENERATE_IMAGE_TOOL_NAME } from '../builtins/PaintingTool';
import type { ToolApplyScope } from '../types';

// info 构造测试用 scope
function makeScope(overrides: Partial<ToolApplyScope> = {}): ToolApplyScope {
  return {
    featureType: 'desktop',
    ...overrides,
  };
}

// info ToolEntry 结构
describe('PaintingTool - ToolEntry 结构', () => {
  // info 工具名称
  it('工具名称应为 generate_image', () => {
    const entry = createGenerateImageToolEntry();
    expect(entry.name).toBe(GENERATE_IMAGE_TOOL_NAME);
    expect(entry.name).toBe('generate_image');
  });

  // info 命名空间
  it('命名空间应为 media', () => {
    const entry = createGenerateImageToolEntry();
    expect(entry.namespace).toBe('media');
  });

  // info 描述非空
  it('描述应为非空字符串', () => {
    const entry = createGenerateImageToolEntry();
    expect(entry.description.length).toBeGreaterThan(0);
  });

  // info defer 策略
  it('defer 应为 auto', () => {
    const entry = createGenerateImageToolEntry();
    expect(entry.defer).toBe('auto');
  });

  // info tool 实例已定义
  it('tool 实例应已定义', () => {
    const entry = createGenerateImageToolEntry();
    expect(entry.tool).toBeDefined();
  });

  // info applies 函数已定义
  it('applies 函数应已定义', () => {
    const entry = createGenerateImageToolEntry();
    expect(typeof entry.applies).toBe('function');
  });
});

// info applies 双门控
describe('PaintingTool - applies 双门控', () => {
  // info 无 paintingModel 时返回 false
  it('无 paintingModel 应返回 false', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope({ enableGenerateImage: true });
    expect(entry.applies?.(scope)).toBe(false);
  });

  // info enableGenerateImage 为 false 时返回 false
  it('enableGenerateImage 为 false 应返回 false', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope({ paintingModel: 'gpt-4o-image', enableGenerateImage: false });
    expect(entry.applies?.(scope)).toBe(false);
  });

  // info 两者均未设置时返回 false
  it('两者均未设置应返回 false', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope();
    expect(entry.applies?.(scope)).toBe(false);
  });

  // info 两者均满足时返回 true（扁平字段全局模式）
  it('paintingModel + enableGenerateImage 均满足应返回 true', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope({
      paintingModel: 'gpt-4o-image',
      enableGenerateImage: true,
    });
    expect(entry.applies?.(scope)).toBe(true);
  });

  // info assistant.settings 兜底兼容：仍可返回 true
  it('assistant.settings.enableGenerateImage 兜底应返回 true', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope({
      paintingModel: 'gpt-4o-image',
      assistant: { settings: { enableGenerateImage: true } },
    });
    expect(entry.applies?.(scope)).toBe(true);
  });

  // info paintingModel 为空字符串时返回 false
  it('paintingModel 为空字符串应返回 false', () => {
    const entry = createGenerateImageToolEntry();
    const scope = makeScope({
      paintingModel: '',
      enableGenerateImage: true,
    });
    expect(entry.applies?.(scope)).toBe(false);
  });
});

