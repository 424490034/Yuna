/**
 * @jest-environment node
 */
// info explicitSkills 测试 — 验证显式技能路径（可重复）装载与去重

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadExplicitSkillPath, loadExplicitSkillPaths } from '../explicitSkills';

// info 在指定技能目录写入 SKILL.md
function writeSkill(root: string, folder: string, name: string, body: string): string {
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${name} 描述\n---\n${body}`,
    'utf8',
  );
  return dir;
}

describe('explicitSkills', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'explicit-skill-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('目录路径加载技能', async () => {
    const dir = writeSkill(tmpRoot, 'demo', 'Demo 技能', '# 正文');
    const skills = await loadExplicitSkillPath(dir);
    expect(skills).toHaveLength(1);
    expect(skills[0].slug).toBe('demo');
    expect(skills[0].name).toBe('Demo 技能');
    expect(skills[0].enabled).toBe(true);
    expect(skills[0].systemPromptFragment).toContain('# 正文');
  });

  it('SKILL.md 文件路径按其目录加载', async () => {
    const dir = writeSkill(tmpRoot, 'file-demo', '文件技能', '正文');
    const skills = await loadExplicitSkillPath(path.join(dir, 'SKILL.md'));
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('文件技能');
  });

  it('不存在的路径返回空数组', async () => {
    const skills = await loadExplicitSkillPath(path.join(tmpRoot, 'missing'));
    expect(skills).toEqual([]);
  });

  it('非 SKILL.md 文件返回空数组', async () => {
    const file = path.join(tmpRoot, 'readme.md');
    fs.writeFileSync(file, 'x', 'utf8');
    const skills = await loadExplicitSkillPath(file);
    expect(skills).toEqual([]);
  });

  it('多路径去重：同 slug 后者覆盖前者', async () => {
    const first = writeSkill(tmpRoot, 'dup', '第一版', 'A');
    const otherRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'explicit-skill-2-'));
    const second = writeSkill(otherRoot, 'dup', '第二版', 'B');
    try {
      const skills = await loadExplicitSkillPaths([first, second]);
      expect(skills).toHaveLength(1);
      expect(skills[0].name).toBe('第二版');
    } finally {
      fs.rmSync(otherRoot, { recursive: true, force: true });
    }
  });

  it('空路径列表返回空数组', async () => {
    expect(await loadExplicitSkillPaths(undefined)).toEqual([]);
    expect(await loadExplicitSkillPaths([])).toEqual([]);
  });
});
