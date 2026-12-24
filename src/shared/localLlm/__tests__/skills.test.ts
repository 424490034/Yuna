/**
 * RE 技能共享逻辑测试：SKILL.md 解析、合并、提示段与未知技能回答。
 */
import {
  mergeSkills,
  parseSkillFile,
  skillsPromptSection,
  unknownSkillText,
  withSkillsSection,
  type Skill,
} from '../skills';

describe('skills', () => {
  it('解析带 front matter 的 SKILL.md 并拒绝无效文件', () => {
    const parsed = parseSkillFile('---\nname: native-binary\ndescription: "REA prompt pack: Look at binaries"\n---\n# Method\nBody');
    expect('skill' in parsed).toBe(true);
    if ('skill' in parsed) {
      expect(parsed.skill.name).toBe('native-binary');
      expect(parsed.skill.description).toBe('Look at binaries');
      expect(parsed.skill.body).toContain('# Method');
    }
    expect('error' in parseSkillFile('no front matter')).toBe(true);
    expect('error' in parseSkillFile('---\nname: Bad Name\ndescription: x\n---\nbody')).toBe(true);
    expect('error' in parseSkillFile('---\nname: ok\n---\nbody')).toBe(true);
  });

  it('合并、提示段与未知技能回答', () => {
    const a: Skill = { name: 'a', description: 'A', body: '', source: 'bundled' };
    const b: Skill = { name: 'b', description: 'B', body: '', source: 'user' };
    const merged = mergeSkills([a], [b]);
    expect(merged.map((s) => s.name)).toEqual(['a', 'b']);
    const section = skillsPromptSection(merged);
    expect(section).toContain('load_skill');
    expect(withSkillsSection('base', section)).toContain('Skills');
    expect(withSkillsSection('base', '')).toBe('base');
    expect(unknownSkillText('nope', ['a'])).toContain('no skill "nope"');
    expect(unknownSkillText(null, [])).toContain('No skills');
  });
});
