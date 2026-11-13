import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { listManagedSkillSlugs, resolveWorkspaceSkillsRoot, writeManagedSkill } from '../managedSkills';

/** 构造受管技能草稿 */
function makeDraft(slug: string) {
  return { slug, name: slug, description: `${slug} 描述`, body: '## 步骤\n\n执行。' };
}

/** 探测环境能否创建符号链接 */
async function canCreateSymlink(target: string, linkPath: string, type: 'dir' | 'file'): Promise<boolean> {
  try {
    await fs.symlink(target, linkPath, type);
    await fs.rm(linkPath, { force: true, recursive: true });
    return true;
  } catch {
    return false;
  }
}

describe('受管技能写入符号链接边界', () => {
  let workspaceRoot: string;
  let skillsRoot: string;

  beforeEach(async () => {
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-'));
    skillsRoot = resolveWorkspaceSkillsRoot(workspaceRoot);
    await fs.mkdir(path.dirname(skillsRoot), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  });

  it('根为符号链接且解析到目录：允许写入并落在目标目录', async () => {
    const realRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-real-'));
    try {
      if (!(await canCreateSymlink(realRoot, skillsRoot, 'dir'))) return;
      const result = await writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') });
      expect(result.filePath.startsWith(realRoot)).toBe(true);
      expect(await fs.readFile(result.filePath, 'utf8')).toContain('managed: true');
    } finally {
      await fs.rm(realRoot, { recursive: true, force: true });
    }
  });

  it('根为断链：拒绝写入', async () => {
    const missing = path.join(workspaceRoot, 'missing-root');
    if (!(await canCreateSymlink(missing, skillsRoot, 'dir'))) return;
    await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
      /断链/,
    );
  });

  it('根链接到文件：拒绝写入', async () => {
    const fileTarget = path.join(workspaceRoot, 'not-a-dir');
    await fs.writeFile(fileTarget, 'x', 'utf8');
    if (!(await canCreateSymlink(fileTarget, skillsRoot, 'file'))) return;
    await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
      /非目录/,
    );
  });

  it('技能目录为符号链接：拒绝写入且不触碰目标', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-out-'));
    try {
      await fs.mkdir(skillsRoot, { recursive: true });
      if (!(await canCreateSymlink(outside, path.join(skillsRoot, 'alpha'), 'dir'))) return;
      await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
        /符号链接/,
      );
      expect(await fs.readdir(outside)).toEqual([]);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('SKILL.md 为符号链接：拒绝覆盖', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-file-out-'));
    try {
      const skillDir = path.join(skillsRoot, 'alpha');
      await fs.mkdir(skillDir, { recursive: true });
      const outsideFile = path.join(outside, 'SKILL.md');
      await fs.writeFile(outsideFile, 'managed: true\n', 'utf8');
      if (!(await canCreateSymlink(outsideFile, path.join(skillDir, 'SKILL.md'), 'file'))) return;
      await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
        /符号链接/,
      );
      expect(await fs.readFile(outsideFile, 'utf8')).toBe('managed: true\n');
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('SKILL.md 为硬链接：拒绝覆盖', async () => {
    const skillDir = path.join(skillsRoot, 'alpha');
    await fs.mkdir(skillDir, { recursive: true });
    const filePath = path.join(skillDir, 'SKILL.md');
    await fs.writeFile(filePath, '---\nmanaged: true\n---\nbody\n', 'utf8');
    const hardLink = path.join(workspaceRoot, 'user-authored.md');
    await fs.link(filePath, hardLink);
    await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
      /硬链接/,
    );
  });

  it('列举受管技能时跳过符号链接目录', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-list-out-'));
    try {
      await fs.mkdir(skillsRoot, { recursive: true });
      await fs.writeFile(
        path.join(outside, 'SKILL.md'),
        '---\nname: linked\nmanaged: true\n---\nbody\n',
        'utf8',
      );
      if (!(await canCreateSymlink(outside, path.join(skillsRoot, 'linked'), 'dir'))) return;
      expect(await listManagedSkillSlugs(workspaceRoot)).toEqual([]);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});
