/**
 * @jest-environment node
 */
// info P2-3: Skills 安装后自动启用 单元测试
// info 覆盖 createSkillsServer(agentId) 在 install/register 后自动调用 SkillService.toggle

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock SkillService 避免真实安装与 SQLite 依赖
// info 保留 SKILLS_STORAGE_DIR 真实导出(路径拼接需要)
const mockInstall = jest.fn();
const mockToggle = jest.fn();
const mockList = jest.fn();
const mockUninstall = jest.fn();
const mockGetByFolderName = jest.fn();

jest.mock('../../../../skills/SkillService', () => ({
  SkillService: {
    install: mockInstall,
    toggle: mockToggle,
    list: mockList,
    uninstall: mockUninstall,
    getByFolderName: mockGetByFolderName,
  },
}));

// info mock SkillInstaller 的 SKILLS_STORAGE_DIR(避免读取真实路径)
jest.mock('../../../../skills/SkillInstaller', () => ({
  SKILLS_STORAGE_DIR: '/tmp/skills-test-storage',
  SKILLS_MIRROR_DIR: '/tmp/skills-test-mirror',
  sanitizeFolderName: jest.fn((name: string) => name),
  skillInstaller: {
    install: jest.fn(),
    uninstall: jest.fn(),
    findSkillMd: jest.fn(),
    computeContentHash: jest.fn(),
    gitClone: jest.fn(),
  },
}));

// info mock MCP SDK(避免 ESM 解析问题)
jest.mock('@modelcontextprotocol/sdk/server/mcp.js', () => {
  // info 最小 McpServer 实现:记录工具名与 handler
  return {
    McpServer: jest.fn().mockImplementation(() => {
      const tools: Record<string, { handler: (args: unknown) => Promise<unknown> }> = {};
      return {
        registerTool: jest.fn(
          (
            name: string,
            _meta: unknown,
            handler: (args: unknown) => Promise<unknown>,
          ) => {
            tools[name] = { handler };
          },
        ),
        // info 测试辅助:获取工具 handler
        _getToolHandler: (name: string) => tools[name]?.handler,
        // info 测试辅助:获取已注册工具名列表
        _getRegisteredToolNames: () => Object.keys(tools),
      };
    }),
  };
});

// info mock fs(控制 existsSync/readdirSync/mkdirSync 行为)
// info 默认 existsSync 返回 false(目录不存在),按需在测试中覆写
const mockExistsSync = jest.fn().mockReturnValue(false);
const mockReaddirSync = jest.fn().mockReturnValue([]);
const mockMkdirSync = jest.fn();
jest.mock('node:fs', () => ({
  existsSync: mockExistsSync,
  readdirSync: mockReaddirSync,
  mkdirSync: mockMkdirSync,
}));

import { createSkillsServer } from '../index';

// info 解析工具返回的 JSON 文本
function parseToolResultText(result: { content: Array<{ type: string; text: string }> }): unknown {
  const text = result.content[0]?.text ?? '{}';
  return JSON.parse(text);
}

