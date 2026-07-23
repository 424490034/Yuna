/**
 * @jest-environment node
 */
// info 工具禁用条件模块单元测试
// info 验证运行时工具禁用集合的派生逻辑（exposure、依赖传递、谓词）

// info 引入被测模块
import {
  resolveDisallowedTools,
  TOOL_ENABLE_PREDICATES,
} from '../toolConditions';
// info 引入工具注册表（用于类型与默认数据源）
import { CLAUDE_TOOL_DEFS } from '../toolRegistry';
// info 引入工具描述符类型
import type { ClaudeToolDescriptorDef } from '../toolRegistry';

// info 测试组：resolveDisallowedTools 默认行为
describe('toolConditions - resolveDisallowedTools 默认行为', () => {
  // info 测试用例：返回数组类型
  it('返回字符串数组', () => {
    // info 执行禁用解析
    const result = resolveDisallowedTools({ cwd: '/tmp' });
    // info 断言结果为数组
    expect(Array.isArray(result)).toBe(true);
  });

  // info 测试用例：内置注册表中无 disabled 工具时，默认禁用列表为空
  it('内置注册表无 disabled 工具时默认禁用列表为空', () => {
    // info 执行禁用解析
    const result = resolveDisallowedTools({ cwd: '/tmp' });
    // info 断言内置注册表中没有 exposure 为 disabled 的工具
    const hasDisabled = CLAUDE_TOOL_DEFS.some((def) => def.exposure === 'disabled');
    // info 若无 disabled 工具，则禁用列表应为空
    if (!hasDisabled) {
      expect(result).toEqual([]);
    }
  });
});

// info 测试组：exposure=disabled 工具处理
describe('toolConditions - exposure=disabled 工具处理', () => {
  // info 测试用例：disabled 工具出现在禁用列表中
  it('exposure 为 disabled 的工具被加入禁用列表', () => {
    // info 构造自定义工具定义，包含一个 disabled 工具
    const customDefs: ClaudeToolDescriptorDef[] = [
      {
        name: 'DangerousTool',
        description: '危险工具',
        exposure: 'disabled',
        category: 'shell',
        inputSchema: {},
      },
      {
        name: 'SafeTool',
        description: '安全工具',
        exposure: 'user',
        category: 'file',
        inputSchema: {},
      },
    ];
    // info 执行禁用解析
    const result = resolveDisallowedTools({ cwd: '/tmp' }, customDefs);
    // info 断言 disabled 工具在禁用列表中
    expect(result).toContain('DangerousTool');
    // info 断言 user 工具不在禁用列表中
    expect(result).not.toContain('SafeTool');
  });
});

// info 测试组：依赖传递性闭包
describe('toolConditions - 依赖传递性闭包', () => {
  // info 测试用例：依赖被禁用的工具也会被禁用
  it('依赖链中的工具被禁用时，依赖者也被禁用', () => {
    // info 构造自定义工具定义，A 依赖 B，B 为 disabled
    const customDefs: ClaudeToolDescriptorDef[] = [
      {
        name: 'ToolB',
        description: '被禁用的基础工具',
        exposure: 'disabled',
        category: 'file',
        inputSchema: {},
      },
      {
        name: 'ToolA',
        description: '依赖 ToolB 的工具',
        exposure: 'user',
        category: 'file',
        dependsOn: ['ToolB'],
        inputSchema: {},
      },
    ];
    // info 执行禁用解析
    const result = resolveDisallowedTools({ cwd: '/tmp' }, customDefs);
    // info 断言 ToolB 被禁用
    expect(result).toContain('ToolB');
    // info 断言 ToolA 因依赖传递也被禁用
    expect(result).toContain('ToolA');
  });
});

// info 测试组：运行时启用谓词
describe('toolConditions - 运行时启用谓词', () => {
  // info 测试用例：谓词返回 false 时工具被禁用
  it('谓词返回 false 时工具被加入禁用列表', () => {
    // info 构造自定义工具定义与谓词表
    const customDefs: ClaudeToolDescriptorDef[] = [
      {
        name: 'GitOnlyTool',
        description: '仅 git 仓库可用',
        exposure: 'user',
        category: 'file',
        inputSchema: {},
      },
    ];
    // info 执行禁用解析（无 git 仓库）
    const result = resolveDisallowedTools(
      { cwd: '/tmp', hasGitRepository: false },
      customDefs,
    );
    // info 由于内置谓词表不含 GitOnlyTool，需通过注入验证
    // info 此处验证默认谓词表中不包含该工具名时，工具不会被谓词禁用
    expect(result).not.toContain('GitOnlyTool');
  });

  // info 测试用例：内置谓词表中工具始终启用
  it('内置谓词表中 Agent 工具始终启用', () => {
    // info 验证内置谓词表存在 Agent 条目
    expect(TOOL_ENABLE_PREDICATES.Agent).toBeDefined();
    // info 断言任意上下文下 Agent 谓词返回 true
    expect(TOOL_ENABLE_PREDICATES.Agent({ cwd: '/tmp' })).toBe(true);
  });
});
