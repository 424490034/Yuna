/**
 * 技能快照内容签名纯核心。
 *
 * 来源目录签名只反映技能目录增删（源根 mtime）；内容修改要靠逐技能目录的 SKILL.md
 * 版本判据（mtime + size）判定。签名未变即复用快照，避免无变化时每轮整份重建。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** 参与内容签名的技能条目（只需技能目录） */
export type SkillContentSignatureEntry = {
  /** 技能目录绝对路径（缺失时该条目不计入签名） */
  skillDir?: string;
};

/**
 * 构建技能内容签名：逐技能目录取 SKILL.md 的 mtime+size（缺文件回退目录 mtime）。
 * @param skills 技能清单
 * @returns 拼接内容签名（顺序与输入一致）
 */
export async function computeSkillContentSignature(
  skills: readonly SkillContentSignatureEntry[],
): Promise<string> {
  const parts = await Promise.all(
    skills.map(async (skill) => {
      const dir = skill.skillDir;
      if (!dir) {
        return '';
      }
      try {
        const stat = await fs.stat(path.join(dir, 'SKILL.md'));
        return `${dir}:${stat.mtimeMs}:${stat.size}`;
      } catch {
        try {
          const stat = await fs.stat(dir);
          return `${dir}:${stat.mtimeMs}`;
        } catch {
          return `${dir}:missing`;
        }
      }
    }),
  );
  return parts.join('|');
}