describe('P2-3: Skills 安装后自动启用', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认 mock 行为
    mockInstall.mockResolvedValue({
      id: 'test-skill-1',
      name: '测试技能',
      description: '用于测试',
      source: 'claude-plugins',
      isEnabled: true,
      folderName: 'test-skill-1',
    });
    mockToggle.mockResolvedValue({ id: 'test-skill-1', isEnabled: true });
    mockList.mockResolvedValue([]);
    mockGetByFolderName.mockResolvedValue(null);
  });

  // info 测试用例 1: 传入 agentId 时 install 后自动调用 toggle 启用
  it('传入 agentId 时 install 后自动调用 SkillService.toggle 启用技能', async () => {
    const server = await createSkillsServer('agent-001');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({
      action: 'install',
      source: 'claude-plugins',
      identifier: 'owner/repo',
    });

    // info 验证 install 被调用
    expect(mockInstall).toHaveBeenCalledWith({
      source: 'claude-plugins',
      identifier: 'owner/repo',
      approveScripts: false,
    });

    // info 验证 toggle 被调用,为当前 agent 启用
    expect(mockToggle).toHaveBeenCalledWith({
      skillId: 'test-skill-1',
      agentId: 'agent-001',
      enabled: true,
    });

    // info 验证返回结果包含 agentEnabled 字段
    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { success: boolean; agentEnabled: boolean };
    expect(parsed.success).toBe(true);
    expect(parsed.agentEnabled).toBe(true);
  });

  // info 测试用例 2: 不传 agentId 时 install 不调用 toggle(向后兼容)
  it('不传 agentId 时 install 不调用 SkillService.toggle(向后兼容)', async () => {
    const server = await createSkillsServer();
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({
      action: 'install',
      source: 'claude-plugins',
      identifier: 'owner/repo',
    });

    // info install 仍被调用
    expect(mockInstall).toHaveBeenCalled();
    // info toggle 不应被调用
    expect(mockToggle).not.toHaveBeenCalled();

    // info 返回结果中 agentEnabled 为 false,并附带原因
    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { success: boolean; agentEnabled: boolean; agentEnableReason: string };
    expect(parsed.success).toBe(true);
    expect(parsed.agentEnabled).toBe(false);
    expect(parsed.agentEnableReason).toContain('agentId');
  });

  // info 测试用例 3: 传入空字符串 agentId 时也跳过 toggle
  it('传入空字符串 agentId 时 install 跳过 toggle', async () => {
    const server = await createSkillsServer('   ');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    await handler({
      action: 'install',
      source: 'claude-plugins',
      identifier: 'owner/repo',
    });

    expect(mockToggle).not.toHaveBeenCalled();
  });

  // info 测试用例 4: register 操作传入 agentId 时也自动启用
  it('传入 agentId 时 register 后自动调用 SkillService.toggle 启用技能', async () => {
    // info register 需要目录存在检查:SKILL.md 存在返回 true
    mockExistsSync.mockImplementation((p: unknown) => String(p).endsWith('SKILL.md'));

    const server = await createSkillsServer('agent-002');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({
      action: 'register',
      name: 'my-skill',
    });

    // info 验证 install 被调用(directory 来源)
    expect(mockInstall).toHaveBeenCalledWith({
      source: 'directory',
      identifier: expect.stringContaining('my-skill'),
      folderName: 'my-skill',
      approveScripts: false,
    });

    // info 验证 toggle 被调用
    expect(mockToggle).toHaveBeenCalledWith({
      skillId: 'test-skill-1',
      agentId: 'agent-002',
      enabled: true,
    });

    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { success: boolean; agentEnabled: boolean };
    expect(parsed.success).toBe(true);
    expect(parsed.agentEnabled).toBe(true);

    // info 恢复默认 mock
    mockExistsSync.mockReturnValue(false);
  });

  // info 测试用例 5: toggle 抛出异常时 install 仍成功,agentEnabled 为 false
  it('toggle 抛出异常时 install 仍成功返回,agentEnabled 为 false', async () => {
    mockToggle.mockRejectedValue(new Error('DB 写入失败'));

    const server = await createSkillsServer('agent-003');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({
      action: 'install',
      source: 'claude-plugins',
      identifier: 'owner/repo',
    });

    // info install 成功
    expect(mockInstall).toHaveBeenCalled();
    // info toggle 被调用但抛异常
    expect(mockToggle).toHaveBeenCalled();

    // info 返回结果仍为 success,但 agentEnabled 为 false
    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { success: boolean; agentEnabled: boolean; agentEnableReason: string };
    expect(parsed.success).toBe(true);
    expect(parsed.agentEnabled).toBe(false);
    expect(parsed.agentEnableReason).toContain('异常');
  });

  // info 测试用例 6: toggle 返回 null 时 agentEnabled 为 false
  it('toggle 返回 null 时 agentEnabled 为 false', async () => {
    mockToggle.mockResolvedValue(null);

    const server = await createSkillsServer('agent-004');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({
      action: 'install',
      source: 'claude-plugins',
      identifier: 'owner/repo',
    });

    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { success: boolean; agentEnabled: boolean };
    expect(parsed.success).toBe(true);
    expect(parsed.agentEnabled).toBe(false);
  });

  // info 测试用例 7: list/remove 操作不触发 toggle
  it('list 和 remove 操作不调用 SkillService.toggle', async () => {
    const server = await createSkillsServer('agent-005');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    await handler({ action: 'list' });
    expect(mockToggle).not.toHaveBeenCalled();

    mockUninstall.mockResolvedValue(undefined);
    await handler({ action: 'remove', skillId: 'some-skill' });
    expect(mockToggle).not.toHaveBeenCalled();
  });

  // info 测试用例 8: 工具注册正确
  it('createSkillsServer 注册名为 skills 的工具', async () => {
    const server = await createSkillsServer('agent-006');
    const names = (server as unknown as { _getRegisteredToolNames: () => string[] })._getRegisteredToolNames();
    expect(names).toContain('skills');
  });

  // info 测试用例 9: install 参数缺失时返回错误且不调用 toggle
  it('install 缺少 source/identifier 时返回错误且不调用 toggle', async () => {
    const server = await createSkillsServer('agent-007');
    const handler = (server as unknown as { _getToolHandler: (n: string) => (a: unknown) => Promise<unknown> })._getToolHandler('skills');

    const result = await handler({ action: 'install' });

    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockToggle).not.toHaveBeenCalled();

    const parsed = parseToolResultText(result as { content: Array<{ type: string; text: string }> }) as { error: string };
    expect(parsed.error).toContain('source');
  });
});
