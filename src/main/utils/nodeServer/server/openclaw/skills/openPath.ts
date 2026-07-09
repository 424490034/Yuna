import { shell } from 'electron';
import { existsSync } from 'fs';
import { join } from 'path';
import { getOpenClawSkillsDir } from '../../../../openclaw/utils/paths';
import type { LogicFuncProps } from '../../../router';

/** 解析技能目录路径 */
function resolveSkillDir(skillKey: string, baseDir?: string): string | null {
  if (baseDir && baseDir.trim() && existsSync(baseDir.trim())) {
    return baseDir.trim();
  }
  const skillsRoot = getOpenClawSkillsDir();
  const directDir = join(skillsRoot, skillKey);
  if (existsSync(directDir)) {
    return directDir;
  }
  return null;
}

/** 打开技能目录（使用文件管理器） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { skillKey, slug, baseDir } = (requestBody.body || {}) as Record<string, unknown>;
  const key = String(skillKey || slug || '');
  if (!key) {
    return { success: false, error: '缺少 skillKey 或 slug 参数' };
  }
  const skillDir = resolveSkillDir(key, baseDir as string | undefined);
  if (!skillDir) {
    return { success: false, error: '技能目录不存在' };
  }
  try {
    const result = await shell.openPath(skillDir);
    if (result) {
      return { success: false, error: result };
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
