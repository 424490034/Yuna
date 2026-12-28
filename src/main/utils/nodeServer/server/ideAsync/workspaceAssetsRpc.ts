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
    const baseRootAbs = origin === 'user' ? os.homedir() : root;
    if (!baseRootAbs) {
      return { ok: false, error: 'invalid-skill-path' };
    }
    // info 磁盘技能来源已统一为多生态目录：按相对基根的技能目录白名单与越界校验删除
    const abs = path.resolve(baseRootAbs, path.dirname(skillMdRel));
    const resolvedBase = path.resolve(baseRootAbs);
    if (!abs.startsWith(resolvedBase + path.sep)) {
      return { ok: false, error: 'path-outside-skills-root' };
    }
    const relDir = path.relative(resolvedBase, abs).replace(/\\/g, '/');
    if (
      !/^(?:\.yuna\/skills|\.claude\/skills|\.cursor\/skills|\.opencode\/skill|\.opencode\/skills|\.agent\/skills|\.agents\/skills|\.codex\/skills|\.github\/skills)\/[^/]+$/i.test(
        relDir,
      ) ||
      !/\/SKILL\.md$/i.test(skillMdRel)
    ) {
      return { ok: false, error: 'invalid-skill-path' };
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
