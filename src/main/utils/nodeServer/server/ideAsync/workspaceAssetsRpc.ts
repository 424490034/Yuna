import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import {
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  listDiskSkills,
  DISK_SKILLS_DIR,
  USER_DISK_SKILLS_DIR,
} from './workspaceSkillsCore';
import {
  listPromptTemplates,
  listDiskCommands,
} from './workspacePromptsCore';

/** 磁盘技能与提示词模板动作 */
export const assetsHandlers: WorkspaceHandlerMap = {
  // info 工作区与用户级磁盘技能列表（.yuna/skills/<slug>/SKILL.md；origin 区分归属）
  'workspace:listDiskSkills': async ({ root }) => {
    if (!root) {
      return { ok: true, skills: [] };
    }
    return { ok: true, skills: await listDiskSkills(root) };
  },

  // info 提示词模板列表（.yuna/prompts/*.md 项目级+用户级；同名项目级优先；无工作区仅返回用户级）
  'workspace:listPromptTemplates': async ({ root }) => {
    const [templates, diskCommands] = await Promise.all([
      listPromptTemplates(root),
      listDiskCommands(root),
    ]);
    return { ok: true, templates, diskCommands };
  },

  // info 删除磁盘技能（按 origin 分流：project 删工作区目录，user 删用户主目录；目录白名单防越界）
  'workspace:deleteSkillFromDisk': async ({ root, args }) => {
    const payload = asRecord(argAt(args, 0));
    // info 兼容旧调用：仅传 relPath 字符串视为项目级技能
    const legacyRel = argAt(args, 0);
    const origin =
      typeof payload.origin === 'string' && payload.origin === 'user' ? 'user' : 'project';
    const skillMdRel = asString(
      typeof payload.skillSourceRelPath === 'string' ? payload.skillSourceRelPath : legacyRel,
    ).replace(/\\/g, '/');
    const skillsRootAbs =
      origin === 'user'
        ? path.join(os.homedir(), USER_DISK_SKILLS_DIR)
        : root
          ? path.join(root, DISK_SKILLS_DIR)
          : null;
    if (
      !skillsRootAbs ||
      !skillMdRel.startsWith(
        `${origin === 'user' ? USER_DISK_SKILLS_DIR : DISK_SKILLS_DIR}/`,
      )
    ) {
      return { ok: false, error: 'invalid-skill-path' };
    }
    // info 二次防越界：解析后必须仍在技能根内
    const abs = path.resolve(skillsRootAbs, path.basename(path.dirname(skillMdRel)));
    if (!abs.startsWith(path.resolve(skillsRootAbs) + path.sep)) {
      return { ok: false, error: 'path-outside-skills-root' };
    }
    try {
      await fs.rm(abs, { recursive: true, force: true });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
