// info 内置工具审批白名单单元测试
// info 覆盖必审批/自动批准集合的成员关系 + toCherryBuiltinRuntimeName 前缀注入语义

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

  // info 测试用例：cherry-tools 网页只读工具在自动批准集合中
  it('web_search / web_fetch 在自动批准集合中', () => {
    // info 断言网页查询工具可自动放行
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('web_search')).toBe(true);
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('web_fetch')).toBe(true);
  });

  // info 测试用例：cherry-tools 知识库只读工具在自动批准集合中
  it('kb_search / kb_read / kb_list 在自动批准集合中', () => {
    // info 断言知识库只读查询工具可自动放行
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('kb_search')).toBe(true);
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('kb_read')).toBe(true);
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('kb_list')).toBe(true);
  });

  // info 测试用例：cherry-tools 交付物声明工具在自动批准集合中
  it('report_artifacts 在自动批准集合中', () => {
    // info 断言交付物声明工具可自动放行
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('report_artifacts')).toBe(true);
  });

  // info 测试用例：cherry-tools 应用内自主行为工具在自动批准集合中
  it('cron / notify / config 在自动批准集合中', () => {
    // info 断言应用内自主行为工具可自动放行
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('cron')).toBe(true);
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('notify')).toBe(true);
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('config')).toBe(true);
  });

  // info 测试用例：副作用工具不在自动批准集合中
  it('kb_manage 不在自动批准集合中', () => {
    // info 断言集合不包含 kb_manage
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('kb_manage')).toBe(false);
  });

  // info 测试用例：付费外部调用工具不在自动批准集合中
  it('generate_image 不在自动批准集合中', () => {
    // info 断言集合不包含 generate_image（调用外部付费模型）
    expect(CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES.has('generate_image')).toBe(false);
  });
});

// info 测试组：ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES assistant 自动批准集合
describe('cherryBuiltinApproval - assistant 自动批准集合', () => {
  // info 测试用例：navigate 在 assistant 自动批准集合中（保存完整运行时名）
  it('mcp__assistant__navigate 在 assistant 自动批准集合中', () => {
    // info 断言集合包含完整运行时名
    expect(ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES.has('mcp__assistant__navigate')).toBe(true);
  });

  // info 测试用例：裸 navigate 不在集合中（必须保存完整名）
  it('裸 navigate 不在集合中', () => {
    // info 断言裸名不在集合中
    expect(ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES.has('navigate')).toBe(false);
  });

  // info 测试用例：其他工具不在 assistant 自动批准集合中
  it('kb_manage 不在 assistant 自动批准集合中', () => {
    // info 断言集合不包含 kb_manage
    expect(ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES.has('kb_manage')).toBe(false);
  });
});

// info 测试组：toCherryBuiltinRuntimeName 运行时名转换
describe('cherryBuiltinApproval - toCherryBuiltinRuntimeName 运行时名转换', () => {
  // info 测试用例：注入 mcp__cherry-tools__ 前缀
  it('kb_manage 转换为 mcp__cherry-tools__kb_manage', () => {
    // info 断言注入前缀后的完整运行时名
    expect(toCherryBuiltinRuntimeName('kb_manage')).toBe('mcp__cherry-tools__kb_manage');
  });

  // info 测试用例：已是完整名时幂等返回
  it('mcp__cherry-tools__kb_manage 已含前缀时原样返回', () => {
    // info 断言幂等性，避免重复前缀
    expect(toCherryBuiltinRuntimeName('mcp__cherry-tools__kb_manage')).toBe(
      'mcp__cherry-tools__kb_manage',
    );
  });

  // info 测试用例：其他服务端前缀的工具不剥离也不重复注入
  it('mcp__other-server__tool 转换为 mcp__cherry-tools__mcp__other-server__tool', () => {
    // info 断言非内置服务端前缀的工具名也会被注入内置前缀（避免歧义）
    expect(toCherryBuiltinRuntimeName('mcp__other-server__tool')).toBe(
      'mcp__cherry-tools__mcp__other-server__tool',
    );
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
