// info 系统提示词组装器 — 所有 Agent 共用的注入逻辑（单例模式）
// info 统一注入顺序：personality（最高优先级）→ basePrompt → skills → memory
// info 保证所有 Agent 使用相同的注入流程，避免顺序不一致

import { buildPersonalitySection } from './personalityLoader';
import { buildSkillsIndexFragment } from '../prompt/installedSkillsBridge';
import {
  buildMemoryGuidance,
  buildPythonEnvGuidance,
} from '../agents/shared/promptFragments';
import { buildSubagentDispatchPrompt } from '../agents/subagents/subagentPrompt';
import { recallAndBuildFragment } from './memory/memoryRecall';
import { prepareRuntime } from './prepareRuntime';
// info filterSkillsByFeature 接受 string 类型 feature 名
import { filterSkillsByFeature } from '../agents/edge/types';
import { aiLogger } from '../../logger';
import type { SubagentConfig } from '../agents/subagents/types';

// info 系统提示词组装参数
export interface AssemblePromptParams {
  /** info 静态基础提示词（从 .md 文件导入） */
  basePrompt: string;
  /** info Feature 类型（用于 Skills 过滤和 Memory 召回隔离），undefined 表示不按 feature 隔离 */
  featureType?: string;
  /** info 用户消息（用于 Memory 语义召回） */
  userMessage?: string;
  /** info 是否注入 Skills（默认 true） */
  injectSkills?: boolean;
  /** info 是否注入 Memory（默认 true） */
  injectMemory?: boolean;
  /** info Skill slug 过滤白名单（仅注入列表中的 skill，undefined 表示不过滤） */
  skillFilter?: string[];
  /** info 子智能体调用上下文（注入 spawn_subagent 调度提示词） */
  subagentAccess?: {
    resolveCallableSubagents: () => SubagentConfig[];
  };
}

/**
 * 构建运行时人设段：适用范围勾选「其他运行时」时读取多人设生效配置，否则回退旧人格目录
 * @returns 人设提示词段
 */
async function buildRuntimePersonaSection(): Promise<string> {
  try {
    const { getPersonaApplyScopes, resolveEffectivePersonaState } = await import(
      '../ide/persona/personaService'
    );
    const scopes = await getPersonaApplyScopes();
    if (!scopes.runtimes) {
      return await buildPersonalitySection();
    }
    const state = await resolveEffectivePersonaState();
    const { buildPersonaPromptSection } = await import('../ide/persona/personaPrompt');
    return buildPersonaPromptSection({ config: state.config, files: state.files });
  } catch {
    return await buildPersonalitySection();
  }
}

/**
 * 组装完整的系统提示词（所有 Agent 共用）
 *
 * 注入顺序（优先级从高到低）：
 * 1. **personality** — 用户配置的性格人设（SOUL.md / AGENTS.md / USER.md），优先级最高
 * 2. **basePrompt** — 静态基础提示词（.md 文件导入的能力/安全/输出规范）
 * 3. **pythonEnv** — Python 环境指引（python_execute 与 uv 工具链的推荐性选择，紧贴基础规则层）
 * 4. **skills** — 可用技能提示词片段（按 feature 过滤）
 * 5. **memory** — 长期记忆使用指引 + 动态召回片段
 *
 * @returns 组装后的完整系统提示词
 */
export async function assembleSystemPrompt(
  params: AssemblePromptParams,
): Promise<string> {
  const {
    basePrompt,
    featureType,
    userMessage = '',
    injectSkills = true,
    injectMemory = true,
    skillFilter,
  } = params;

  const parts: string[] = [];

  // info 1. 性格人设（最高优先级，置于最前）
  // info 跟随开关开启时读取多人设生效配置；否则沿用旧人格目录
  try {
    const personalitySection = await buildRuntimePersonaSection();
    if (personalitySection) {
      parts.push(personalitySection);
    }
  } catch (err) {
    aiLogger.warn(`[promptAssembler] 性格注入失败: ${String(err)}`);
  }

  // info 2. 静态基础提示词（能力/安全/输出规范）
  parts.push(basePrompt);

  // info 3. Python 环境指引（紧贴基础规则层，告知 python_execute 与 uv 工具链的选择建议）
  // info 放在 skills/memory 之前，因为它属于"环境工具链指引"而非动态扩展能力
  parts.push(buildPythonEnvGuidance());

  // info 4. Skills 技能片段（含 MCP 工具同步）
  if (injectSkills) {
    try {
      const { allSkills } = await prepareRuntime();
      let filtered = featureType
        ? filterSkillsByFeature(allSkills, featureType)
        : allSkills;
      // info 若指定了 skillFilter 白名单，进一步过滤（仅保留白名单中的 slug）
      if (skillFilter && skillFilter.length > 0) {
        filtered = filtered.filter((s) => skillFilter.includes(s.slug));
      }
      const skillsFragment = buildSkillsIndexFragment(filtered);
      if (skillsFragment) {
        parts.push(skillsFragment);
      }
    } catch (err) {
      aiLogger.warn(`[promptAssembler] Skills 注入失败: ${String(err)}`);
    }
  }

  // info 5. 记忆（长期记忆使用指引 + 动态语义召回）
  if (injectMemory) {
    try {
      const memoryGuidance = buildMemoryGuidance();
      const memoryFragment = await recallAndBuildFragment(
        userMessage,
        featureType ?? '',
      );
      const memorySection = [memoryGuidance, memoryFragment]
        .filter(Boolean)
        .join('\n\n');
      if (memorySection) {
        parts.push(memorySection);
      }
    } catch (err) {
      aiLogger.warn(`[promptAssembler] 记忆注入失败: ${String(err)}`);
    }
  }

  let result = parts.join('\n\n---\n\n');

  // info 6. 子智能体调度提示词（若配置了 subagentAccess）
  if (params.subagentAccess) {
    try {
      const callableSubagents =
        params.subagentAccess.resolveCallableSubagents();
      const dispatchPrompt = buildSubagentDispatchPrompt(callableSubagents);
      if (dispatchPrompt) {
        result += `\n\n---\n\n${dispatchPrompt}`;
      }
    } catch (err) {
      aiLogger.warn(
        `[promptAssembler] 子智能体调度提示词注入失败: ${String(err)}`,
      );
    }
  }

  return result;
}
