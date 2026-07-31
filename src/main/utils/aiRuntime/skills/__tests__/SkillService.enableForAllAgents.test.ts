/**
 * @jest-environment node
 */
// info SkillService enableForAllAgents TDD 测试
// info 覆盖: 全 Agent 启用技能 — 新内置技能安装时自动为所有 Agent 启用
// info 基准参照: cherry-studio SkillService.enableForAllAgents

// info mock logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock store — 使用可变的 mock 对象
const mockSkillAgentStore = {
  upsert: jest.fn().mockResolvedValue(undefined),
  listByAgent: jest.fn().mockResolvedValue([]),
  deleteByAgentAndSkill: jest.fn().mockResolvedValue(undefined),
};

const mockSkillStore = {
  getAll: jest.fn().mockResolvedValue([]),
  getBySkillId: jest.fn().mockResolvedValue(null),
  getByFolderName: jest.fn().mockResolvedValue(null),
  insert: jest.fn().mockResolvedValue(undefined),
  update: jest.fn().mockResolvedValue(undefined),
  deleteBySkillId: jest.fn(),
};

jest.mock('../../../nodeServer/store/ai/skillStore', () => ({
  SkillStore: mockSkillStore,
  SkillAgentStore: mockSkillAgentStore,
}));

// info mock metadata 解析
jest.mock('../SkillMetadataParser', () => ({
  parseSkillMdFile: jest.fn().mockReturnValue({
    name: 'test-skill',
    description: 'test',
    version: '1.0.0',
    author: 'tester',
  }),
}));

// info mock openclaw utils/paths
jest.mock('../../../openclaw/utils/paths', () => ({
  getOpenClawResolvedDir: jest.fn().mockReturnValue('/tmp/openclaw'),
}));

// info mock SkillInstaller
jest.mock('../SkillInstaller', () => {
  const actual = jest.requireActual('../SkillInstaller');
  return {
    ...actual,
    SKILLS_STORAGE_DIR: '/tmp/skills-storage',
    SKILLS_MIRROR_DIR: '/tmp/skills-mirror',
    skillInstaller: {
      install: jest.fn().mockResolvedValue(undefined),
      uninstall: jest.fn().mockResolvedValue(undefined),
      findSkillMd: actual.skillInstaller.findSkillMd.bind(actual.skillInstaller),
      computeContentHash: jest.fn().mockResolvedValue('fakehash123'),
      copyRecursive: jest.fn().mockResolvedValue(undefined),
      safeRemove: jest.fn().mockResolvedValue(undefined),
      recoverInterruptedInstalls: jest.fn().mockResolvedValue(undefined),
    },
  };
});

// info mock SubagentRegistry — 返回已知 Agent 列表
const mockSubagentRegistry = {
  listAll: jest.fn().mockReturnValue([
    { id: 'agent-1', name: 'Agent 1', source: 'custom' },
    { id: 'agent-2', name: 'Agent 2', source: 'builtin' },
    { id: 'agent-3', name: 'Agent 3', source: 'builtin' },
  ]),
};

jest.mock('../../agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: jest.fn().mockReturnValue(mockSubagentRegistry),
  resetSubagentRegistry: jest.fn(),
}));

// info 动态导入待测试的 SkillService
let SkillService: {
  enableForAllAgents: (skillId: string) => Promise<void>;
};

beforeAll(async () => {
  const mod = await import('../SkillService');
  SkillService = mod.SkillService;
});

// info 重置 mock 状态
beforeEach(() => {
  jest.clearAllMocks();
  mockSubagentRegistry.listAll.mockReturnValue([
    { id: 'agent-1', name: 'Agent 1', source: 'custom' },
    { id: 'agent-2', name: 'Agent 2', source: 'builtin' },
    { id: 'agent-3', name: 'Agent 3', source: 'builtin' },
  ]);
});

// ============================================================================
// info enableForAllAgents — 全 Agent 启用
// ============================================================================
describe('enableForAllAgents', () => {
  // info 测试用例 1: 应为所有 Agent 启用技能
  it('应为所有 Agent 启用技能', async () => {
    await SkillService.enableForAllAgents('skill-123');

    // info 验证每个 Agent 都被调用了 upsert
    expect(mockSkillAgentStore.upsert).toHaveBeenCalledWith('agent-1', 'skill-123', true);
    expect(mockSkillAgentStore.upsert).toHaveBeenCalledWith('agent-2', 'skill-123', true);
    expect(mockSkillAgentStore.upsert).toHaveBeenCalledWith('agent-3', 'skill-123', true);
    expect(mockSkillAgentStore.upsert).toHaveBeenCalledTimes(3);
  });

  // info 测试用例 2: 应从 SubagentRegistry 获取所有 Agent
  it('应从 SubagentRegistry 获取所有 Agent', async () => {
    await SkillService.enableForAllAgents('skill-456');

    expect(mockSubagentRegistry.listAll).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 3: 无 Agent 时不应抛错
  it('无 Agent 时不应抛错', async () => {
    mockSubagentRegistry.listAll.mockReturnValue([]);

    await expect(SkillService.enableForAllAgents('skill-789')).resolves.toBeUndefined();
    expect(mockSkillAgentStore.upsert).not.toHaveBeenCalled();
  });

  // info 测试用例 4: 单个 Agent upsert 失败不影响其他 Agent
  it('单个 Agent upsert 失败不影响其他 Agent', async () => {
    mockSkillAgentStore.upsert
      .mockResolvedValueOnce(undefined) // agent-1 成功
      .mockRejectedValueOnce(new Error('DB error')) // agent-2 失败
      .mockResolvedValueOnce(undefined); // agent-3 成功

    await expect(SkillService.enableForAllAgents('skill-err')).resolves.toBeUndefined();

    // info 所有 Agent 都应被尝试
    expect(mockSkillAgentStore.upsert).toHaveBeenCalledTimes(3);
  });
});