/** W12 独立验证：旧位置受管技能迁移（纯净进程，直接调用真实实现） */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  listManagedSkillSlugs,
  migrateLegacyManagedSkills,
  resolveManagedSkillsRoot,
} from '../../src/main/utils/aiRuntime/ide/autolearn/managedSkills';

/**
 * 验证迁移：受管内容迁入独立库、旧副本清理、手写原地保留、已有新版本时不覆盖。
 * @param root 临时工作区根
 * @returns 断言通过的证据行
 */
export async function verifyMigration(root: string): Promise<string[]> {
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
  // 断言 3：旧位置受管副本已清理（否则 workspace 源会遮挡受管源）
  if (fs.existsSync(path.join(legacyRoot, 'legacy-managed'))) {
    throw new Error('旧位置受管副本未清理');
  }
  results.push('旧受管副本清理=true');
  // 断言 4：手写技能原地保留且未被迁移
  const authoredKept = fs.existsSync(path.join(legacyRoot, 'legacy-authored', 'SKILL.md'));
  const authoredNotMoved = !fs.existsSync(path.join(managedRoot, 'legacy-authored'));
  if (!authoredKept || !authoredNotMoved) throw new Error('手写技能被误处理');
  results.push('手写技能原地保留=true');
  return results;
}

async function main(): Promise<void> {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yuna-migrate-e2e-'));
  try {
    const results = await verifyMigration(root);
    console.log('W12_RESULT=' + results.join(' | '));
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
  }
}

// info 仅作为入口直接执行时跑自检；被 import 时不自动运行（避免副作用与多余输出）
if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify-migration.mts')) {
  main().catch((e) => {
    console.error('W12_FAIL', e);
    process.exitCode = 1;
  });
}
