/**
 * delegationCore.test — TaskCreate 委派扩展核心纯函数测试
 * 覆盖：子代理系统提示拼装、explore/full 工具名单过滤
 */

import {
  buildSubagentSystemPrompt,
  filterToolsForProfile,
  EXPLORE_TOOL_NAMES,
} from './delegationCore';

describe('filterToolsForProfile', () => {
  const allTools = [
    'read_file',
    'write_file',
    'edit_file',
    'glob',
    'grep',
    'view_image',
    'lsp_diagnostics',
    'run_command',
    'terminal',
    'browser_control',
    'web_search',
    'web_fetch',
    'memory_read',
    'TaskCreate',
  ];

  it('explore 仅保留只读工具（且必须存在于现有集合）', () => {
    const result = filterToolsForProfile(allTools, 'explore');
    expect(result).toContain('read_file');
    expect(result).toContain('glob');
    expect(result).toContain('grep');
    expect(result).toContain('memory_read');
    expect(result).not.toContain('write_file');
    expect(result).not.toContain('edit_file');
    expect(result).not.toContain('run_command');
    expect(result).not.toContain('terminal');
    expect(result).not.toContain('TaskCreate');
  });

  it('explore 名单与 EXPLORE_TOOL_NAMES 精确一致（交集语义）', () => {
    const result = filterToolsForProfile(allTools, 'explore');
    expect(result.sort()).toEqual(
      EXPLORE_TOOL_NAMES.filter((t) => allTools.includes(t)).sort(),
    );
  });

  it('full 保留全部工具（含嵌套剥离名单由执行体另行处理）', () => {
    expect(filterToolsForProfile(allTools, 'full')).toEqual(allTools);
  });
});

describe('buildSubagentSystemPrompt', () => {
  it('拼装 name/description/instructions 与记忆块', () => {
    const prompt = buildSubagentSystemPrompt(
      {
        id: 'a',
        name: 'reviewer',
        description: '代码审查专家',
        instructions: '按团队规范审查',
        memoryScope: 'project',
        enabled: true,
        origin: 'user',
        model: '',
        tools: [],
        thinkingLevel: '',
      },
      '【长期记忆】\n- 偏好简洁输出',
    );
    expect(prompt).toContain('reviewer');
    expect(prompt).toContain('代码审查专家');
    expect(prompt).toContain('按团队规范审查');
    expect(prompt).toContain('偏好简洁输出');
    expect(prompt).toContain('结果摘要');
  });

  it('记忆块为空时不出现记忆段落', () => {
    const prompt = buildSubagentSystemPrompt(
      {
        id: 'a',
        name: 'writer',
        description: '写手',
        instructions: '写作',
        memoryScope: 'none',
        enabled: true,
        origin: 'disk',
        model: '',
        tools: [],
        thinkingLevel: '',
      },
      '',
    );
    expect(prompt).toContain('writer');
    expect(prompt).not.toContain('长期记忆');
  });
});
