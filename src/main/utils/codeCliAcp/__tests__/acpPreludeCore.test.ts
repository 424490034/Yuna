// info ACP prelude 技能索引测试：工作区 .agents 技能进入索引、无技能返回空串

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAcpSkillIndex } from '../acpPreludeCore';

describe('buildAcpSkillIndex', () => {
  it('工作区 .agents/skills 技能渲染为索引条目', async () => {
    const root = mkdtempSync(join(tmpdir(), 'acp-prelude-'));
    try {
      const skillDir = join(root, '.agents', 'skills', 'demo-skill');
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, 'SKILL.md'),
        ['---', 'name: demo-skill', 'description: 演示技能', '---', '', '# Demo'].join('\n'),
      );
      const index = await buildAcpSkillIndex(root);
      expect(index).toContain('demo-skill');
      expect(index).toContain('演示技能');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('无技能目录时返回空串', async () => {
    const root = mkdtempSync(join(tmpdir(), 'acp-prelude-empty-'));
    try {
      await expect(buildAcpSkillIndex(root, { homeDir: root })).resolves.toBe('');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
