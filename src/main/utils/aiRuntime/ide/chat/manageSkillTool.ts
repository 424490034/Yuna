/**
 * manageSkillTool — manage_skill 工具面（受管技能 create/update/delete）
 *
 * 口径：
 * - 写入独立受管库（`.yuna/managed-skills`），与手写技能目录物理隔离，
 *   自动管理永不触碰用户手写技能；
 * - create/update 时同名手写（authored）技能占用即拒绝（受管技能入场最末，
 *   覆盖手写技能徒劳无功，静默新建同名人造技能更危险）；
 * - autolearn 关闭时工具不注册；执行成功后触发技能清单重发现。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';

import { assertManagedSkillSlug, isManagedSkillContent } from '../autolearn/autolearnCore';
import {
  hasAuthoredSkill,
  MANAGED_SKILLS_DIR,
  resolveManagedSkillsRoot,
  writeManagedSkill,
} from '../autolearn/managedSkills';
import { isNameClaimedByAuthoredSkill } from '../../prompt/skills';
import { getSkillRediscoveryHook } from './ideSkillRediscovery';

/** 手写技能库相对路径文案（错误提示展示用） */
const WORKSPACE_SKILLS_DIR_REL = '.yuna/skills';

/** manage_skill 参数 schema（create/update 必须同时提供 description 与 body） */
export const manageSkillInputSchema = z.object({
  action: z.enum(['create', 'update', 'delete']).describe('Operation on a managed skill.'),
  name: z
    .string()
    .min(1)
    .describe('kebab-case skill name (also the directory slug under the workspace skill library)'),
  description: z
    .string()
    .optional()
    .describe('One-line description of when to use the skill (required for create/update).'),
  body: z
    .string()
    .optional()
    .describe('The SKILL.md body in markdown, no frontmatter (required for create/update).'),
});

/** manage_skill 入参类型 */
export type ManageSkillInput = z.infer<typeof manageSkillInputSchema>;

/** 受管技能工具注册条目（buildIdeToolSet 条件注册消费） */
export interface ManageSkillToolEntry {
  /** 工具名 */
  name: 'manage_skill';
  /** 工具描述 */
  description: string;
  /** 参数 schema */
  inputSchema: typeof manageSkillInputSchema;
  /** 执行器 */
  execute: (input: ManageSkillInput) => Promise<string>;
}

/** 删除受管技能目录（仅 managed 内容可删；目录软链拒绝） */
export async function deleteManagedSkillDir(workspaceRoot: string, slug: string): Promise<void> {
  const skillDir = path.join(resolveManagedSkillsRoot(workspaceRoot), slug);
  const dirStat = await fs.lstat(skillDir).catch(() => null);
  if (!dirStat) {
    throw new Error(`受管技能不存在：${slug}`);
  }
  if (dirStat.isSymbolicLink()) {
    throw new Error(`受管技能 ${slug} 目录是符号链接，拒绝删除`);
  }
  const raw = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf8').catch(() => null);
  if (raw === null) {
    throw new Error(`受管技能不存在：${slug}`);
  }
  if (!isManagedSkillContent(raw)) {
    throw new Error(`技能 ${slug} 非受管来源，拒绝删除`);
  }
  await fs.rm(skillDir, { recursive: true, force: true });
}

/** 受管技能写入/删除后触发技能清单重发现（宿主未注入时静默降级） */
async function rediscoverSkillsAfterWrite(): Promise<void> {
  try {
    await getSkillRediscoveryHook()?.();
  } catch {
    /* 重发现失败不阻断工具结果 */
  }
}

/** 错误转模型可读文本（统一 error: 前缀） */
function errorText(error: unknown): string {
  return `error: ${error instanceof Error ? error.message : String(error)}`;
}

/**
 * 执行 manage_skill 动作（返回模型可读文本；失败以 error: 前缀返回）。
 * @param input 工具入参
 * @param workspaceRoot 工作区根
 * @returns 执行结果文本
 */
