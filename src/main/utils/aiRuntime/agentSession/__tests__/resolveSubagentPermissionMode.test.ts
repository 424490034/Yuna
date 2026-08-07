// info resolveSubagentPermissionMode 单测
// info 验证冷启动执行模式从 subagent 配置读取的正确性（缺口 A 修复）

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
  dynamicLogCreate: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

// info Mock electron-store 避免持久化依赖
jest.mock('electron-store', () => {
  return jest.fn().mockImplementation(() => ({
    get: () => ({}),
    set: () => undefined,
  }));
});

// info Mock @anthropic-ai/claude-agent-sdk
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: jest.fn(),
}));

// info Mock SubagentRegistry.getById（subagentPermissionMode 依赖）
const mockGetById = jest.fn();
jest.mock('../../../aiRuntime/agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: () => ({
    getById: mockGetById,
  }),
}));

import {
  isFeatureTypeAgent,
  resolveSubagentPermissionMode,
} from '../subagentPermissionMode';

describe('isFeatureTypeAgent 体系判断', () => {
  it('featureType 内置 Agent 命中', () => {
    expect(isFeatureTypeAgent('edge')).toBe(true);
    expect(isFeatureTypeAgent('app')).toBe(true);
    expect(isFeatureTypeAgent('terminal')).toBe(true);
    expect(isFeatureTypeAgent('desktop')).toBe(true);
    expect(isFeatureTypeAgent('wallpaper')).toBe(true);
    expect(isFeatureTypeAgent('system')).toBe(true);
  });

  it('subagent 返回 false', () => {
    expect(isFeatureTypeAgent('custom:assistant')).toBe(false);
    expect(isFeatureTypeAgent('builtin:memory')).toBe(false);
  });
});

describe('resolveSubagentPermissionMode 冷启动执行模式读取', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('subagent 从配置读取 permissionMode', () => {
    mockGetById.mockReturnValue({
      id: 'custom:assistant',
      permissionMode: 'acceptEdits',
    });
    expect(resolveSubagentPermissionMode('custom:assistant')).toBe(
      'acceptEdits',
    );
    expect(mockGetById).toHaveBeenCalledWith('custom:assistant');
  });

  it('featureType 内置 Agent 返回 default（由独立链路传入）', () => {
    expect(resolveSubagentPermissionMode('edge')).toBe('default');
    expect(mockGetById).not.toHaveBeenCalled();
  });

  it('空 agentId 返回 default', () => {
    expect(resolveSubagentPermissionMode('')).toBe('default');
    expect(mockGetById).not.toHaveBeenCalled();
  });

  it('subagent 配置缺失 permissionMode 时返回 default', () => {
    mockGetById.mockReturnValue({ id: 'custom:x' });
    expect(resolveSubagentPermissionMode('custom:x')).toBe('default');
  });

  it('registry 查询异常时返回 default', () => {
    mockGetById.mockImplementation(() => {
      throw new Error('registry error');
    });
    expect(resolveSubagentPermissionMode('custom:err')).toBe('default');
  });
});
