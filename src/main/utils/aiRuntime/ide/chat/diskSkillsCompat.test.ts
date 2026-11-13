/**
 * diskSkillsCompat.test — .claude/.cursor/.opencode 技能目录只读兼容扫描测试
 * 覆盖：兼容根识别、同 slug 首源优先、损坏目录跳过、空目录静默
 */

import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  listDiskSkillsCompat,
  COMPAT_SKILLS_DIR_NAMES,
} from './diskSkillsCompatCore';

/** 探测环境能否创建文件符号链接 */
function detectFileSymlinkSupport(): boolean {
  const probeRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'yuna-skill-compat-probe-'));
  try {
    const target = path.join(probeRoot, 'target.txt');
    fsSync.writeFileSync(target, 'probe', 'utf8');
    fsSync.symlinkSync(target, path.join(probeRoot, 'link'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    fsSync.rmSync(probeRoot, { recursive: true, force: true });
  }
}

/** 文件符号链接用例（不支持时显式跳过） */
const itWithFileSymlink = detectFileSymlinkSupport() ? it : it.skip;

/** 创建临时工作区目录 */
async function makeTmpWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-compat-'));
}

/** 写入一个技能目录（`<ws>/<dirName>/<skillsDirName>/<slug>/SKILL.md`；OpenCode 为单数 skill） */
async function writeSkill(
  ws: string,
  dirName: string,
  slug: string,
  name: string,
  skillsDirName = 'skills',
): Promise<void> {
  const dir = path.join(ws, dirName, skillsDirName, slug);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${dirName} skill\n---\n\nbody of ${slug}`,
    'utf8',
  );
}

describe('COMPAT_SKILLS_DIR_NAMES', () => {
  it('包含 claude/cursor/opencode 目录（.yuna 写域不在此列）', () => {
    expect(COMPAT_SKILLS_DIR_NAMES).toEqual(['.claude', '.cursor', '.opencode']);
  });
});

describe('listDiskSkillsCompat', () => {
  it('识别 .claude/.cursor/.opencode 既有技能', async () => {
    const ws = await makeTmpWorkspace();
    await writeSkill(ws, '.claude', 'alpha', 'claude-skill');
    await writeSkill(ws, '.cursor', 'beta', 'cursor-skill');
    // info OpenCode 官方约定单数 skill 目录
    await writeSkill(ws, '.opencode', 'gamma', 'opencode-skill', 'skill');

    const skills = await listDiskSkillsCompat(ws, 'project');

    const slugs = skills.map((s) => s.slug).sort();
    expect(slugs).toEqual(['alpha', 'beta', 'gamma']);
    const claude = skills.find((s) => s.sourceDir === '.claude');
    expect(claude?.name).toBe('claude-skill');
    expect(claude?.description).toBe('.claude skill');
    expect(claude?.skillsSubDir).toBe('skills');
    const opencode = skills.find((s) => s.sourceDir === '.opencode');
    expect(opencode?.name).toBe('opencode-skill');
    expect(opencode?.description).toBe('.opencode skill');
    // info 单数 skill 目录命中时透出实际子目录名（消费方按此推导路径）
    expect(opencode?.skillsSubDir).toBe('skill');
  });

  it('.opencode 复数 skills 目录同样识别且单数 skill 同 slug 首胜', async () => {
    const ws = await makeTmpWorkspace();
    await writeSkill(ws, '.opencode', 'plural', 'plural-skill', 'skills');
    // info 同 slug 同时存在单数与复数目录：单数优先（官方约定）
    await writeSkill(ws, '.opencode', 'shared', 'singular-version', 'skill');
    await writeSkill(ws, '.opencode', 'shared', 'plural-version', 'skills');

    const skills = await listDiskSkillsCompat(ws, 'project');

    const slugs = skills.map((s) => s.slug).sort();
    expect(slugs).toEqual(['plural', 'shared']);
    const shared = skills.find((s) => s.slug === 'shared');
    expect(shared?.name).toBe('singular-version');
    expect(shared?.skillsSubDir).toBe('skill');
  });

  it('同 slug 时首源 .claude 胜出（内部去重；.yuna 优先由调用方合并）', async () => {
    const ws = await makeTmpWorkspace();
    await writeSkill(ws, '.yuna', 'shared', 'yuna-version');
    await writeSkill(ws, '.claude', 'shared', 'claude-version');
    await writeSkill(ws, '.cursor', 'shared', 'cursor-version');

    const skills = await listDiskSkillsCompat(ws, 'project');

    expect(skills.map((s) => s.slug)).toEqual(['shared']);
    expect(skills[0]?.name).toBe('claude-version');
  });

  it('损坏技能目录（无 SKILL.md）静默跳过', async () => {
    const ws = await makeTmpWorkspace();
    await fs.mkdir(path.join(ws, '.claude', 'skills', 'broken'), { recursive: true });
    await writeSkill(ws, '.claude', 'good', 'good-name');

    const skills = await listDiskSkillsCompat(ws, 'project');
    expect(skills.map((s) => s.slug)).toEqual(['good']);
  });

  it('无 description 时取正文首个非标题段落，并清洗标题行', async () => {
    const ws = await makeTmpWorkspace();
    const dir = path.join(ws, '.claude', 'skills', 'heading-skill');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, 'SKILL.md'),
      '---\nname: heading-skill\n---\n\n# 标题\n\n## 触发条件\n\n使用 LSP 工具。\n\n第二段描述。',
      'utf8',
    );

    const skills = await listDiskSkillsCompat(ws, 'project');
    expect(skills[0]?.description).toBe('使用 LSP 工具。');
  });

  itWithFileSymlink('SKILL.md 符号链接逃逸技能根外时跳过读取', async () => {
    const ws = await makeTmpWorkspace();
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-compat-out-'));
    try {
      await writeSkill(ws, '.claude', 'good', 'good-name');
      const escapeDir = path.join(ws, '.claude', 'skills', 'escape');
      await fs.mkdir(escapeDir, { recursive: true });
      const outsideFile = path.join(outside, 'SKILL.md');
      await fs.writeFile(outsideFile, '---\nname: escaped\n---\n\n根外内容', 'utf8');
      await fs.symlink(outsideFile, path.join(escapeDir, 'SKILL.md'), 'file');

      const skills = await listDiskSkillsCompat(ws, 'project');
      expect(skills.map((s) => s.slug)).toEqual(['good']);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it('无 compat 目录时返回空', async () => {
    const ws = await makeTmpWorkspace();
    const skills = await listDiskSkillsCompat(ws, 'project');
    expect(skills).toEqual([]);
  });
});
