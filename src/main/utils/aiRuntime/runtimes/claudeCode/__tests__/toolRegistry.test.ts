/**
 * @jest-environment node
 */
// info 工具注册表模块单元测试
// info 验证声明式工具定义、SDK 描述符派生、用户可见工具与 MCP 工具识别

// info 引入被测模块
import {
  CLAUDE_TOOL_DEFS,
  CLAUDE_TOOL_CATEGORIES,
  claudeRegistrySdkDescriptors,
  claudeUserFacingTools,
  isMcpTool,
} from '../toolRegistry';

// info 测试组：CLAUDE_TOOL_DEFS 工具定义注册表
describe('toolRegistry - CLAUDE_TOOL_DEFS 工具定义注册表', () => {
  // info 测试用例：注册表包含核心工具
  it('包含 Bash、Edit、Read、Task 等核心工具', () => {
    // info 提取所有工具名
    const names = CLAUDE_TOOL_DEFS.map((def) => def.name);
    // info 断言核心工具均存在
    expect(names).toContain('Bash');
    expect(names).toContain('Edit');
    expect(names).toContain('Read');
    expect(names).toContain('Task');
  });

  // info 测试用例：每个工具定义包含必需字段
  it('每个工具定义包含 name、description、exposure、category、inputSchema 字段', () => {
    // info 遍历所有工具定义
    for (const def of CLAUDE_TOOL_DEFS) {
      // info 断言必需字段存在
      expect(def.name).toBeTruthy();
      expect(typeof def.description).toBe('string');
      expect(['user', 'internal', 'disabled']).toContain(def.exposure);
      expect(typeof def.category).toBe('string');
      expect(def.inputSchema).toBeDefined();
    }
  });
});

// info 测试组：claudeRegistrySdkDescriptors SDK 描述符派生
describe('toolRegistry - claudeRegistrySdkDescriptors SDK 描述符派生', () => {
  // info 测试用例：仅返回 exposure 不为 disabled 的工具
  it('仅返回 exposure 不为 disabled 的工具', () => {
    // info 获取 SDK 描述符列表
    const descriptors = claudeRegistrySdkDescriptors();
    // info 提取工具名集合
    const descriptorNames = new Set(descriptors.map((d) => d.name));

    // info 断言 disabled 工具不在描述符列表中（当前注册表中无 disabled 工具，验证逻辑一致性）
    for (const def of CLAUDE_TOOL_DEFS) {
      if (def.exposure === 'disabled') {
        expect(descriptorNames.has(def.name)).toBe(false);
      } else {
        expect(descriptorNames.has(def.name)).toBe(true);
      }
    }
  });

  // info 测试用例：描述符包含 name、description、inputSchema 字段
  it('每个描述符包含 name、description、inputSchema 字段', () => {
    // info 获取 SDK 描述符列表
    const descriptors = claudeRegistrySdkDescriptors();
    // info 遍历断言字段结构
    for (const desc of descriptors) {
      expect(desc.name).toBeTruthy();
      expect(typeof desc.description).toBe('string');
      expect(desc.inputSchema).toBeDefined();
    }
  });
});

// info 测试组：claudeUserFacingTools 用户可见工具
describe('toolRegistry - claudeUserFacingTools 用户可见工具', () => {
  // info 测试用例：仅返回 exposure 为 user 的工具名
  it('仅返回 exposure 为 user 的工具名', () => {
    // info 获取用户可见工具名列表
    const userTools = claudeUserFacingTools();
    // info 断言列表中每个工具的 exposure 均为 user
    const userToolSet = new Set(userTools);
    for (const def of CLAUDE_TOOL_DEFS) {
      if (def.exposure === 'user') {
        expect(userToolSet.has(def.name)).toBe(true);
      } else {
        expect(userToolSet.has(def.name)).toBe(false);
      }
    }
  });

  // info 测试用例：用户可见工具包含核心工具
  it('包含 Read、Edit、Bash、Task 等核心工具', () => {
    // info 获取用户可见工具名列表
    const userTools = claudeUserFacingTools();
    // info 断言核心工具为用户可见
    expect(userTools).toContain('Read');
    expect(userTools).toContain('Edit');
    expect(userTools).toContain('Bash');
    expect(userTools).toContain('Task');
  });
});

// info 测试组：isMcpTool MCP 工具识别
describe('toolRegistry - isMcpTool MCP 工具识别', () => {
  // info 测试用例：mcp__ 前缀工具识别为 MCP 工具
  it('mcp__server__tool 识别为 MCP 工具', () => {
    // info 断言返回 true
    expect(isMcpTool('mcp__server__tool')).toBe(true);
  });

  // info 测试用例：原生工具名不识别为 MCP 工具
  it('Bash 不识别为 MCP 工具', () => {
    // info 断言返回 false
    expect(isMcpTool('Bash')).toBe(false);
  });

  // info 测试用例：仅前缀相似但不完整的不识别
  it('mcp_ 单下划线前缀不识别为 MCP 工具', () => {
    // info 断言返回 false（需双下划线 mcp__）
    expect(isMcpTool('mcp_server_tool')).toBe(false);
  });
});

// info 测试组：CLAUDE_TOOL_CATEGORIES 工具分类
describe('toolRegistry - CLAUDE_TOOL_CATEGORIES 工具分类', () => {
  // info 测试用例：包含全部 5 个以上分类
  it('包含 file、shell、search、context、orchestration 分类', () => {
    // info 将分类转为数组
    const categories = [...CLAUDE_TOOL_CATEGORIES];
    // info 断言核心分类存在
    expect(categories).toContain('file');
    expect(categories).toContain('shell');
    expect(categories).toContain('search');
    expect(categories).toContain('context');
    expect(categories).toContain('orchestration');
  });
});
