/**
 * inheritedCapabilityAssemblyCore.test — 继承主能力子代理系统段装配纯函数测试
 * 覆盖：主核心提示/技能索引/全量规则/设置域规则/MCP/插件段顺序、空段过滤与禁用规则剔除。
 */

import {
  assembleInheritedMainCapabilityBlocks,
  type InheritedCapabilityAssemblyInput,
} from './inheritedCapabilityAssemblyCore';
import {
  renderAllConfiguredRuleBlocks,
  type AgentConfiguredRule,
  type AgentPrepRule,
  type AgentPrepSkill,
} from '../chat/agentMessagePrepCore';

/** 构造默认输入（各段均含内容，便于断言完整块序） */
function makeInput(
  overrides: Partial<InheritedCapabilityAssemblyInput> = {},
): InheritedCapabilityAssemblyInput {
  return {
    corePrompt: '# 主核心提示\n遵循工程纪律与 CUA 指引。',
    skills: [
      {
        slug: 'computer-use',
        name: 'computer-use',
        description: '桌面 GUI 操作规范',
        content: '正文不进入索引',
      },
    ],
    diskRules: [
      {
        relPath: 'AGENTS.md',
        content: '根级规则正文',
        alwaysApply: false,
        source: 'workspace',
      },
      {
        relPath: '.yuna/rules/deep.mdc',
        content: '按需规则正文',
        globPatterns: ['src/**'],
        source: 'workspace',
      },
    ],
    configuredRules: [
      {
        id: 'r-always',
        name: '恒注入规则',
        content: '总是执行',
        scope: 'always',
        enabled: true,
        origin: 'user',
      },
      {
        id: 'r-glob',
        name: '路径规则',
        content: '路径命中执行',
        scope: 'glob',
        globPattern: '**/*.tsx',
        enabled: true,
        origin: 'project',
      },
      {
        id: 'r-manual',
        name: '手动规则',
        content: '手动调用执行',
        scope: 'manual',
        enabled: true,
        origin: 'user',
      },
      {
        id: 'r-off',
        name: '停用规则',
        content: '不应注入正文',
        scope: 'always',
        enabled: false,
        origin: 'user',
      },
    ],
    mcpInstructions: '## MCP Server Instructions\n\n### demo\n\n使用 demo 服务',
    pluginPromptSections: ['插件提示甲', '插件提示乙'],
    ...overrides,
  };
}

describe('assembleInheritedMainCapabilityBlocks', () => {
  it('按主轮同源顺序输出核心提示→技能索引→全量规则→设置域规则→规则索引→MCP→插件段', () => {
    const blocks = assembleInheritedMainCapabilityBlocks(makeInput());
    const joined = blocks.join('\n\n');
    const order = [
      '# 主核心提示',
      'computer-use',
      '【项目规则】',
      'AGENTS.md',
      '恒注入规则',
      '路径规则',
      '手动规则',
      '【可用规则索引】',
      '## MCP Server Instructions',
      '插件提示甲',
      '插件提示乙',
    ].map((token) => joined.indexOf(token));
    order.forEach((pos) => expect(pos).toBeGreaterThanOrEqual(0));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // 设置域规则不分 scope 全文注入、停用项不注入
    expect(joined).toContain('路径命中执行');
    expect(joined).toContain('手动调用执行');
    expect(joined).not.toContain('不应注入正文');
    // 磁盘规则全量注入（不套 AGENTS.md 排除与 always-only 分桶）
    expect(joined).toContain('根级规则正文');
    expect(joined).toContain('按需规则正文');
    // 技能索引渲染而非正文
    expect(joined).not.toContain('正文不进入索引');
  });

  it('空核心提示/无技能/无规则/无 MCP/无插件段时仅输出非空块', () => {
    const blocks = assembleInheritedMainCapabilityBlocks(
      makeInput({
        corePrompt: '   ',
        skills: [],
        diskRules: [],
        configuredRules: [],
        mcpInstructions: null,
        pluginPromptSections: ['  ', '仅此段'],
      }),
    );
    expect(blocks).toEqual(['仅此段']);
  });

  it('renderAllConfiguredRuleBlocks 仅保留启用项且保留来源标注', () => {
    const rules: AgentConfiguredRule[] = [
      {
        id: 'a',
        name: '项目恒规则',
        content: 'A',
        scope: 'always',
        enabled: true,
        origin: 'project',
      },
      {
        id: 'b',
        name: '手动规则',
        content: 'B',
        scope: 'manual',
        enabled: true,
        origin: 'user',
      },
      {
        id: 'c',
        name: '停用规则',
        content: 'C',
        scope: 'glob',
        globPattern: '*',
        enabled: false,
        origin: 'user',
      },
    ];
    const blocks = renderAllConfiguredRuleBlocks(rules);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toContain('项目恒规则（项目级）');
    expect(blocks[1]).toContain('#### Rule: 手动规则');
    expect(blocks.join('\n')).not.toContain('停用规则');
  });

  it('技能索引按主轮渲染器输出触发指引头（含技能名与描述）', () => {
    const skills: AgentPrepSkill[] = [
      { slug: 'wps-deck', name: 'wps-deck', description: 'WPS 演示操作', content: '技能正文' },
      { slug: 'hidden-skill', name: 'hidden-skill', description: '隐藏项', content: '隐藏正文', hide: true },
    ];
    const blocks = assembleInheritedMainCapabilityBlocks(
      makeInput({ skills, diskRules: [], configuredRules: [], mcpInstructions: null, pluginPromptSections: [] }),
    );
    const skillsOnly = blocks.filter((b) => b !== makeInput().corePrompt);
    expect(skillsOnly).toHaveLength(1);
    expect(skillsOnly[0]).toContain('wps-deck');
    expect(skillsOnly[0]).not.toContain('hidden-skill');
  });

  it('磁盘规则全量渲染不受 alwaysApply 取值影响', () => {
    const diskRules: AgentPrepRule[] = [
      { relPath: 'AGENTS.md', content: '始终规则', alwaysApply: true, source: 'workspace' },
      { relPath: 'docs/guide.md', content: '按需规则', alwaysApply: false, source: 'user' },
    ];
    const joined = assembleInheritedMainCapabilityBlocks(
      makeInput({
        diskRules,
        configuredRules: [],
        skills: [],
        mcpInstructions: null,
        pluginPromptSections: [],
      }),
    ).join('\n');
    expect(joined).toContain('始终规则');
    expect(joined).toContain('按需规则');
  });
});
