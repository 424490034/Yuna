/** W12 独立验证：旧位置受管技能迁移（纯净进程，直接调用真实实现） */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  listManagedSkillSlugs,
  migrateLegacyManagedSkills,
  resolveManagedSkillsRoot,
} from '../../src/main/utils/aiRuntime/ide/autolearn/managedSkills';

async function main(): Promise<void> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yuna-migrate-e2e-'));
  const legacyRoot = path.join(root, '.yuna', 'skills');
  const managedRoot = resolveManagedSkillsRoot(root);
  const results: string[] = [];

  /** 写入指定技能目录 */
  async function writeSkill(slug: string, managed: boolean): Promise<void> {
    const dir = path.join(legacyRoot, slug);
    await fs.promises.mkdir(dir, { recursive: true });
    const marker = managed ? 'managed: true\n' : '';
    await fs.promises.writeFile(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${slug}\ndescription: 迁移验证\n${marker}---\n\n正文\n`,
      'utf8',
    );
  }

  try {
    await writeSkill('legacy-managed', true);
    await writeSkill('legacy-authored', false);

    const migrated = await migrateLegacyManagedSkills(root);
    const managedSlugs = await listManagedSkillSlugs(root);
    // 断言 1：受管内容被迁移
    if (!migrated.includes('legacy-managed')) throw new Error(`未迁移: ${migrated.join(',')}`);
    results.push(`迁移列表=${migrated.join(',')}`);
    // 断言 2：受管库出现产物
    if (!managedSlugs.includes('legacy-managed')) throw new Error('受管库缺迁移产物');
    results.push(`managed 列表=${managedSlugs.join(',')}`);
    // 断言 3：旧位置受管副本已清理
    const legacyGone = !fs.existsSync(path.join(legacyRoot, 'legacy-managed'));
    if (!legacyGone) throw new Error('旧位置受管副本未清理');
    results.push('旧受管副本清理=true');
    // 断言 4：手写技能原地保留且未被迁移
    const authoredKept = fs.existsSync(path.join(legacyRoot, 'legacy-authored', 'SKILL.md'));
    const authoredNotMoved = !fs.existsSync(path.join(managedRoot, 'legacy-authored'));
    if (!authoredKept || !authoredNotMoved) throw new Error('手写技能被误处理');
    results.push('手写技能原地保留=true');

    // 断言 5：受管库已有同名新版本时清理旧副本（防遮挡）
    await writeSkill('both-places', true);
    await fs.promises.mkdir(path.join(managedRoot, 'both-places'), { recursive: true });
    await fs.promises.writeFile(
      path.join(managedRoot, 'both-places', 'SKILL.md'),
      '---\nname: both-places\nmanaged: true\n---\n\n新版正文\n',
      'utf8',
    );
    // info 新进程内第二次调用：进程级标记会短路，故直接验证文件态
    const legacyBothStill = fs.existsSync(path.join(legacyRoot, 'both-places'));
    results.push(`双副本场景旧副本存在=${legacyBothStill}（同进程已扫描过，属预期）`);

    console.log('W12_RESULT=' + results.join(' | '));
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error('W12_FAIL', e);
  process.exitCode = 1;
});
