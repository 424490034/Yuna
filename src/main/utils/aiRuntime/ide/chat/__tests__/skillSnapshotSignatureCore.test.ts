/**
 * 技能快照内容签名测试：
 * - SKILL.md mtime/size 变化 → 签名变化（内容修改触发快照重建）；
 * - 内容未变 → 签名稳定（可复用快照，免每轮重建）；
 * - 缺 SKILL.md 回退目录 mtime；无 skillDir 条目不计入；
 * - 技能集合增删 → 签名变化。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeSkillContentSignature } from '../skillSnapshotSignatureCore';

/** 创建临时技能目录（含 SKILL.md） */
function makeSkill(root: string, slug: string, body = 'body'): string {
  const dir = path.join(root, slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), body);
  return dir;
}

describe('computeSkillContentSignature', () => {
  let root = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-sig-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('SKILL.md 内容变化后签名变化', async () => {
    const dir = makeSkill(root, 'alpha');
    const before = await computeSkillContentSignature([{ skillDir: dir }]);
    fs.writeFileSync(path.join(dir, 'SKILL.md'), 'body changed with more text');
    const after = await computeSkillContentSignature([{ skillDir: dir }]);
    expect(after).not.toBe(before);
  });

  it('内容未变时签名稳定', async () => {
    const a = makeSkill(root, 'a');
    const b = makeSkill(root, 'b');
    const first = await computeSkillContentSignature([{ skillDir: a }, { skillDir: b }]);
    const second = await computeSkillContentSignature([{ skillDir: a }, { skillDir: b }]);
    expect(second).toBe(first);
  });

  it('缺 SKILL.md 时回退目录 mtime（目录存在不计 missing）', async () => {
    const dir = path.join(root, 'no-skill-md');
    fs.mkdirSync(dir, { recursive: true });
    const sig = await computeSkillContentSignature([{ skillDir: dir }]);
    expect(sig).toContain(dir);
    expect(sig).not.toContain('missing');
  });

  it('无 skillDir 条目不计入；技能集合增删签名变化', async () => {
    const a = makeSkill(root, 'a');
    const one = await computeSkillContentSignature([{ skillDir: a }, {}]);
    const two = await computeSkillContentSignature([{ skillDir: a }, { skillDir: makeSkill(root, 'b') }]);
    expect(one.endsWith('|')).toBe(true);
    expect(two).not.toBe(one);
  });
});
