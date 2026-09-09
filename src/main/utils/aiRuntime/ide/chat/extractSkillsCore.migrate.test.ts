/**
 * extractSkillsCore.migrate.test — auto 技能存量目录惰性迁移测试
 * 覆盖：顶层迁移、目标冲突跳过、幂等重跑、无 auto 目录静默
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { migrateLegacyAutoSkillDirs } from './extractSkillsCore';

/** 创建临时工作区目录 */
async function makeTmpWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skills-migrate-'));
}

describe('migrateLegacyAutoSkillDirs', () => {
  it('将 auto/alpha 迁移到顶层', async () => {
    const ws = await makeTmpWorkspace();
    const autoDir = path.join(ws, '.yuna', 'skills', 'auto', 'alpha');
    await fs.mkdir(autoDir, { recursive: true });
    await fs.writeFile(path.join(autoDir, 'SKILL.md'), '# alpha skill', 'utf8');

    await migrateLegacyAutoSkillDirs(path.join(ws, '.yuna', 'skills'));

    const moved = await fs.readFile(
      path.join(ws, '.yuna', 'skills', 'alpha', 'SKILL.md'),
      'utf8',
    );
    expect(moved).toBe('# alpha skill');
    // auto 目录被清空后残留应移除
    const leftover = await fs
      .access(path.join(ws, '.yuna', 'skills', 'auto', 'alpha'))
      .then(() => true)
      .catch(() => false);
    expect(leftover).toBe(false);
  });

  it('目标 slug 已存在时跳过并保留双方', async () => {
    const ws = await makeTmpWorkspace();
    const skills = path.join(ws, '.yuna', 'skills');
    const topSkill = path.join(skills, 'beta', 'SKILL.md');
    const autoSkill = path.join(skills, 'auto', 'beta', 'SKILL.md');
    await fs.mkdir(path.dirname(topSkill), { recursive: true });
    await fs.mkdir(path.dirname(autoSkill), { recursive: true });
    await fs.writeFile(topSkill, 'top version', 'utf8');
    await fs.writeFile(autoSkill, 'auto version', 'utf8');

    await migrateLegacyAutoSkillDirs(skills);

    expect(await fs.readFile(topSkill, 'utf8')).toBe('top version');
    // 冲突项保留在 auto 下不丢数据
    expect(await fs.readFile(autoSkill, 'utf8')).toBe('auto version');
  });

  it('重复调用幂等', async () => {
    const ws = await makeTmpWorkspace();
    const skills = path.join(ws, '.yuna', 'skills');
    const autoDir = path.join(skills, 'auto', 'gamma');
    await fs.mkdir(autoDir, { recursive: true });
    await fs.writeFile(path.join(autoDir, 'SKILL.md'), 'gamma content', 'utf8');

    await migrateLegacyAutoSkillDirs(skills);
    await migrateLegacyAutoSkillDirs(skills);

    expect(await fs.readFile(path.join(skills, 'gamma', 'SKILL.md'), 'utf8')).toBe(
      'gamma content',
    );
  });

  it('无 auto 目录时静默不抛错', async () => {
    const ws = await makeTmpWorkspace();
    await expect(migrateLegacyAutoSkillDirs(path.join(ws, '.yuna', 'skills'))).resolves.toBeUndefined();
  });
});
