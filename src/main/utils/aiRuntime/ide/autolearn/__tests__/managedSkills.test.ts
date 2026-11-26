import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  hasAuthoredSkill,
  listManagedSkillSlugs,
  migrateLegacyManagedSkills,
  resolveManagedSkillsRoot,
  writeManagedSkill,
} from '../managedSkills';

/** 构造受管技能草稿 */
function makeDraft(slug: string) {
  return { slug, name: slug, description: `${slug} 描述`, body: '## 步骤\n\n执行。' };
}

/** 创建目录符号链接：Windows 原生链接无权限时回退 junction */
async function createDirSymlink(target: string, linkPath: string): Promise<void> {
  try {
    await fs.symlink(target, linkPath, 'dir');
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error;
    }
    await fs.symlink(target, linkPath, 'junction');
  }
}

/** 探测环境能否创建指定类型的符号链接 */
function detectSymlinkSupport(type: 'dir' | 'file'): boolean {
  const probeRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'yuna-managed-probe-'));
  try {
    const target = path.join(probeRoot, type === 'dir' ? 'target' : 'target.txt');
    if (type === 'dir') {
      fsSync.mkdirSync(target);
      try {
        fsSync.symlinkSync(target, path.join(probeRoot, 'link'), 'dir');
      } catch (error) {
        if (process.platform !== 'win32') {
          throw error;
        }
        fsSync.symlinkSync(target, path.join(probeRoot, 'link'), 'junction');
      }
    } else {
      fsSync.writeFileSync(target, 'probe', 'utf8');
      fsSync.symlinkSync(target, path.join(probeRoot, 'link'), type);
    }
    return true;
  } catch {
    return false;
  } finally {
    fsSync.rmSync(probeRoot, { recursive: true, force: true });
  }
}

/** 当前环境是否支持目录符号链接 */
const supportsDirSymlink = detectSymlinkSupport('dir');
/** 当前环境是否支持文件符号链接 */
const supportsFileSymlink = detectSymlinkSupport('file');
/** 目录符号链接用例（不支持时显式跳过） */
const itWithDirSymlink = supportsDirSymlink ? it : it.skip;
/** 文件符号链接用例（不支持时显式跳过） */
const itWithFileSymlink = supportsFileSymlink ? it : it.skip;

