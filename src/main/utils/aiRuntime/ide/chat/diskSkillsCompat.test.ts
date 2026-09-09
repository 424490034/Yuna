/**
 * diskSkillsCompat.test — .claude/.cursor 技能目录只读兼容扫描测试
 * 覆盖：兼容根识别、同 slug 首源优先、损坏目录跳过、空目录静默
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  listDiskSkillsCompat,
  COMPAT_SKILLS_DIR_NAMES,
} from './diskSkillsCompatCore';

/** 创建临时工作区目录 */
async function makeTmpWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-compat-'));
}

/** 写入一个技能目录（`<ws>/<dirName>/skills/<slug>/SKILL.md`） */
async function writeSkill(
  ws: string,
  dirName: string,
  slug: string,
  name: string,
): Promise<void> {
  const dir = path.join(ws, dirName, 'skills', slug);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${dirName} skill\n---\n\nbody of ${slug}`,
    'utf8',
  );
}

describe('COMPAT_SKILLS_DIR_NAMES', () => {
  it('只包含 claude/cursor 目录', () => {
    expect(COMPAT_SKILLS_DIR_NAMES).toEqual(['.claude', '.cursor']);
  });
});

describe('listDiskSkillsCompat', () => {
  it('识别 .claude/.cursor 既有技能', async () => {
    const ws = await makeTmpWorkspace();
    await writeSkill(ws, '.claude', 'alpha', 'claude-skill');
    await writeSkill(ws, '.cursor', 'beta', 'cursor-skill');

    const skills = await listDiskSkillsCompat(ws, 'project');

    const slugs = skills.map((s) => s.slug).sort();
    expect(slugs).toEqual(['alpha', 'beta']);
    const claude = skills.find((s) => s.sourceDir === '.claude');
    expect(claude?.name).toBe('claude-skill');
    expect(claude?.description).toBe('.claude skill');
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

  it('无 compat 目录时返回空', async () => {
    const ws = await makeTmpWorkspace();
    const skills = await listDiskSkillsCompat(ws, 'project');
    expect(skills).toEqual([]);
  });
});