export async function runManageSkillAction(
  input: ManageSkillInput,
  workspaceRoot: string,
): Promise<string> {
  let slug: string;
  try {
    slug = assertManagedSkillSlug(input.name);
  } catch (error) {
    return errorText(error);
  }
  if (input.action === 'delete') {
    try {
      await deleteManagedSkillDir(workspaceRoot, slug);
    } catch (error) {
      // info 物理隔离下受管库无此技能：若手写库存在同名技能，明确提示受管工具不能改手写技能
      const message =
        error instanceof Error && error.message.includes('受管技能不存在')
          ? (await hasAuthoredSkill(workspaceRoot, slug))
            ? `技能 ${slug} 为手写技能，受管工具不能删除；请直接编辑 .yuna/skills/${slug}`
            : error.message
          : error;
      return errorText(message);
    }
    await rediscoverSkillsAfterWrite();
    return `Deleted managed skill "${slug}".`;
  }
  // info create/update 契约：description 与 body 必须同时提供
  if (!input.description || !input.body) {
    return `error: "${input.action}" requires both "description" and "body".`;
  }
  // info create/update 均拒绝同名手写技能：
  // create 会因受管入场最末而永不生效；update 在物理隔离下会静默新建受管技能（更危险），
  // 两处都必须先判定手写占用并明确拒绝
  if (isNameClaimedByAuthoredSkill(slug) || (await hasAuthoredSkill(workspaceRoot, slug))) {
    return (
      `error: Cannot ${input.action} managed skill "${slug}": an authored skill of that name already exists ` +
      `(${WORKSPACE_SKILLS_DIR_REL}/${slug}/SKILL.md), and managed skills cannot override authored ones. ` +
      'Choose a different name, or edit the authored skill directly.'
    );
  }
  let result;
  try {
    result = await writeManagedSkill({
      workspaceRoot,
      draft: {
        slug,
        name: input.name.trim(),
        description: input.description,
        body: input.body,
      },
    });
  } catch (error) {
    return errorText(error);
  }
  if (!result.changed) {
    return `Managed skill "${slug}" is unchanged; skipped rewriting.`;
  }
  await rediscoverSkillsAfterWrite();
  const verb = result.updated ? 'Updated' : 'Created';
  return `${verb} managed skill "${slug}" (${MANAGED_SKILLS_DIR}/${slug}/SKILL.md).`;
}

/** manage_skill 工具描述（模型可见：受管技能库管理 + autolearn 捕获口径） */
const MANAGE_SKILL_DESCRIPTION =
  'Create, update, or delete a managed skill (auto-generated, managed-marked SKILL.md) ' +
  'in the workspace managed skill library. Use it to codify repeatable procedures worth ' +
  'reusing (setup sequences, debugging recipes, project-specific workflows), not one-off ' +
  'facts. Capture sparingly and specifically: only when the skill will actually be reused, ' +
  'and prefer enhancing an existing managed skill over creating a near-duplicate — reuse ' +
  'before creating. Keep scope isolated: managed skills are the only writable surface, so ' +
  'never edit user-authored skills under .yuna/skills. Managed skills can never overwrite ' +
  'authored (hand-written) skills: create/update are rejected when an authored skill of the ' +
  'same name exists, and delete only operates on managed content. The skill list is ' +
  'rediscovered after each successful write.';

/**
 * 构造 manage_skill 工具注册条目（autolearn 关闭返回 null 不注册）。
 * @param params 工作区根与 autolearn 开关
 * @returns 工具条目；关闭时 null
 */
export function createManageSkillToolEntry(params: {
  workspaceRoot: string;
  autolearnEnabled: boolean;
}): ManageSkillToolEntry | null {
  if (!params.autolearnEnabled) {
    return null;
  }
  const workspaceRoot = params.workspaceRoot;
  return {
    name: 'manage_skill',
    description: MANAGE_SKILL_DESCRIPTION,
    inputSchema: manageSkillInputSchema,
    execute: (input) => runManageSkillAction(input, workspaceRoot),
  };
}
