/**
 * @jest-environment node
 */
// info ReadFileTool 单元测试
// info 覆盖：ToolEntry 结构、applies 门控逻辑

// info mock fileLookup 避免加载 FileProcessingService/attachmentTextExtraction 依赖链
jest.mock('../../fileLookup', () => ({
  READ_FILE_DESCRIPTION: 'test read file description',
  lookupFile: jest.fn(),
  readFileModelOutput: jest.fn(() => ({ type: 'text', value: 'mock' })),
}));

// info mock requestContext 避免加载 AsyncLocalStorage 链
jest.mock('../../requestContext', () => ({
  getRequestContextValue: jest.fn(),
}));

import { createReadFileToolEntry, READ_FILE_TOOL_NAME } from '../builtins/ReadFileTool';
import type { ToolApplyScope } from '../types';

// info 构造测试用 scope
function makeScope(overrides: Partial<ToolApplyScope> = {}): ToolApplyScope {
  return {
    featureType: 'desktop',
    ...overrides,
  };
}

// info ToolEntry 结构
describe('ReadFileTool - ToolEntry 结构', () => {
  // info 工具名称
  it('工具名称应为 read_file', () => {
    const entry = createReadFileToolEntry();
    expect(entry.name).toBe(READ_FILE_TOOL_NAME);
    expect(entry.name).toBe('read_file');
  });

  // info 命名空间
  it('命名空间应为 file', () => {
    const entry = createReadFileToolEntry();
    expect(entry.namespace).toBe('file');
  });

  // info 描述非空
  it('描述应为非空字符串', () => {
    const entry = createReadFileToolEntry();
    expect(entry.description.length).toBeGreaterThan(0);
  });

  // info defer 策略
  it('defer 应为 never', () => {
    const entry = createReadFileToolEntry();
    expect(entry.defer).toBe('never');
  });

  // info tool 实例已定义
  it('tool 实例应已定义', () => {
    const entry = createReadFileToolEntry();
    expect(entry.tool).toBeDefined();
  });

  // info applies 函数已定义
  it('applies 函数应已定义', () => {
    const entry = createReadFileToolEntry();
    expect(typeof entry.applies).toBe('function');
  });
});

// info applies 门控
describe('ReadFileTool - applies 门控', () => {
  // info hasFileAttachments 为 true 时返回 true
  it('hasFileAttachments 为 true 应返回 true', () => {
    const entry = createReadFileToolEntry();
    const scope = makeScope({ hasFileAttachments: true });
    expect(entry.applies?.(scope)).toBe(true);
  });

  // info hasFileAttachments 为 false 时返回 false
  it('hasFileAttachments 为 false 应返回 false', () => {
    const entry = createReadFileToolEntry();
    const scope = makeScope({ hasFileAttachments: false });
    expect(entry.applies?.(scope)).toBe(false);
  });

  // info 未设置 hasFileAttachments 时返回 false
  it('未设置 hasFileAttachments 应返回 false', () => {
    const entry = createReadFileToolEntry();
    const scope = makeScope();
    expect(entry.applies?.(scope)).toBe(false);
  });
});

