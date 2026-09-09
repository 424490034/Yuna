/**
 * extractSkillsCore.config.test — AgentSkillExtractionSettings 配置消费测试
 * 覆盖：默认值回退 / enabled=false 关闭 / minToolCalls 覆盖 / maxAutoSkills 淘汰
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  resolveSkillExtractionSettings,
  shouldRunSkillExtraction,
  countExistingAutoSkills,
} from './extractSkillsCore';

describe('resolveSkillExtractionSettings', () => {
  it('缺省回退默认值（true/5/50）', () => {
    expect(resolveSkillExtractionSettings(undefined)).toEqual({
      enabled: true,
      minToolCallsForSkill: 5,
      maxAutoSkills: 50,
    });
  });

  it('配置覆盖默认值', () => {
    expect(
      resolveSkillExtractionSettings({
        enabled: false,
        minToolCallsForSkill: 2,
        maxAutoSkills: 3,
      }),
    ).toEqual({ enabled: false, minToolCallsForSkill: 2, maxAutoSkills: 3 });
  });

  it('部分字段配置时未提供字段回退默认', () => {
    expect(resolveSkillExtractionSettings({ minToolCallsForSkill: 2 })).toEqual({
      enabled: true,
      minToolCallsForSkill: 2,
      maxAutoSkills: 50,
    });
  });

  it('非法值（负数/非对象）回退默认', () => {
    expect(resolveSkillExtractionSettings({ minToolCallsForSkill: -1 })).toEqual({
      enabled: true,
      minToolCallsForSkill: 5,
      maxAutoSkills: 50,
    });
    expect(resolveSkillExtractionSettings('x' as never)).toEqual({
      enabled: true,
      minToolCallsForSkill: 5,
      maxAutoSkills: 50,
    });
  });
});

describe('shouldRunSkillExtraction 消费配置', () => {
  it('minToolCalls=2 时 2 次即触发', () => {
    expect(
      shouldRunSkillExtraction({ toolCallsSinceBaseline: 2, minToolCalls: 2 }),
    ).toBe(true);
  });

  it('enabled=false 时关闭', () => {
    expect(
      shouldRunSkillExtraction({ toolCallsSinceBaseline: 99, enabled: false }),
    ).toBe(false);
  });
});

describe('countExistingAutoSkills', () => {
  it('统计 auto_created 技能目录数', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-cfg-'));
    const skillsRoot = path.join(ws, '.yuna', 'skills');
    for (const slug of ['a', 'b']) {
      const dir = path.join(skillsRoot, slug);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(
        path.join(dir, 'SKILL.md'),
        `---\nname: ${slug}\nauto_created: true\n---\nbody`,
        'utf8',
      );
    }
    // 非 auto 技能不计入
    const manual = path.join(skillsRoot, 'manual-skill');
    await fs.mkdir(manual, { recursive: true });
    await fs.writeFile(path.join(manual, 'SKILL.md'), '---\nname: m\n---\nbody', 'utf8');

    expect(await countExistingAutoSkills(skillsRoot)).toBe(2);
  });

  it('目录缺失时返回 0', async () => {
    const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-cfg-'));
    expect(await countExistingAutoSkills(path.join(ws, '.yuna', 'skills'))).toBe(0);
  });
});
