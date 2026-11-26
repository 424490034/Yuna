import {
  applyManualRuleInvocationsCore,
  bucketDiskRules,
  collectDirContextEntries,
  detectMagicKeywords,
  enforceConfiguredRuleBlocksBudget,
  enforceRulesTotalBudget,
  enforceSystemPromptBudget,
  matchSlashCommand,
  matchSkillPrefix,
  normalizeConfiguredRules,
  normalizeConfiguredRulesFromOrigin,
  normalizeUserSkillsRaw,
  parseRuleFrontmatter,
  pathMatchesGlobCore,
  prepareAgentUserTurn,
  renderAlwaysRuleBlocks,
  renderCommandBody,
  renderDirContextBlock,
  renderDiskAlwaysRulesBlock,
  renderGlobMatchedRuleBlocks,
  renderMagicKeywordNotice,
  renderRulesIndexBlock,
  renderRulesSystemBlock,
  resolveSideCommandQuestion,
  stripFrontmatter,
  type AgentPrepCommand,
} from '../chat/agentMessagePrepCore';

/** collectDirContextEntries：深层目录规则文件筛选 */
describe('collectDirContextEntries', () => {
  it('仅保留深度≥2 的规则文件，排除忽略目录与根级文件', () => {
    const files = [
      'AGENTS.md',
      'packages/ide/AGENTS.md',
      'packages/ide/CLAUDE.md',
      'node_modules/x/AGENTS.md',
      'docs/GEMINI.md',
      'src/index.ts',
    ];
    expect(collectDirContextEntries(files)).toEqual([
      'docs/GEMINI.md',
      'packages/ide/AGENTS.md',
      'packages/ide/CLAUDE.md',
    ]);
  });

  it('去重并截断至上限', () => {
    const many = Array.from({ length: 250 }, (_, i) => `d${i}/AGENTS.md`);
    expect(collectDirContextEntries(many)).toHaveLength(200);
  });

  it('反斜杠路径归一化', () => {
    expect(collectDirContextEntries(['a\\b\\AGENTS.md'])).toEqual(['a/b/AGENTS.md']);
  });
});

/** renderDirContextBlock：目录规则指针块渲染 */
describe('renderDirContextBlock', () => {
  it('空列表返回 null', () => {
    expect(renderDirContextBlock([])).toBeNull();
  });

  it('逐条相对路径 + MUST read_file 指令', () => {
    const block = renderDirContextBlock(['packages/ide/AGENTS.md']);
    expect(block).toContain('【目录规则指引】');
    expect(block).toContain('packages/ide/AGENTS.md');
    expect(block).toContain('MUST');
    expect(block).toContain('read_file');
  });

  it('超上限截断附省略提示', () => {
    const entries = Array.from({ length: 210 }, (_, i) => `d${i}/AGENTS.md`);
    const block = renderDirContextBlock(entries);
    expect(block).toContain('省略');
  });
});

