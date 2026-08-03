/**
 * @jest-environment node
 */
// info 工具权限模式映射模块单元测试
// info 验证权限模式到工具决策的解析、invocation 级别 Bash 白名单与通配符匹配

// info 引入被测模块
import {
  resolveClaudeToolAccess,
  resolveClaudeToolInvocationAccess,
  matchesClaudeToolRule,
  buildClaudeMcpToolName,
} from '../toolRules';

// info 测试组：resolveClaudeToolAccess 权限模式解析
describe('toolRules - resolveClaudeToolAccess 权限模式解析', () => {
  // info 测试用例：bypassPermissions 模式下所有工具允许
  it('bypassPermissions 模式下所有工具返回 allow', () => {
    // info 执行权限解析（不传 descriptors，使用内置回退列表）
    const policies = resolveClaudeToolAccess('bypassPermissions');
    // info 断言所有决策均为 allow
    for (const policy of policies) {
      expect(policy.decision).toBe('allow');
    }
  });

  // info 测试用例：acceptEdits 模式下 Edit/Write 允许
  it('acceptEdits 模式下 Edit 和 Write 返回 allow', () => {
    // info 构造工具描述符列表
    const descriptors = [
      { name: 'Edit' },
      { name: 'Write' },
      { name: 'Bash' },
    ];
    // info 执行权限解析
    const policies = resolveClaudeToolAccess('acceptEdits', descriptors);
    // info 按工具名索引决策
    const decisionByName = new Map(policies.map((p) => [p.toolName, p.decision]));
    // info 断言 Edit 和 Write 允许
    expect(decisionByName.get('Edit')).toBe('allow');
    expect(decisionByName.get('Write')).toBe('allow');
  });

  // info 测试用例：plan 模式下 Bash 返回 prompt
  it('plan 模式下 Bash 返回 prompt', () => {
    // info 构造工具描述符列表
    const descriptors = [{ name: 'Bash' }];
    // info 执行权限解析
    const policies = resolveClaudeToolAccess('plan', descriptors);
    // info 断言 Bash 决策为 prompt
    expect(policies[0].decision).toBe('prompt');
  });

  // info 测试用例：default 模式下 Read/Glob 允许
  it('default 模式下 Read 和 Glob 返回 allow', () => {
    // info 构造工具描述符列表
    const descriptors = [{ name: 'Read' }, { name: 'Glob' }];
    // info 执行权限解析
    const policies = resolveClaudeToolAccess('default', descriptors);
    // info 按工具名索引决策
    const decisionByName = new Map(policies.map((p) => [p.toolName, p.decision]));
    // info 断言 Read 和 Glob 允许
    expect(decisionByName.get('Read')).toBe('allow');
    expect(decisionByName.get('Glob')).toBe('allow');
  });

  // info 测试用例：default 模式下 Bash 返回 prompt
  it('default 模式下 Bash 返回 prompt', () => {
    // info 构造工具描述符列表
    const descriptors = [{ name: 'Bash' }];
    // info 执行权限解析
    const policies = resolveClaudeToolAccess('default', descriptors);
    // info 断言 Bash 决策为 prompt
    expect(policies[0].decision).toBe('prompt');
  });
});

// info 测试组：resolveClaudeToolInvocationAccess invocation 级别检查
describe('toolRules - resolveClaudeToolInvocationAccess invocation 级别检查', () => {
  // info 测试用例：acceptEdits 模式下 mkdir 命中白名单
  it('acceptEdits 模式下 Bash mkdir test 命中白名单返回 allow', () => {
    // info 执行 invocation 级别检查
    const decision = resolveClaudeToolInvocationAccess(
      'Bash',
      { command: 'mkdir test' },
      'acceptEdits',
    );
    // info 断言返回 allow
    expect(decision).toBe('allow');
  });

  // info 测试用例：acceptEdits 模式下 rm -rf 不在白名单
  it('acceptEdits 模式下 Bash rm -rf / 不在白名单返回 prompt', () => {
    // info 执行 invocation 级别检查
    const decision = resolveClaudeToolInvocationAccess(
      'Bash',
      { command: 'rm -rf /' },
      'acceptEdits',
    );
    // info 断言返回 prompt
    expect(decision).toBe('prompt');
  });

  // info 测试用例：bypassPermissions 模式下始终允许
  it('bypassPermissions 模式下 Bash 任意命令返回 allow', () => {
    // info 执行 invocation 级别检查
    const decision = resolveClaudeToolInvocationAccess(
      'Bash',
      { command: 'rm -rf /' },
      'bypassPermissions',
    );
    // info 断言返回 allow
    expect(decision).toBe('allow');
  });

  // info 测试用例：default 模式下 Read 工具允许
  it('default 模式下 Read 工具返回 allow', () => {
    // info 执行 invocation 级别检查
    const decision = resolveClaudeToolInvocationAccess(
      'Read',
      { file_path: '/tmp/test' },
      'default',
    );
    // info 断言返回 allow
    expect(decision).toBe('allow');
  });
});

// info 测试组：matchesClaudeToolRule 通配符匹配
describe('toolRules - matchesClaudeToolRule 通配符匹配', () => {
  // info 测试用例：前缀通配匹配
  it('mcp__server__tool 匹配 mcp__server_* 前缀通配模式', () => {
    // info 断言匹配成功
    expect(matchesClaudeToolRule('mcp__server__tool', 'mcp__server_*')).toBe(true);
  });

  // info 测试用例：精确匹配
  it('精确匹配相同字符串', () => {
    // info 断言匹配成功
    expect(matchesClaudeToolRule('Bash', 'Bash')).toBe(true);
  });

  // info 测试用例：后缀通配匹配
  it('mcp__server__tool 匹配 *__tool 后缀通配模式', () => {
    // info 断言匹配成功
    expect(matchesClaudeToolRule('mcp__server__tool', '*__tool')).toBe(true);
  });

  // info 测试用例：中间通配匹配
  it('mcp__server__tool 匹配 mcp__*__tool 中间通配模式', () => {
    // info 断言匹配成功
    expect(matchesClaudeToolRule('mcp__server__tool', 'mcp__*__tool')).toBe(true);
  });

  // info 测试用例：不匹配的不同字符串
  it('Bash 不匹配 Edit', () => {
    // info 断言匹配失败
    expect(matchesClaudeToolRule('Bash', 'Edit')).toBe(false);
  });
});

// info 测试组：buildClaudeMcpToolName MCP 工具全名构建
describe('toolRules - buildClaudeMcpToolName MCP 工具全名构建', () => {
  // info 测试用例：构建标准 MCP 工具全名
  it('server + tool 组合为 mcp__server__tool', () => {
    // info 断言构建结果
    expect(buildClaudeMcpToolName('server', 'tool')).toBe('mcp__server__tool');
  });

  // info 测试用例：构建带连字符的服务端名
  it('yuna-tools + kb_manage 组合为 mcp__yuna-tools__kb_manage', () => {
    // info 断言构建结果
    expect(buildClaudeMcpToolName('yuna-tools', 'kb_manage')).toBe('mcp__yuna-tools__kb_manage');
  });
});

// info 测试组：auto 模式权限解析
describe('toolRules - auto 模式权限解析', () => {
  // info 测试用例：auto 模式下内置工具返回 allow
  it('auto 模式下内置工具返回 allow', () => {
    // info 使用内置回退列表（无 descriptors）
    const policies = resolveClaudeToolAccess('auto');
    // info 所有内置工具都应该 allow（auto 模式自动允许内置工具）
    for (const policy of policies) {
      expect(policy.decision).toBe('allow');
    }
  });
});
