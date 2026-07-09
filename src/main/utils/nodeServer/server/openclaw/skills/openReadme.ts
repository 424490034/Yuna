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

/** 打开技能文件（使用系统默认编辑器） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || {}) as Record<string, unknown>;
  const { skillKey, slug, baseDir, fileName } = body;
  const key = String(skillKey || body.skillId || slug || '');
  if (!key) {
    return { success: false, error: '缺少 skillKey/skillId 或 slug 参数' };
  }
  const skillDir = resolveSkillDir(key, baseDir as string | undefined);
  if (!skillDir) {
    return { success: false, error: '技能目录不存在' };
  }
  let targetFile = '';
  if (fileName && typeof fileName === 'string' && fileName.trim()) {
    const directPath = join(skillDir, fileName.trim());
    if (existsSync(directPath)) {
      targetFile = directPath;
    }
  }
  if (!targetFile) {
    const possibleFiles = ['SKILL.md', 'README.md', 'skill.md', 'readme.md'];
    for (const file of possibleFiles) {
      const filePath = join(skillDir, file);
      if (existsSync(filePath)) {
        targetFile = filePath;
        break;
      }
    }
  }
  if (!targetFile) {
    targetFile = skillDir;
  }
  try {
    await shell.openPath(targetFile);
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