describe('agentMessagePrepCore 轮次消息预处理', () => {
  const commands = [
    { name: '部署', slash: 'deploy', body: '部署到 $ARGUMENTS 环境', invocation: 'template' as const },
    { name: '计划', slash: 'plan', body: '按需说明', invocation: 'prompt' as const },
    { name: '长命令', slash: 'planx', body: 'b', invocation: 'template' as const },
  ];
  const skills = [{ slug: 'code-review', content: '审查步骤正文' }];
  const rules = [
    // info 规则目录内未声明 alwaysApply 的文件仅进索引，恒注入需显式标记
    { relPath: '.yuna/rules/Style.md', content: '使用中文注释', alwaysApply: true },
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

  it('matchSkillPrefix 支持句中任意位置并保留前后正文', () => {
    const hit = matchSkillPrefix('请用 ./code-review 重点看登录', skills);
    expect(hit?.skill.slug).toBe('code-review');
    expect(hit?.rest).toBe('请用 重点看登录');
  });

  it('matchSlashCommand 支持句中任意位置并保留前后正文', () => {
    const hit = matchSlashCommand('请先 /deploy 生产 再继续', commands);
    expect(hit?.command.slash).toBe('deploy');
    expect(hit?.rest).toBe('请先 生产 再继续');
    // info URL 路径与非边界斜杠不误命中
    expect(matchSlashCommand('see https://example.com/deploy', commands)).toBeNull();
    expect(matchSlashCommand('path/to/deploy', commands)).toBeNull();
  });

  it('renderCommandBody 统一宏填充', () => {
    expect(renderCommandBody('部署到 $ARGUMENTS', 'prod')).toBe('部署到 prod');
    expect(renderCommandBody('a {{args}} b {{input}}', 'x')).toBe('a x b x');
  });

  it('resolveSideCommandQuestion 仅接管 side:true 文件命令并展开参数', () => {
    const sideCommands: AgentPrepCommand[] = [
      { name: '侧问', slash: 'ask', body: '解释 $ARGUMENTS', side: true },
      { name: '普通', slash: 'plain', body: '普通 $ARGUMENTS' },
    ];
    const hit = resolveSideCommandQuestion('/ask 这段代码', sideCommands);
    expect(hit?.command.slash).toBe('ask');
    expect(hit?.question).toBe('解释 这段代码');
    // info 无参数时占位为空，不注入占位符
    expect(resolveSideCommandQuestion('/ask', sideCommands)?.question).toBe('解释');
    // info 未声明 side 或未命中命令时不接管
    expect(resolveSideCommandQuestion('/plain x', sideCommands)).toBeNull();
    expect(resolveSideCommandQuestion('/unknown x', sideCommands)).toBeNull();
    // info 命令目录宏按正斜杠展开，便于侧问直接读取命令目录内资源
    const dirCommand: AgentPrepCommand[] = [
      {
        name: '目录',
        slash: 'dir',
        body: '读取 ${CLAUDE_SKILL_DIR}/ref.md 并回答 $ARGUMENTS',
        side: true,
        commandDir: 'C:\\ws\\commands',
      },
    ];
    expect(resolveSideCommandQuestion('/dir 问题', dirCommand)?.question).toBe(
      '读取 C:/ws/commands/ref.md 并回答 问题',
    );
  });

  it('prepareAgentUserTurn template 展开替换 userText', () => {
    const prep = prepareAgentUserTurn({ userText: '/deploy prod', commands, skills, rules: [] });
    expect(prep.userText).toBe('部署到 prod 环境');
    expect(prep.slashSystemBlock).toBeNull();
    expect(prep.skillSystemBlock).toBeNull();
  });

  it('prepareAgentUserTurn prompt 模式剥离前缀注入说明', () => {
    const prep = prepareAgentUserTurn({ userText: '/plan 做登录', commands, skills, rules: [] });
    // info ：prompt 模式剥离 slash 前缀，userText 为参数
    expect(prep.userText).toBe('做登录');
    expect(prep.slashSystemBlock).toContain('按需说明');
    expect(prep.slashSystemBlock).toContain('/plan');
  });

  it('prepareAgentUserTurn 技能触发空参占位', () => {
    const prep = prepareAgentUserTurn({ userText: './code-review', commands, skills, rules: [] });
    // info ：仅 ./slug 无正文时 userText 占位，禁止空串发模型
    expect(prep.userText).toBe('（已调用 Skill，请先按系统指引读取技能正文再执行。）');
    // info 技能正文经 read skill://<name> 按需读取（触发轮 system 块为读取指引而非正文全文）
    expect(prep.skillSystemBlock).toContain('#### Skill: code-review');
    expect(prep.skillSystemBlock).toContain('read skill://code-review');
    expect(prep.skillSystemBlock).not.toContain('审查步骤正文');
  });

  it('prepareAgentUserTurn 技能触发指引且规则恒注入', () => {
    const prep = prepareAgentUserTurn({
      userText: './code-review 检查 src',
      commands,
      skills,
      rules,
    });
    expect(prep.userText).toBe('检查 src');
    expect(prep.skillSystemBlock).toContain('read skill://code-review');
    expect(prep.rulesSystemBlock).toContain('使用中文注释');
    expect(prep.rulesSystemBlock).toContain('Style.md');
  });

  it('prepareAgentUserTurn inline_body 技能全文走 user 消息而非 system', () => {
    const inlineSkills = [
      {
        slug: 'dynamic-ui',
        content: '可视化契约正文',
        name: 'dynamic-ui',
        description: '内联可视化',
        inlineBody: true,
        skillDir: 'D:/ws/.yuna/skills/dynamic-ui',
      },
    ];
    const prep = prepareAgentUserTurn({
      userText: './dynamic-ui 画一个对比图',
      commands,
      skills: inlineSkills,
      rules: [],
    });
    // info userText 保留业务正文（前缀已剥离）
    expect(prep.userText).toBe('画一个对比图');
    // info system 块仅触发头 + 指引，不含正文全文（防 system 每轮重复计费）
    expect(prep.skillSystemBlock).toContain('#### Skill: dynamic-ui');
    expect(prep.skillSystemBlock).toContain('已随本轮用户消息注入');
    expect(prep.skillSystemBlock).not.toContain('可视化契约正文');
    // info 全文按 user-invocation 模板注入 skillPromptMessage（user 消息通道）：
    // 触发来源声明 + 全文 + 技能目录相对路径解析指引 + 可选用户参数行
    expect(prep.skillPromptMessage).toContain('[IMPORTANT: User invoked the "dynamic-ui" skill');
    expect(prep.skillPromptMessage).toContain('可视化契约正文');
    expect(prep.skillPromptMessage).toContain('[Skill directory: D:/ws/.yuna/skills/dynamic-ui]');
    expect(prep.skillPromptMessage).toContain('read referenced assets and templates');
    expect(prep.skillPromptMessage).toContain('User: 画一个对比图');
  });

  it('prepareAgentUserTurn 非 inline_body 技能不产生 user 正文注入', () => {
    const prep = prepareAgentUserTurn({
      userText: './code-review 检查 src',
      commands,
      skills,
      rules: [],
    });
    expect(prep.skillPromptMessage).toBeNull();
    expect(prep.skillSystemBlock).toContain('read skill://code-review');
  });

  describe('/skill: 显式调用（W4）', () => {
    const namedSkills = [
      { slug: 'code-review', content: '审查步骤正文' },
      {
        slug: 'dynamic-ui',
        content: '可视化契约正文',
        name: 'dynamic-ui',
        inlineBody: true,
        skillDir: 'D:/ws/.yuna/skills/dynamic-ui',
      },
      {
        slug: 'beta',
        content: '命名空间正文',
        name: 'yuna/beta',
      },
    ];

    it('/skill: 开头式命中并剥 token（args 作为正文）', () => {
      const prep = prepareAgentUserTurn({
        userText: '/skill:code-review 重点看登录',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(prep.userText).toBe('重点看登录');
      expect(prep.skillSystemBlock).toContain('#### Skill: code-review');
      expect(prep.skillSystemBlock).toContain('read skill://code-review');
      expect(prep.skillHitInfo?.slug).toBe('code-review');
      expect(prep.skillHitInfo?.name).toBe('code-review');
    });

    it('/skill: 嵌式命中（前后文合并为 args）', () => {
      const prep = prepareAgentUserTurn({
        userText: '请 /skill:code-review 重点看登录',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(prep.userText).toBe('请 重点看登录');
      expect(prep.skillSystemBlock).toContain('read skill://code-review');
    });

    it('/skill: 命名空间整名匹配', () => {
      const prep = prepareAgentUserTurn({
        userText: '/skill:yuna/beta 执行',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(prep.userText).toBe('执行');
      expect(prep.skillSystemBlock).toContain('#### Skill: yuna/beta');
      expect(prep.skillHitInfo?.slug).toBe('beta');
    });

    it('/skill: 命中 inline_body 技能走 user 消息全文注入', () => {
      const prep = prepareAgentUserTurn({
        userText: '/skill:dynamic-ui 画一个对比图',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(prep.userText).toBe('画一个对比图');
      expect(prep.skillPromptMessage).toContain('可视化契约正文');
      expect(prep.skillPromptMessage).toContain('User: 画一个对比图');
      expect(prep.skillHitInfo?.filePath).toBe('D:/ws/.yuna/skills/dynamic-ui/SKILL.md');
    });

    it('/skill: 未命中清单技能不触发且正文原样保留（不阻断 slash 命令判定）', () => {
      const prep = prepareAgentUserTurn({
        userText: '/skill:missing-skill 做事',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(prep.userText).toBe('/skill:missing-skill 做事');
      expect(prep.skillSystemBlock).toBeNull();
      expect(prep.skillPromptMessage).toBeNull();
      expect(prep.skillHitInfo).toBeNull();
      // info 未知 /skill: 不吞掉同轮 slash 命令（prompt 模式说明块照常注入）
      const withSlash = prepareAgentUserTurn({
        userText: '/skill:missing-skill 之后 /plan 做登录',
        commands,
        skills: namedSkills,
        rules: [],
      });
      expect(withSlash.slashSystemBlock).toContain('/plan');
      expect(withSlash.skillHitInfo).toBeNull();
    });

    it('/skill: 优先于 ./slug（同轮双 token 时 /skill: 胜出）', () => {
      const prep = prepareAgentUserTurn({
        userText: '开始 /skill:code-review 然后 ./code-review',
        commands,
        skills: namedSkills,
        rules: [],
      });
      // info /skill: 先解析命中：args=开始 然后 ./code-review（./slug token 保留为正文）
      expect(prep.userText).toBe('开始 然后 ./code-review');
      expect(prep.skillHitInfo?.slug).toBe('code-review');
    });
  });

  it('normalizeUserSkillsRaw 宽松归一设置域 skills（slug 剥 ./ 前缀 + content frontmatter 剥离）', () => {
    const normalized = normalizeUserSkillsRaw([
      {
        id: 's1',
        name: '代码审查',
        slug: './code-review',
        content: '---\nname: 代码审查\n---\n审查步骤正文',
        description: '审查代码',
      },
      { id: 's2', name: '无内容', slug: 'empty-skill', content: '' },
      { id: 's3', name: '缺 slug', content: '正文' },
      null,
      'junk',
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]?.slug).toBe('code-review');
    expect(normalized[0]?.content).toBe('审查步骤正文');
    expect(normalized[0]?.name).toBe('代码审查');
    expect(normalized[0]?.description).toBe('审查代码');
  });

  it('normalizeUserSkillsRaw 无正文时用 description 兜底（保证 skillSystemBlock 有可执行说明）', () => {
    const normalized = normalizeUserSkillsRaw([
      { id: 's1', name: '提示型', slug: 'hint-only', content: '', description: '按描述执行的工作流' },
    ]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0]?.content).toBe('按描述执行的工作流');
  });
});

describe('agentMessagePrepCore 注入总量护栏', () => {
  it('enforceRulesTotalBudget 预算内全量保留', () => {
    const rules = [
      { relPath: 'a.md', content: '规则甲' },
      { relPath: 'b.md', content: '规则乙' },
    ];
    const out = enforceRulesTotalBudget(rules, 10_000);
    expect(out.rules).toHaveLength(2);
    expect(out.droppedCount).toBe(0);
    expect(out.demotedRules).toHaveLength(0);
  });

  it('enforceRulesTotalBudget 超预算条目降级 demotedRules（不再注入假截断条目）', () => {
    const rules = [
      { relPath: 'a.md', content: 'x'.repeat(6_000) },
      { relPath: 'b.md', content: 'y'.repeat(6_000) },
      { relPath: 'c.md', content: 'z'.repeat(6_000) },
    ];
    const out = enforceRulesTotalBudget(rules, 8_000);
    // info 首条恒保留，超预算条目移入降级列表（索引化，不再静默丢弃）
    expect(out.rules[0]?.relPath).toBe('a.md');
    expect(out.rules).toHaveLength(1);
    expect(out.droppedCount).toBe(2);
    expect(out.demotedRules.map((r) => r.relPath)).toEqual(['b.md', 'c.md']);
    expect(out.rules.some((r) => r.relPath.includes('截断'))).toBe(false);
  });

  it('enforceRulesTotalBudget 空列表零开销', () => {
    const out = enforceRulesTotalBudget([], 1_000);
    expect(out.rules).toHaveLength(0);
    expect(out.droppedCount).toBe(0);
    expect(out.demotedRules).toHaveLength(0);
    expect(out.degradations).toEqual([]);
  });

  it('enforceRulesTotalBudget 超预算回传降级文案（类目标注 rule）', () => {
    const rules = [
      { relPath: 'a.md', content: 'x'.repeat(6_000) },
      { relPath: 'b.md', content: 'y'.repeat(6_000) },
      { relPath: 'c.md', content: 'z'.repeat(6_000) },
    ];
    const out = enforceRulesTotalBudget(rules, 8_000);
    expect(out.degradations.length).toBeGreaterThan(0);
    expect(out.degradations[0]).toContain('rule');
    expect(out.degradations[0]).toContain('降级');
  });

  it('prepareAgentUserTurn 汇总规则预算降级文案进装配结果', () => {
    const bigRules = [
      { relPath: 'a.md', content: 'x'.repeat(60_000), alwaysApply: true },
      { relPath: 'b.md', content: 'y'.repeat(60_000), alwaysApply: true },
    ];
    const prep = prepareAgentUserTurn({
      userText: '正常提问',
      commands: [],
      skills: [],
      rules: bigRules,
    });
    expect(prep.ruleBudgetDegradations.length).toBeGreaterThan(0);
    // info 首条恒保留，超预算条目仍索引化（注入判定结果不变）
    expect(prep.rulesSystemBlock).toContain('a.md');
    expect(prep.rulesIndexBlock).toContain('b.md');
  });

  it('prepareAgentUserTurn 预算内降级文案为空', () => {
    const prep = prepareAgentUserTurn({
      userText: '正常提问',
      commands: [],
      skills: [],
      rules: [{ relPath: '.yuna/rules/Style.md', content: '使用中文注释' }],
    });
    expect(prep.ruleBudgetDegradations).toEqual([]);
  });

  it('renderDiskAlwaysRulesBlock 恒注入桶先去重再预算（被包含副本不注入）', () => {
    // info 两规则正文互为包含（b.md 与 a.md 全同），先到先得仅保留 a.md
    const block = renderDiskAlwaysRulesBlock([
      { relPath: 'a.md', content: '共享段落一\n\n共享段落二', alwaysApply: true },
      { relPath: 'b.md', content: '共享段落一\n\n共享段落二', alwaysApply: true },
      { relPath: 'c.md', content: '独立正文', alwaysApply: true },
    ]);
    expect(block).toContain('a.md');
    expect(block).not.toContain('b.md');
    expect(block).toContain('c.md');
  });

  it('enforceSystemPromptBudget 预算内 sections 全保留', () => {
    const sections = ['身份指令', '结构摘要', '记忆索引'];
    const out = enforceSystemPromptBudget(sections, 10_000);
    expect(out).toEqual(sections);
  });

  it('enforceSystemPromptBudget 超预算丢弃后续段且首段恒保留', () => {
    const sections = [
      '你是 IDE 智能助手。',
      `大段A：${'a'.repeat(50_000)}`,
      `大段B：${'b'.repeat(50_000)}`,
    ];
    const out = enforceSystemPromptBudget(sections, 60_000);
    expect(out[0]).toBe('你是 IDE 智能助手。');
    expect(out.some((s) => s.startsWith('大段A'))).toBe(true);
    expect(out.some((s) => s.startsWith('大段B'))).toBe(false);
    expect(out[out.length - 1]).toContain('系统提示超过');
  });

  it('enforceSystemPromptBudget 空数组原样返回', () => {
    expect(enforceSystemPromptBudget([])).toEqual([]);
  });

  it('enforceConfiguredRuleBlocksBudget 预算内全保留且无降级文案', () => {
    const blocks = ['#### Rule: 甲\n短规则', '#### Rule: 乙\n短规则'];
    const out = enforceConfiguredRuleBlocksBudget(blocks);
    expect(out.blocks).toEqual(blocks);
    expect(out.degradations).toEqual([]);
  });

  it('enforceConfiguredRuleBlocksBudget 超预算丢弃后续块并回传降级文案', () => {
    const blocks = [
      `#### Rule: 甲\n${'a'.repeat(30_000)}`,
      `#### Rule: 乙\n${'b'.repeat(30_000)}`,
    ];
    const out = enforceConfiguredRuleBlocksBudget(blocks, 40_000);
    expect(out.blocks.some((b) => b.includes('甲'))).toBe(true);
    expect(out.blocks.some((b) => b.includes('乙'))).toBe(false);
    expect(out.blocks[out.blocks.length - 1]).toContain('设置规则总预算');
    expect(out.degradations.length).toBeGreaterThan(0);
  });

  it('prepareAgentUserTurn 超长 always 规则正文被截断', () => {
    const huge = [
      {
        id: 'r-huge',
        name: '巨型规则',
        content: '长'.repeat(30_000),
        scope: 'always' as const,
        enabled: true,
      },
    ];
    const prep = prepareAgentUserTurn({
      userText: '正常提问',
      commands: [],
      skills: [],
      rules: [],
      configuredRules: huge,
    });
    expect(prep.configuredRuleBlocks).toHaveLength(1);
    expect(prep.configuredRuleBlocks[0]).toContain('规则正文截断');
    expect(prep.configuredRuleBlocks[0].length).toBeLessThan(21_000);
  });
});

describe('agentMessagePrepCore 设置域规则三 scope', () => {
  /** 构造规则条目（测试简写） */
  const rule = (overrides: Record<string, unknown>) =>
    ({ id: 'r1', name: '命名规范', content: '组件大驼峰', scope: 'always', enabled: true, ...overrides });

  it('normalizeConfiguredRules 宽松校验丢弃非法条目', () => {
    const out = normalizeConfiguredRules([
      rule({}),
      rule({ id: 'r2', name: '无正文', content: '  ', scope: 'always' }),
      rule({ id: 'r3', name: '非法scope', content: 'x', scope: 'bogus' }),
      // info 禁用条目合法保留（注入层过滤 enabled），非对象直接丢弃
      rule({ id: 'r4', name: '禁用', content: 'x', scope: 'always', enabled: false }),
      'junk',
      null,
    ]);
    expect(out.map((r) => r.id)).toEqual(['r1', 'r4']);
    expect(out.find((r) => r.id === 'r4')?.enabled).toBe(false);
  });

  it('normalizeConfiguredRules enabled 缺省视为启用', () => {
    const out = normalizeConfiguredRules([rule({ enabled: undefined })]);
    expect(out).toHaveLength(1);
    expect(out[0]?.enabled).toBe(true);
  });

  it('renderAlwaysRuleBlocks 仅输出 enabled+always', () => {
    const rules = normalizeConfiguredRules([
      rule({}),
      rule({ id: 'r2', name: 'glob规则', scope: 'glob', globPattern: '**/*.ts' }),
      rule({ id: 'r3', name: '禁用always', enabled: false }),
    ]);
    const blocks = renderAlwaysRuleBlocks(rules);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toBe('#### Rule: 命名规范\n组件大驼峰');
  });

  it('pathMatchesGlobCore 完整路径与 basename 两级匹配', () => {
    expect(pathMatchesGlobCore('src/a.ts', '**/*.ts')).toBe(true);
    expect(pathMatchesGlobCore('src/components/Button.tsx', '**/*.tsx')).toBe(true);
    // info basename 兜底：模式只写文件名时任意目录下同名文件命中
    expect(pathMatchesGlobCore('deep/nest/README.md', 'README.md')).toBe(true);
    expect(pathMatchesGlobCore('src/a.js', '**/*.ts')).toBe(false);
    expect(pathMatchesGlobCore('src/a.ts', '')).toBe(false);
  });

  it('renderGlobMatchedRuleBlocks 按 atPaths 命中注入', () => {
    const rules = normalizeConfiguredRules([
      rule({ id: 'r1', name: 'TS规范', scope: 'glob', globPattern: '**/*.ts' }),
      rule({ id: 'r2', name: 'MD规范', scope: 'glob', globPattern: '**/*.md' }),
      rule({ id: 'r3', name: '无模式glob', scope: 'glob' }),
    ]);
    const blocks = renderGlobMatchedRuleBlocks(rules, ['src/a.ts']);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toBe('#### Rule（路径匹配）: TS规范\n组件大驼峰');
    // info 空 atPaths 不注入
    expect(renderGlobMatchedRuleBlocks(rules, [])).toHaveLength(0);
  });
});

describe('agentMessagePrepCore manual 规则 @rule 调用', () => {
  const rules = normalizeConfiguredRules([
    { id: '6f1c2a34-0000-4000-8000-000000000001', name: '安全审查', content: '检查注入风险', scope: 'manual', enabled: true },
    { id: 'm2', name: '禁用手动', content: '不应出现', scope: 'manual', enabled: false },
    { id: 'm3', name: 'always规则', content: '不应被 @rule 命中', scope: 'always', enabled: true },
  ]);

  it('引号名称命中并剥离标记', () => {
    const r = applyManualRuleInvocationsCore('请执行 @rule:"安全审查" 任务', rules);
    expect(r.userText).toBe('请执行 任务');
    expect(r.manualBlocks).toEqual(['#### Rule（手动 @rule）: 安全审查\n检查注入风险']);
  });

  it('裸 token 与 id 均可命中', () => {
    const byName = applyManualRuleInvocationsCore('@rule:安全审查 开始', rules);
    expect(byName.userText).toBe('开始');
    expect(byName.manualBlocks[0]).toContain('检查注入风险');
    const byId = applyManualRuleInvocationsCore(
      '@rule:6f1c2a34-0000-4000-8000-000000000001 开始',
      rules,
    );
    expect(byId.userText).toBe('开始');
    expect(byId.manualBlocks[0]).toContain('检查注入风险');
  });

  it('未命中名称输出占位提示块', () => {
    const r = applyManualRuleInvocationsCore('@rule:不存在 x', rules);
    expect(r.manualBlocks[0]).toContain('未找到匹配项');
  });

  it('禁用与非 manual 规则不被命中', () => {
    const disabled = applyManualRuleInvocationsCore('@rule:禁用手动 x', rules);
    expect(disabled.manualBlocks[0]).toContain('未找到匹配项');
    const always = applyManualRuleInvocationsCore('@rule:always规则 x', rules);
    expect(always.manualBlocks[0]).toContain('未找到匹配项');
  });

  it('无 manual 规则时原样返回', () => {
    const r = applyManualRuleInvocationsCore('@rule:x 保持原样', []);
    expect(r.userText).toBe('@rule:x 保持原样');
    expect(r.manualBlocks).toEqual([]);
  });
});

describe('agentMessagePrepCore 三 scope 集成与 readableRoots', () => {
  const commands = [
    {
      name: '计划',
      slash: 'plan',
      body: '按需说明',
      invocation: 'prompt' as const,
      commandDir: 'D:/ws/.yuna/commands/plan',
    },
  ];
  const skills = [
    { slug: 'code-review', content: '审查步骤正文', skillDir: 'D:/ws/.yuna/skills/code-review' },
  ];
  const configuredRules = normalizeConfiguredRules([
    { id: 'a1', name: '总规范', content: '恒注入', scope: 'always', enabled: true },
    {
      id: 'g1',
      name: 'TS规范',
      content: 'ts 命中注入',
      scope: 'glob',
      globPattern: '**/*.ts',
      enabled: true,
    },
    { id: 'm1', name: '安全审查', content: '手动注入', scope: 'manual', enabled: true },
  ]);

  it('always 恒注入、glob 按 @ 路径命中、manual 剥离标记', () => {
    const prep = prepareAgentUserTurn({
      userText: '检查 @src/a.ts 并 @rule:安全审查',
      commands,
      skills,
      rules: [],
      configuredRules,
      workspaceFiles: ['src/a.ts', 'docs/b.md'],
    });
    expect(prep.configuredRuleBlocks).toHaveLength(3);
    expect(prep.configuredRuleBlocks[0]).toContain('#### Rule: 总规范');
    expect(prep.configuredRuleBlocks[1]).toContain('#### Rule（路径匹配）: TS规范');
    expect(prep.configuredRuleBlocks[2]).toContain('#### Rule（手动 @rule）: 安全审查');
    expect(prep.userText).toBe('检查 @src/a.ts 并');
    expect(prep.atPaths).toEqual(['src/a.ts']);
  });

  it('skill 命中收集 skillDir 为 readableRoots', () => {
    const prep = prepareAgentUserTurn({
      userText: './code-review 检查',
      commands,
      skills,
      rules: [],
      configuredRules,
      workspaceFiles: [],
    });
    expect(prep.readableRoots).toEqual(['D:/ws/.yuna/skills/code-review']);
    expect(prep.configuredRuleBlocks[0]).toContain('总规范');
  });

  it('未显式触发时渲染索引块并收集全部技能根', () => {
    const multi = [
      { slug: 'alpha', content: 'A 正文', description: 'A 描述', skillDir: 'D:/ws/.yuna/skills/alpha' },
      { slug: 'beta', content: 'B 正文', skillDir: 'D:/ws/.yuna/skills/beta' },
    ];
    const prep = prepareAgentUserTurn({ userText: '普通消息', commands: [], skills: multi, rules: [] });
    expect(prep.skillsIndexBlock).toContain('- alpha: A 描述');
    expect(prep.skillsIndexBlock).toContain('- beta');
    expect(prep.skillIndexRoots).toEqual([
      expect.stringContaining('skills/alpha'),
      expect.stringContaining('skills/beta'),
    ]);
  });

  it('./slug 显式触发时索引块常驻（护缓存头）且索引根不重复收集', () => {
    const multi = [
      { slug: 'alpha', content: 'A 正文', skillDir: 'D:/ws/.yuna/skills/alpha' },
      { slug: 'beta', content: 'B 正文', skillDir: 'D:/ws/.yuna/skills/beta' },
    ];
    const prep = prepareAgentUserTurn({ userText: './alpha 执行', commands: [], skills: multi, rules: [] });
    // info 触发轮 system 块为读取指引（正文经 read skill://alpha 按需获取）
    expect(prep.skillSystemBlock).toContain('read skill://alpha');
    expect(prep.skillSystemBlock).not.toContain('A 正文');
    // info 索引块常驻：避免触发轮从缓存头摘除索引导致连续两轮 system 前缀漂移
    expect(prep.skillsIndexBlock).toContain('- alpha');
    expect(prep.skillsIndexBlock).toContain('- beta');
    expect(prep.skillIndexRoots).toEqual([
      expect.stringContaining('skills/alpha'),
      expect.stringContaining('skills/beta'),
    ]);
  });

  it('无技能时索引块与索引根均为空', () => {
    const prep = prepareAgentUserTurn({ userText: 'x', commands: [], skills: [], rules: [] });
    expect(prep.skillsIndexBlock).toBeNull();
    expect(prep.skillIndexRoots).toHaveLength(0);
  });

  it('user 级：合法条目透传并标记 origin=user', () => {
    const out = normalizeConfiguredRulesFromOrigin(
      [{ id: 'r1', name: 'N', content: 'C', scope: 'always', enabled: true }],
      'user',
    );
    expect(out.rules).toEqual([
      { id: 'r1', name: 'N', content: 'C', scope: 'always', enabled: true, origin: 'user' },
    ]);
    expect(out.droppedCount).toBe(0);
  });

  it('project 级：非法条目剔除并计数（缺 content/scope 非法/非对象）', () => {
    const out = normalizeConfiguredRulesFromOrigin(
      [
        { id: 'r1', name: 'N', content: 'C', scope: 'always' },
        { id: 'r2', name: 'N', scope: 'always' },
        { id: 'r3', name: 'N', content: 'C', scope: 'bogus' },
        'junk',
        null,
      ],
      'project',
    );
    expect(out.rules).toHaveLength(1);
    expect(out.rules[0]!.origin).toBe('project');
    expect(out.droppedCount).toBe(4);
  });

  it('globPattern 非字符串丢弃该字段但保留条目', () => {
    const out = normalizeConfiguredRulesFromOrigin(
      [{ id: 'r1', name: 'N', content: 'C', scope: 'glob', globPattern: 123 }],
      'project',
    );
    expect(out.rules[0]!.globPattern).toBeUndefined();
    expect(out.droppedCount).toBe(0);
  });

  it('非数组输入返回空并计 0 丢弃', () => {
    expect(normalizeConfiguredRulesFromOrigin('bad', 'user')).toEqual({
      rules: [],
      droppedCount: 0,
    });
  });

  it('renderRulesSystemBlock 块头标注来源目录清单', () => {
    const block = renderRulesSystemBlock([
      { relPath: '.yuna/rules/Style.md', content: '使用中文注释' },
    ]);
    expect(block).toContain('来源 AGENTS.md、.yuna/rules、.claude/rules、.cursor/rules、.opencode/rules、CLAUDE.md');
    expect(block).toContain('--- .yuna/rules/Style.md ---');
  });

  it('project 轨规则名追加（项目级）后缀，user 轨维持原样', () => {
    const list = [
      { id: 'u1', name: '用户规范', content: 'CU', scope: 'always' as const, enabled: true, origin: 'user' as const },
      { id: 'p1', name: '项目规范', content: 'CP', scope: 'always' as const, enabled: true, origin: 'project' as const },
    ];
    const blocks = renderAlwaysRuleBlocks(list);
    expect(blocks[0]).toBe('#### Rule: 用户规范\nCU');
    expect(blocks[1]).toBe('#### Rule: 项目规范（项目级）\nCP');
  });

  it('glob/manual 块同样应用（项目级）标注', () => {
    const project = { id: 'p1', name: 'P', content: 'C', scope: 'glob' as const, globPattern: 'src/**', enabled: true, origin: 'project' as const };
    expect(renderGlobMatchedRuleBlocks([project], ['src/a.ts'])[0]).toContain('#### Rule（路径匹配）: P（项目级）');
    const manual = { id: 'm1', name: 'M', content: 'C', scope: 'manual' as const, enabled: true, origin: 'project' as const };
    const out = applyManualRuleInvocationsCore('@rule:M', [manual]);
    expect(out.manualBlocks[0]).toContain('#### Rule（手动 @rule）: M（项目级）');
  });

  it('prompt 命中收集 commandDir 为 readableRoots', () => {
    const prep = prepareAgentUserTurn({
      userText: '/plan 做登录',
      commands,
      skills,
      rules: [],
      workspaceFiles: [],
    });
    expect(prep.readableRoots).toEqual(['D:/ws/.yuna/commands/plan']);
  });

  it('无触发时 readableRoots 为空且无 workspaceFiles 跳过 atPaths', () => {
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands,
      skills,
      rules: [],
      configuredRules,
    });
    expect(prep.readableRoots).toEqual([]);
    expect(prep.atPaths).toEqual([]);
    expect(prep.configuredRuleBlocks).toHaveLength(1);
  });
});

describe('agentMessagePrepCore 磁盘规则 frontmatter 分桶（G1）', () => {
  it('parseRuleFrontmatter 解析 alwaysApply/globs/description 并剥离 frontmatter', () => {
    const parsed = parseRuleFrontmatter(
      '---\ndescription: TS 约定\nalwaysApply: false\nglobs: "**/*.ts"\n---\n正文A',
    );
    expect(parsed.body).toBe('正文A');
    expect(parsed.alwaysApply).toBe(false);
    expect(parsed.globPatterns).toEqual(['**/*.ts']);
    expect(parsed.description).toBe('TS 约定');
  });

  it('parseRuleFrontmatter 兼容单行数组与逗号串 globs', () => {
    const arr = parseRuleFrontmatter('---\nglobs: ["src/**/*.ts", "*.tsx"]\n---\nx');
    expect(arr.globPatterns).toEqual(['src/**/*.ts', '*.tsx']);
    const csv = parseRuleFrontmatter('---\nglobs: src/**/*.ts, *.tsx\n---\nx');
    expect(csv.globPatterns).toEqual(['src/**/*.ts', '*.tsx']);
  });

  it('parseRuleFrontmatter 无 frontmatter 时 body 即原文且元数据缺省', () => {
    const parsed = parseRuleFrontmatter('纯 md 规则正文');
    expect(parsed.body).toBe('纯 md 规则正文');
    expect(parsed.alwaysApply).toBeUndefined();
    expect(parsed.globPatterns).toBeUndefined();
    expect(parsed.description).toBeUndefined();
  });

  it('bucketDiskRules 三桶拆分：缺省恒注入 / false+globs 走路径 / false 无 globs 进清单', () => {
    const rules = [
      { relPath: 'AGENTS.md', content: '主规范' },
      { relPath: 'always.md', content: 'A', alwaysApply: true as const },
      { relPath: 'ts.mdc', content: 'G', alwaysApply: false as const, globPatterns: ['**/*.ts'] },
      { relPath: 'manual-md.mdc', content: 'R', alwaysApply: false as const, description: '按需读' },
    ];
    const buckets = bucketDiskRules(rules);
    expect(buckets.alwaysRules.map((r) => r.relPath)).toEqual(['AGENTS.md', 'always.md']);
    expect(buckets.globRules.map((r) => r.relPath)).toEqual(['ts.mdc']);
    expect(buckets.rulebookRules.map((r) => r.relPath)).toEqual(['manual-md.mdc']);
  });

  it('renderDiskAlwaysRulesBlock 仅恒注入桶且带预算截断', () => {
    const block = renderDiskAlwaysRulesBlock([
      { relPath: 'AGENTS.md', content: '主规范' },
      { relPath: 'lazy.mdc', content: '不应出现', alwaysApply: false, description: '按需' },
    ]);
    expect(block).toContain('主规范');
    expect(block).not.toContain('不应出现');
  });

  it('renderDiskAlwaysRulesBlock 含 APPEND_SYSTEM 追加指令且置于规则末尾', () => {
    const block = renderDiskAlwaysRulesBlock([
      { relPath: 'AGENTS.md', content: '主规范' },
      { relPath: '.yuna/APPEND_SYSTEM.md', content: '<!-- append-system -->\n追加指令：回复保持简洁。\n<!-- /append-system -->' },
    ]);
    expect(block).toContain('追加指令：回复保持简洁。');
    expect(block).toContain('<!-- append-system -->');
    // info 追加指令位于普通规则之后（末位权威段，与 loadWorkspaceRules 推入顺序一致）
    const blockText = block ?? '';
    expect(blockText.indexOf('主规范')).toBeLessThan(blockText.indexOf('<!-- append-system -->'));
  });

  it('prepareAgentUserTurn 磁盘 glob 规则 @ 路径命中注入、未命中进索引清单', () => {
    const diskRules = [
      { relPath: 'AGENTS.md', content: '主规范' },
      {
        relPath: '.cursor/rules/ts.mdc',
        content: 'ts 命中规则正文',
        alwaysApply: false as const,
        globPatterns: ['**/*.ts'],
        description: 'TS 约定',
      },
      {
        relPath: '.cursor/rules/lazy.mdc',
        content: '按需规则正文',
        alwaysApply: false as const,
        description: '迁移说明',
      },
    ];
    const hit = prepareAgentUserTurn({
      userText: '检查 @src/a.ts',
      commands: [],
      skills: [],
      rules: diskRules,
      workspaceFiles: ['src/a.ts'],
    });
    expect(hit.rulesSystemBlock).toContain('主规范');
    expect(hit.rulesSystemBlock).not.toContain('ts 命中规则正文');
    expect(hit.diskGlobRuleBlocks).toHaveLength(1);
    expect(hit.diskGlobRuleBlocks[0]).toContain('#### Rule（路径匹配）: .cursor/rules/ts.mdc');
    expect(hit.diskGlobRuleBlocks[0]).toContain('ts 命中规则正文');
    // info 未命中文件不出现在清单（已注入），按需规则出现在清单
    expect(hit.rulesIndexBlock).toContain('.cursor/rules/lazy.mdc');
    expect(hit.rulesIndexBlock).toContain('迁移说明');
    expect(hit.rulesIndexBlock).not.toContain('ts.mdc');

    const miss = prepareAgentUserTurn({
      userText: '普通问题不涉及文件',
      commands: [],
      skills: [],
      rules: diskRules,
      workspaceFiles: ['docs/readme.md'],
    });
    expect(miss.diskGlobRuleBlocks).toHaveLength(0);
    expect(miss.rulesIndexBlock).toContain('ts.mdc');
    expect(miss.rulesIndexBlock).toContain('TS 约定');
    expect(miss.rulesSystemBlock).toContain('主规范');
  });

  it('rulesIndexBlock 输出 manual 与未命中 glob 设置域规则名称', () => {
    const configuredRules = normalizeConfiguredRules([
      { id: 'm1', name: '安全审查', content: '手动注入', scope: 'manual', enabled: true },
      {
        id: 'g1',
        name: 'TS规范',
        content: '命中注入',
        scope: 'glob',
        globPattern: '**/*.ts',
        enabled: true,
      },
    ]);
    const block = renderRulesIndexBlock({
      diskRulebookRules: [{ relPath: 'docs/lazy.md', content: 'x', alwaysApply: false }],
      configuredRules,
      matchedConfiguredGlobNames: new Set(['TS规范']),
    });
    expect(block).toContain('@rule:安全审查');
    // info 已命中的 glob 规则不重复出现在清单
    expect(block).not.toContain('TS规范');
    expect(block).toContain('docs/lazy.md');

    // info 全部为空时返回 null（不注入）
    expect(
      renderRulesIndexBlock({
        diskRulebookRules: [],
        configuredRules: [],
        matchedConfiguredGlobNames: new Set(),
      }),
    ).toBeNull();
  });

  it('renderRulesIndexBlock 渲染预算降级条目并提示 read_file 回读', () => {
    const block = renderRulesIndexBlock({
      diskRulebookRules: [],
      configuredRules: [],
      matchedConfiguredGlobNames: new Set(),
      demotedRules: [{ relPath: 'big.md', content: 'x', description: '超大规范' }],
    });
    expect(block).toContain('big.md');
    expect(block).toContain('超大规范');
    expect(block).toContain('read_file');
  });

  it('degradeRulesToIndex 溢出保底：规则全文块置空且恒注入桶整体并入降级列表', () => {
    const diskRules = [
      { relPath: 'AGENTS.md', content: '主规范正文' },
      { relPath: 'extra.md', content: '附加规范正文' },
    ];
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [],
      rules: diskRules,
      degradeRulesToIndex: true,
    });
    expect(prep.rulesSystemBlock).toBeNull();
    expect(prep.rulesIndexBlock).toContain('AGENTS.md');
    expect(prep.rulesIndexBlock).toContain('extra.md');
    expect(prep.rulesIndexBlock).toContain('read_file');
  });
});

describe('detectMagicKeywords 魔法关键词检测', () => {
  it('独立小写词命中：ultrathink / orchestrate / chillax', () => {
    expect(detectMagicKeywords('ultrathink 这个 API 的失败模式')).toEqual(['ultrathink']);
    expect(detectMagicKeywords('帮我 orchestrate docs/plan.md 里的迁移')).toEqual(['orchestrate']);
    expect(detectMagicKeywords('chillax 直接给结论')).toEqual(['chillax']);
    // info 同句多关键词按出现顺序去重返回
    expect(detectMagicKeywords('ultrathink 后 orchestrate 全部迁移')).toEqual([
      'ultrathink',
      'orchestrate',
    ]);
  });

  it('非独立词形不触发（词缀/路径/调用语法）', () => {
    expect(detectMagicKeywords('Ultrathink 大写不触发')).toEqual([]);
    expect(detectMagicKeywords('orchestrated / orchestrate.ts / foo::orchestrate / orchestrate()')).toEqual([]);
    expect(detectMagicKeywords('orchestrate-migration 连字符不触发')).toEqual([]);
    expect(detectMagicKeywords('Chillax 大写不触发')).toEqual([]);
    expect(detectMagicKeywords('chillaxed / chillax.ts / foo::chillax / chillax()')).toEqual([]);
    expect(detectMagicKeywords('chillax-mode 连字符不触发')).toEqual([]);
  });

  it('代码块与行内代码中的关键词不触发', () => {
    expect(detectMagicKeywords('```\nultrathink\n```')).toEqual([]);
    expect(detectMagicKeywords('运行 `ultrathink` 脚本')).toEqual([]);
    expect(detectMagicKeywords('~~~\norchestrate\n~~~')).toEqual([]);
  });

  it('标点紧邻可触发（句子语气）', () => {
    expect(detectMagicKeywords('ultrathink, 再动手')).toEqual(['ultrathink']);
    expect(detectMagicKeywords('先 "orchestrate" 一下')).toEqual(['orchestrate']);
  });

  it('空文本返回空数组', () => {
    expect(detectMagicKeywords('')).toEqual([]);
  });
});

describe('renderMagicKeywordNotice 提示渲染', () => {
  it('命中关键词渲染对应 notice 块（语义指令文本）', () => {
    const notice = renderMagicKeywordNotice(['ultrathink', 'orchestrate']);
    expect(notice).toContain('<system-notice>');
    expect(notice).toContain('Multi-step reasoning');
    expect(notice).toContain('subagents');
  });

  it('chillax 渲染轻量推理隐藏提示', () => {
    const notice = renderMagicKeywordNotice(['chillax']);
    expect(notice).toContain('<system-notice>');
    expect(notice).toContain('Light touch: keep reasoning brief');
    expect(notice).not.toContain('subagents');
  });

  it('空命中返回 null（不注入）', () => {
    expect(renderMagicKeywordNotice([])).toBeNull();
  });
});

describe('技能索引溢出补发（W3 overflowSkills）', () => {
  it('主索引截断且启用 overflowSkills 时渲染补发块（尾部条目按相关性排序）', () => {
    const manySkills = Array.from({ length: 103 }, (_, i) => ({
      slug: `s${String(i).padStart(3, '0')}`,
      content: 'x',
      description: `第 ${i} 个技能`,
    }));
    const prep = prepareAgentUserTurn({
      userText: '请帮我处理 s102 相关任务',
      commands: [],
      skills: manySkills,
      rules: [],
      overflowSkills: { userText: '请帮我处理 s102 相关任务' },
    });
    // info 主索引截断附省略提示
    expect(prep.skillsIndexBlock).toContain('条技能省略');
    // info 补发块包含全部被截断条目；相关性命中的 s102 排在首位
    expect(prep.skillsOverflowBlock).toContain('其余可用技能');
    expect(prep.skillsOverflowBlock).toContain('- s102: 第 102 个技能');
    const entryIndex = (prep.skillsOverflowBlock ?? '').indexOf('- s102');
    expect(entryIndex).toBeGreaterThan(-1);
    expect((prep.skillsOverflowBlock ?? '').indexOf('- s101')).toBeGreaterThan(entryIndex);
    expect((prep.skillsOverflowBlock ?? '').indexOf('read skill://<slug>')).toBeGreaterThan(0);
  });

  it('调用方提供覆盖清单时优先使用（skills 非空）', () => {
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [{ slug: 'a', content: 'x' }],
      rules: [],
      overflowSkills: { skills: [{ slug: 'x1', content: 'x' }, { slug: 'x2', content: 'x' }] },
    });
    expect(prep.skillsOverflowBlock).toContain('- x1');
    expect(prep.skillsOverflowBlock).toContain('- x2');
    expect(prep.skillsOverflowBlock).toContain('共 2 条');
  });

  it('未启用 overflowSkills 时补发块恒为 null（输出零变化）', () => {
    const manySkills = Array.from({ length: 103 }, (_, i) => ({
      slug: `s${i}`,
      content: 'x',
    }));
    const prep = prepareAgentUserTurn({ userText: '普通消息', commands: [], skills: manySkills, rules: [] });
    expect(prep.skillsIndexBlock).toContain('条技能省略');
    expect(prep.skillsOverflowBlock).toBeNull();
  });

  it('补发清单内隐藏技能被过滤（与主索引 hide 口径一致）', () => {
    const prep = prepareAgentUserTurn({
      userText: '普通消息',
      commands: [],
      skills: [{ slug: 'a', content: 'x' }],
      rules: [],
      overflowSkills: { skills: [{ slug: 'hidden', content: 'x', hide: true }] },
    });
    expect(prep.skillsOverflowBlock).toBeNull();
  });
});
