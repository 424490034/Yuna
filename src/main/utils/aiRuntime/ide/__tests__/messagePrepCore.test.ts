import {
  matchSlashCommand,
  matchSkillPrefix,
  prepareAgentUserTurn,
  renderCommandBody,
  stripFrontmatter,
} from '../chat/agentMessagePrepCore';

describe('agentMessagePrepCore 轮次消息预处理', () => {
  const commands = [
    { name: '部署', slash: 'deploy', body: '部署到 $ARGUMENTS 环境', invocation: 'template' as const },
    { name: '计划', slash: 'plan', body: '按需说明', invocation: 'prompt' as const },
    { name: '长命令', slash: 'planx', body: 'b', invocation: 'template' as const },
  ];
  const skills = [{ slug: 'code-review', content: '审查步骤正文' }];
  const rules = [
    { relPath: '.yuna/rules/Style.md', content: '使用中文注释' },
  ];

  it('stripFrontmatter 剥离 frontmatter 保留正文', () => {
    expect(stripFrontmatter('---\nname: x\n---\n正文')).toBe('正文');
    expect(stripFrontmatter('无 frontmatter')).toBe('无 frontmatter');
  });

  it('matchSlashCommand 最长 slash 优先且提取参数', () => {
    const hit = matchSlashCommand('/deploy prod', commands);
    expect(hit?.command.slash).toBe('deploy');
    expect(hit?.rest).toBe('prod');
    // info planx 输入不被 plan 吞并
    expect(matchSlashCommand('/planx xx', commands)?.command.slash).toBe('planx');
    expect(matchSlashCommand('/nope', commands)).toBeNull();
  });

  it('matchSkillPrefix 命中 ./slug 并剥前缀', () => {
    const hit = matchSkillPrefix('./code-review 重点看登录', skills);
    expect(hit?.skill.slug).toBe('code-review');
    expect(hit?.rest).toBe('重点看登录');
    expect(matchSkillPrefix('./missing', skills)).toBeNull();
  });

  it('renderCommandBody 统一宏填充', () => {
    expect(renderCommandBody('部署到 $ARGUMENTS', 'prod')).toBe('部署到 prod');
    expect(renderCommandBody('a {{args}} b {{input}}', 'x')).toBe('a x b x');
  });

  it('prepareAgentUserTurn template 展开替换 userText', () => {
    const prep = prepareAgentUserTurn({ userText: '/deploy prod', commands, skills, rules: [] });
    expect(prep.userText).toBe('部署到 prod 环境');
    expect(prep.slashSystemBlock).toBeNull();
    expect(prep.skillSystemBlock).toBeNull();
  });

  it('prepareAgentUserTurn prompt 模式剥离前缀注入说明', () => {
    const prep = prepareAgentUserTurn({ userText: '/plan 做登录', commands, skills, rules: [] });
    // info 对齐 Async：prompt 模式剥离 slash 前缀，userText 为参数
    expect(prep.userText).toBe('做登录');
    expect(prep.slashSystemBlock).toContain('按需说明');
    expect(prep.slashSystemBlock).toContain('/plan');
  });

  it('prepareAgentUserTurn 技能触发空参占位', () => {
    const prep = prepareAgentUserTurn({ userText: './code-review', commands, skills, rules: [] });
    // info 对齐 Async：仅 ./slug 无正文时 userText 占位，禁止空串发模型
    expect(prep.userText).toBe('（已调用 Skill，请按下列说明执行。）');
    expect(prep.skillSystemBlock).toContain('#### Skill: code-review');
    expect(prep.skillSystemBlock).toContain('审查步骤正文');
  });

  it('prepareAgentUserTurn 技能正文注入且规则恒注入', () => {
    const prep = prepareAgentUserTurn({
      userText: './code-review 检查 src',
      commands,
      skills,
      rules,
    });
    expect(prep.userText).toBe('检查 src');
    expect(prep.skillSystemBlock).toContain('审查步骤正文');
    expect(prep.rulesSystemBlock).toContain('使用中文注释');
    expect(prep.rulesSystemBlock).toContain('Style.md');
  });
});
