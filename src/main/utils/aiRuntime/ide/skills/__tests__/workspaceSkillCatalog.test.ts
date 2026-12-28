/**
 * @jest-environment node
 */
// info 设置页与运行时共享同一磁盘技能扫描口径：.agents 来源与工作区内 Junction
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../prompt/installedSkills', () => ({
  loadInstalledSkills: jest.fn().mockResolvedValue([]),
  loadEnabledInstalledSkills: jest.fn().mockResolvedValue([]),
}));

import {
  listWorkspaceDiskSkillsForSettings,
  loadWorkspaceDiskSkillsShared,
} from '../workspaceSkillCatalog';

/** 写入带 frontmatter 的技能文件 */
async function writeSkill(baseRoot: string, relDir: string, name: string): Promise<void> {
  const dir = path.join(baseRoot, relDir);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${name} description\n---\n${name} body`,
    'utf-8',
  );
}

describe('workspaceSkillCatalog', () => {
  it('设置页与运行时同源：包含 .agents 与工作区内 Junction 技能', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-skill-catalog-'));
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-skill-home-'));
    const homedirSpy = jest.spyOn(os, 'homedir').mockReturnValue(home);
    try {
      await writeSkill(root, path.join('.yuna', 'skills', 'alpha'), 'alpha');
      await writeSkill(root, path.join('.claude', 'skills', 'beta'), 'beta');
      await writeSkill(root, path.join('.agents', 'skills', 'gamma'), 'gamma');
      // info 目标位于技能根之外但在工作区根内；旧兼容扫描会因“必须落在技能根内”跳过
      await writeSkill(root, path.join('.shared', 'delta'), 'delta');
      await fs.mkdir(path.join(root, '.claude', 'skills'), { recursive: true });
      await fs.symlink(
        path.join(root, '.shared', 'delta'),
        path.join(root, '.claude', 'skills', 'delta'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      // info 用户级同名技能：项目级应优先且只展示一条
      await writeSkill(home, path.join('.claude', 'skills', 'alpha'), 'alpha-user');

      const entries = await listWorkspaceDiskSkillsForSettings(root);
      const slugs = entries.map((entry) => entry.slug);
      expect(slugs).toEqual(expect.arrayContaining(['alpha', 'beta', 'gamma', 'delta']));
      expect(slugs.filter((slug) => slug === 'alpha')).toHaveLength(1);
      const alpha = entries.find((entry) => entry.slug === 'alpha');
      expect(alpha?.origin).toBe('project');
      expect(alpha?.id).toBe('ws-skill-alpha');
      expect(entries.find((entry) => entry.slug === 'delta')?.origin).toBe('project');

      const runtime = await loadWorkspaceDiskSkillsShared(root, { customDirectories: [] });
      const runtimeSlugs = runtime.skills.map((skill) => skill.slug);
      expect(runtimeSlugs).toEqual(expect.arrayContaining(['alpha', 'beta', 'gamma', 'delta']));
    } finally {
      homedirSpy.mockRestore();
      await fs.rm(root, { recursive: true, force: true });
      await fs.rm(home, { recursive: true, force: true });
    }
  });
});
