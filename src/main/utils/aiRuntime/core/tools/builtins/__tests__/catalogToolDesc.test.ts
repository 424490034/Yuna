/**
 * catalogToolDesc 单测：目录命中优先、未命中回退、异常回退
 *
 * @jest-environment node
 */

// info 目录解析替身（命中/未命中/异常由各用例注入）
const mockResolvePromptText = jest.fn();
// info 覆盖读取替身
const mockReadPromptOverridesSafe = jest.fn();

jest.mock('../../../../ide/prompts/builtinPromptCatalog', () => ({
  resolvePromptText: (...args: unknown[]) => mockResolvePromptText(...args),
}));

jest.mock('../../../../ide/prompts/promptCatalogStore', () => ({
  readPromptOverridesSafe: () => mockReadPromptOverridesSafe(),
}));

import { catalogPromptOverride, catalogToolDesc } from '../catalogToolDesc';

beforeEach(() => {
  jest.clearAllMocks();
  mockReadPromptOverridesSafe.mockReturnValue({});
});

describe('catalogToolDesc', () => {
  it('目录命中时优先返回目录文本', () => {
    mockResolvePromptText.mockReturnValue({
      text: 'CATALOG TEXT',
      overridden: false,
      stale: false,
      version: 2,
    });

    expect(catalogToolDesc('tool.webSearch', 'fallback')).toBe('CATALOG TEXT');
    expect(mockResolvePromptText).toHaveBeenCalledWith('tool.webSearch', {});
  });

  it('目录未命中时回退调用方兜底', () => {
    mockResolvePromptText.mockReturnValue(null);

    expect(catalogToolDesc('tool.missing', 'fallback')).toBe('fallback');
  });

  it('目录解析异常时回退调用方兜底', () => {
    mockResolvePromptText.mockImplementation(() => {
      throw new Error('catalog unavailable');
    });

    expect(catalogToolDesc('tool.webFetch', 'fallback')).toBe('fallback');
  });
});

describe('catalogPromptOverride', () => {
  it('存在用户覆盖时返回覆盖文本', () => {
    mockResolvePromptText.mockReturnValue({
      text: 'OVERRIDE',
      overridden: true,
      stale: false,
      version: 1,
    });

    expect(catalogPromptOverride('tool.githubCli')).toBe('OVERRIDE');
  });

  it('仅内置默认文本时返回 null', () => {
    mockResolvePromptText.mockReturnValue({
      text: 'DEFAULT',
      overridden: false,
      stale: false,
      version: 1,
    });

    expect(catalogPromptOverride('tool.githubCli')).toBeNull();
  });
});
