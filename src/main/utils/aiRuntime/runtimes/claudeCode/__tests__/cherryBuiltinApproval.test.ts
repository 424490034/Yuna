/**
 * @jest-environment node
 */
// info 内置工具审批白名单模块单元测试
// info 验证审批集合、自动批准集合与运行时名转换逻辑

// info 引入被测模块
import {
  CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES,
  CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES,
  ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES,
  CHERRY_BUILTIN_MCP_SERVER,
  toCherryBuiltinRuntimeName,
} from '../cherryBuiltinApproval';

// info 测试组：CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES 必审批集合
describe('cherryBuiltinApproval - 必审批工具集合', () => {
  // info 测试用例：kb_manage 在必审批集合中
  it('kb_manage 在必审批集合中', () => {
    // info 断言集合包含 kb_manage
    expect(CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES.has('kb_manage')).toBe(true);
  });

  // info 测试用例：generate_image 在必审批集合中
  it('generate_image 在必审批集合中', () => {
    // info 断言集合包含 generate_image
    expect(CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES.has('generate_image')).toBe(true);
  });

  // info 测试用例：只读工具不在必审批集合中
  it('file_search 不在必审批集合中', () => {
    // info 断言集合不包含 file_search
    expect(CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES.has('file_search')).toBe(false);
  });
});

// info 测试组：CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES 自动批准集合
describe('cherryBuiltinApproval - 自动批准工具集合', () => {
  // info 测试用例：file_search 在自动批准集合中
  it('file_search 在自动批准集合中', () => {
    // info 断言集合包含 file_search
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('file_search')).toBe(true);
  });

  // info 测试用例：code_search 在自动批准集合中
  it('code_search 在自动批准集合中', () => {
    // info 断言集合包含 code_search
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('code_search')).toBe(true);
  });

  // info 测试用例：副作用工具不在自动批准集合中
  it('kb_manage 不在自动批准集合中', () => {
    // info 断言集合不包含 kb_manage
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('kb_manage')).toBe(false);
  });
});

// info 测试组：ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES assistant 自动批准集合
describe('cherryBuiltinApproval - assistant 自动批准集合', () => {
  // info 测试用例：navigate 在 assistant 自动批准集合中
  it('navigate 在 assistant 自动批准集合中', () => {
    // info 断言集合包含 navigate
    expect(ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES.has('navigate')).toBe(true);
  });

  // info 测试用例：其他工具不在 assistant 自动批准集合中
  it('kb_manage 不在 assistant 自动批准集合中', () => {
    // info 断言集合不包含 kb_manage
    expect(ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES.has('kb_manage')).toBe(false);
  });
});

// info 测试组：toCherryBuiltinRuntimeName 运行时名转换
describe('cherryBuiltinApproval - toCherryBuiltinRuntimeName 运行时名转换', () => {
  // info 测试用例：剥离 mcp__cherry-tools__ 前缀
  it('mcp__cherry-tools__kb_manage 转换为 kb_manage', () => {
    // info 断言剥离前缀后的裸名
    expect(toCherryBuiltinRuntimeName('mcp__cherry-tools__kb_manage')).toBe('kb_manage');
  });

  // info 测试用例：无前缀时直接返回
  it('kb_manage 无前缀时直接返回', () => {
    // info 断言原样返回
    expect(toCherryBuiltinRuntimeName('kb_manage')).toBe('kb_manage');
  });

  // info 测试用例：其他服务端前缀不剥离
  it('mcp__other-server__tool 非内置服务端前缀时原样返回', () => {
    // info 断言不剥离非内置服务端的前缀
    expect(toCherryBuiltinRuntimeName('mcp__other-server__tool')).toBe('mcp__other-server__tool');
  });
});

// info 测试组：常量导出
describe('cherryBuiltinApproval - 常量导出', () => {
  // info 测试用例：内置 MCP 服务端标识
  it('CHERRY_BUILTIN_MCP_SERVER 常量为 cherry-tools', () => {
    // info 断言常量值
    expect(CHERRY_BUILTIN_MCP_SERVER).toBe('cherry-tools');
  });
});
