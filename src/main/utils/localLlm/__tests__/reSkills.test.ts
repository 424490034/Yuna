/**
 * RE 技能库测试：内置资源加载、用户目录覆盖与缓存。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSkillRoot, SkillLibrary } from '../reSkills';

const BUNDLED = path.join(process.cwd(), 'resources', 'local-llm', 're-skills');

describe('reSkills', () => {
  it('加载内置 RE 技能资源', async () => {
    const skills = await loadSkillRoot(BUNDLED, 'bundled');
    expect(skills.length).toBeGreaterThan(0);
    expect(skills.every((skill) => skill.name && skill.description && skill.body.length > 0)).toBe(true);
  });

  it('用户技能覆盖同名内置技能', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 're-skills-'));
    try {
      const bundled = await loadSkillRoot(BUNDLED, 'bundled');
      const first = bundled[0];
      await fs.promises.mkdir(path.join(root, first.name), { recursive: true });
      await fs.promises.writeFile(
        path.join(root, first.name, 'SKILL.md'),
        `---\nname: ${first.name}\ndescription: user override\n---\nuser body`,
      );
      const library = new SkillLibrary({ bundledDir: () => BUNDLED, userDir: () => root });
      const skills = await library.list();
      const overridden = skills.find((skill) => skill.name === first.name);
      expect(overridden?.source).toBe('user');
      expect(overridden?.body).toBe('user body');
      expect(await library.get(first.name)).toMatchObject({ description: 'user override' });
      expect(await library.get('missing')).toBeNull();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