describe('受管技能写入符号链接边界', () => {
  let workspaceRoot: string;
  let skillsRoot: string;

  beforeEach(async () => {
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-'));
    skillsRoot = resolveManagedSkillsRoot(workspaceRoot);
    await fs.mkdir(path.dirname(skillsRoot), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  });

  itWithDirSymlink('根为符号链接且解析到目录：允许写入并落在目标目录', async () => {
    const realRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-real-'));
    try {
      await createDirSymlink(realRoot, skillsRoot);
      const result = await writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') });
      const resolvedFile = await fs.realpath(result.filePath);
      const resolvedRoot = await fs.realpath(realRoot);
      expect(resolvedFile.startsWith(`${resolvedRoot}${path.sep}`)).toBe(true);
      expect(await fs.readFile(result.filePath, 'utf8')).toContain('managed: true');
    } finally {
      await fs.rm(realRoot, { recursive: true, force: true });
    }
  });

  itWithDirSymlink('根为符号链接时仍能列举目标目录中的受管技能', async () => {
    const realRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-list-real-'));
    try {
      await createDirSymlink(realRoot, skillsRoot);
      const result = await writeManagedSkill({ workspaceRoot, draft: makeDraft('beta') });
      expect(await fs.realpath(result.filePath)).toContain(await fs.realpath(realRoot));
      expect(await listManagedSkillSlugs(workspaceRoot)).toContain('beta');
    } finally {
      await fs.rm(realRoot, { recursive: true, force: true });
    }
  });

  itWithDirSymlink('根为断链：拒绝写入', async () => {
    const missing = path.join(workspaceRoot, 'missing-root');
    await createDirSymlink(missing, skillsRoot);
    await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
      /断链/,
    );
  });

  itWithFileSymlink('根链接到文件：拒绝写入', async () => {
    const fileTarget = path.join(workspaceRoot, 'not-a-dir');
    await fs.writeFile(fileTarget, 'x', 'utf8');
    await fs.symlink(fileTarget, skillsRoot, 'file');
    await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
      /非目录/,
    );
  });

  itWithDirSymlink('技能目录为符号链接：拒绝写入且不触碰目标', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-out-'));
    try {
      await fs.mkdir(skillsRoot, { recursive: true });
      await createDirSymlink(outside, path.join(skillsRoot, 'alpha'));
      await expect(writeManagedSkill({ workspaceRoot, draft: makeDraft('alpha') })).rejects.toThrow(
        /符号链接/,
      );
      expect(await fs.readdir(outside)).toEqual([]);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  itWithFileSymlink('SKILL.md 为符号链接：拒绝覆盖', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-file-out-'));
    try {
      const skillDir = path.join(skillsRoot, 'alpha');
      await fs.mkdir(skillDir, { recursive: true });
      const outsideFile = path.join(outside, 'SKILL.md');
      await fs.writeFile(outsideFile, 'managed: true\n', 'utf8');
      await fs.symlink(outsideFile, path.join(skillDir, 'SKILL.md'), 'file');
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

  itWithDirSymlink('列举受管技能时跳过符号链接目录', async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-list-out-'));
    try {
      await fs.mkdir(skillsRoot, { recursive: true });
      await fs.writeFile(
        path.join(outside, 'SKILL.md'),
        '---\nname: linked\nmanaged: true\n---\nbody\n',
        'utf8',
      );
      await createDirSymlink(outside, path.join(skillsRoot, 'linked'));
      expect(await listManagedSkillSlugs(workspaceRoot)).toEqual([]);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

describe('手写占名拦截与旧位置迁移', () => {
  let workspaceRoot: string;

  beforeEach(async () => {
    workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-managed-migrate-'));
  });

  afterEach(async () => {
    await fs.rm(workspaceRoot, { recursive: true, force: true });
  });

  /** 在手写技能库写入一个技能（managed 标记可选） */
  async function writeSkillAt(slug: string, managed: boolean): Promise<void> {
    const dir = path.join(workspaceRoot, '.yuna', 'skills', slug);
    await fs.mkdir(dir, { recursive: true });
    const frontmatter = managed ? 'managed: true\n' : '';
    await fs.writeFile(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${slug}\n${frontmatter}---\n\n正文\n`,
      'utf8',
    );
  }

  it('hasAuthoredSkill 只认手写内容，受管内容与缺失目录均为 false', async () => {
    await writeSkillAt('handwritten', false);
    await writeSkillAt('managed-one', true);
    expect(await hasAuthoredSkill(workspaceRoot, 'handwritten')).toBe(true);
    expect(await hasAuthoredSkill(workspaceRoot, 'managed-one')).toBe(false);
    expect(await hasAuthoredSkill(workspaceRoot, 'missing')).toBe(false);
  });

  it('同名手写技能占用时受管写入被拒绝', async () => {
    await writeSkillAt('occupied', false);
    await expect(
      writeManagedSkill({ workspaceRoot, draft: makeDraft('occupied') }),
    ).rejects.toThrow(/手写版本/);
    // info 手写文件原样保留，受管库无产物
    expect(
      (await fs.readFile(path.join(workspaceRoot, '.yuna', 'skills', 'occupied', 'SKILL.md'), 'utf8')),
    ).toContain('正文');
    expect(await listManagedSkillSlugs(workspaceRoot)).toEqual([]);
  });

  it('旧位置受管技能迁移到独立库，手写技能留在原地', async () => {
    await writeSkillAt('legacy-managed', true);
    await writeSkillAt('legacy-authored', false);
    const migrated = await migrateLegacyManagedSkills(workspaceRoot);
    expect(migrated).toEqual(['legacy-managed']);
    expect(await listManagedSkillSlugs(workspaceRoot)).toEqual(['legacy-managed']);
    expect(
      await fs.access(path.join(workspaceRoot, '.yuna', 'skills', 'legacy-managed')).then(() => true).catch(() => false),
    ).toBe(false);
    expect(
      await fs.access(path.join(workspaceRoot, '.yuna', 'skills', 'legacy-authored', 'SKILL.md')).then(() => true).catch(() => false),
    ).toBe(true);
  });

  it('受管库已有同名新版本时清理旧位置副本（避免 workspace 源遮挡）', async () => {
    await writeSkillAt('both-places', true);
    await writeManagedSkill({ workspaceRoot, draft: makeDraft('both-places') });
    await migrateLegacyManagedSkills(workspaceRoot);
    expect(
      await fs.access(path.join(workspaceRoot, '.yuna', 'skills', 'both-places')).then(() => true).catch(() => false),
    ).toBe(false);
    expect(await listManagedSkillSlugs(workspaceRoot)).toEqual(['both-places']);
  });

  it('同一工作区重复调用只完整扫描一次', async () => {
    await writeSkillAt('once', true);
    expect(await migrateLegacyManagedSkills(workspaceRoot)).toEqual(['once']);
    // info 第二次调用直接短路，即使旧位置又出现内容也不再扫描
    await writeSkillAt('second', true);
    expect(await migrateLegacyManagedSkills(workspaceRoot)).toEqual([]);
    expect(await listManagedSkillSlugs(workspaceRoot)).toEqual(['once']);
  });
});
