/**
 * creatorPrompts.test — skill/rule Creator 完整系统提示测试
 * 基准：原版 skillCreatorPrompt / ruleCreatorPrompt 行为语义（路径适配 .yuna）
 */

import {
  buildSkillCreatorPrompt,
  buildRuleCreatorPrompt,
  appendRuleCreatorPathLock,
} from './creatorPrompts';

describe('buildSkillCreatorPrompt', () => {
  it('包含执行纪律、scopeBlock 替换与禁止假写盘指令', () => {
    const prompt = buildSkillCreatorPrompt({
      scope: 'project',
      workspaceRoot: 'D:/demo',
    });
    // 执行方式纪律（Agent + write_file/edit_file，必须落盘）
    expect(prompt).toContain('执行方式');
    expect(prompt).toContain('write_file');
    expect(prompt).toContain('SKILL.md');
    // project 作用域指向 .yuna/skills
    expect(prompt).toContain('.yuna/skills/<slug>/SKILL.md');
    expect(prompt).toContain('D:/demo');
    // 禁止假写盘
    expect(prompt).toContain('不要假装已写');
    // 触发方式说明（./slug）
    expect(prompt).toContain('./slug');
  });

  it('user 作用域提示全局落盘位置', () => {
    const prompt = buildSkillCreatorPrompt({
      scope: 'user',
      workspaceRoot: null,
    });
    expect(prompt).toContain('所有项目');
    expect(prompt).toContain('~/.yuna/skills');
  });
});

describe('buildRuleCreatorPrompt', () => {
  it('包含首轮问卷、mdc 模板与 glob 范围提示', () => {
    const prompt = buildRuleCreatorPrompt({
      ruleScope: 'glob',
      globPattern: '**/*.ts',
      workspaceRoot: 'D:/demo',
    });
    // Cursor 风格首轮问卷两条核心问题
    expect(prompt).toContain('这条规则要解决什么');
    expect(prompt).toContain('作用范围');
    // .mdc frontmatter 模板
    expect(prompt).toContain('alwaysApply');
    expect(prompt).toContain('globs');
    // 路径与预设 glob
    expect(prompt).toContain('.yuna/rules');
    expect(prompt).toContain('**/*.ts');
  });

  it('always 范围提示 alwaysApply: true 落盘', () => {
    const prompt = buildRuleCreatorPrompt({
      ruleScope: 'always',
      globPattern: undefined,
      workspaceRoot: null,
    });
    expect(prompt).toContain('alwaysApply: true');
    expect(prompt).toContain('始终附加');
  });

  it('manual 范围提示手动 @ 语义', () => {
    const prompt = buildRuleCreatorPrompt({
      ruleScope: 'manual',
      globPattern: undefined,
      workspaceRoot: 'D:/demo',
    });
    expect(prompt).toContain('手动');
    expect(prompt).toContain('alwaysApply: false');
  });
});

describe('appendRuleCreatorPathLock', () => {
  it('有工作区时追加路径锁段落（压过 .cursor/rules 指引）', () => {
    const base = '基础提示';
    const locked = appendRuleCreatorPathLock(base, true);
    expect(locked).toContain('基础提示');
    expect(locked).toContain('路径锁定');
    expect(locked).toContain('.yuna/rules');
    expect(locked).toContain('忽略');
    expect(locked.indexOf('基础提示')).toBeLessThan(locked.indexOf('路径锁定'));
  });

  it('无工作区时声明禁止假写盘', () => {
    const locked = appendRuleCreatorPathLock('', false);
    expect(locked).toContain('未打开工作区');
    expect(locked).toContain('禁止');
  });
});
