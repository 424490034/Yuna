// info ACP prelude 技能索引：汇总工作区/用户目录技能并渲染为受限索引块
// info 复用 IDE 既有技能扫描与索引渲染口径，避免 ACP 会话首轮看不到技能

import os from 'node:os';
import path from 'node:path';
import { listDiskSkillsCompat } from '../aiRuntime/ide/chat/diskSkillsCompatCore';
import { scanSkillsFromDir } from '../aiRuntime/prompt/skillScan';
import { renderSkillsIndexBlock } from '../aiRuntime/ide/chat/systemPromptGovernanceCore';
import type { AgentPrepSkill } from '../aiRuntime/ide/chat/agentMessagePrepCore';

// info 索引预算（条目/字节），防止 prelude 过长挤占首轮上下文
const ACP_SKILL_INDEX_MAX_ITEMS = 50;
const ACP_SKILL_INDEX_BUDGET_BYTES = 8 * 1024;

// info 追加扫描根（.yuna/.agents 不在兼容扫描覆盖范围）
interface ExtraSkillRoot {
  dir: string;
  level: 'user' | 'project';
}

// info 扫描额外技能根并把条目映射为索引形状
async function scanExtraRoots(roots: ExtraSkillRoot[]): Promise<AgentPrepSkill[]> {
  const out: AgentPrepSkill[] = [];
  for (const root of roots) {
    const result = await scanSkillsFromDir({
      dir: root.dir,
      providerId: 'acp-prelude',
      level: root.level,
      requireDescription: false,
    });
    for (const item of result.items) {
      out.push({
        slug: item.name,
        name: item.name,
        description: item.frontmatter.description ?? '',
        content: item.content,
        ...(root.level === 'user' ? { hide: false } : {}),
      });
    }
  }
  return out;
}

// info 构造 ACP 技能索引文本（无技能返回空串）
export async function buildAcpSkillIndex(
  cwd: string,
  options?: { homeDir?: string },
): Promise<string> {
  if (!cwd) {
    return '';
  }
  const home = options?.homeDir ?? os.homedir();
  const entries: AgentPrepSkill[] = [];
  // info 兼容生态：工作区 + 用户主目录的 .claude/.cursor/.opencode
  try {
    for (const item of await listDiskSkillsCompat(cwd, 'project')) {
      entries.push({
        slug: item.slug,
        name: item.name,
        description: item.description,
        content: item.content,
      });
    }
  } catch {
    // info 工作区扫描失败不阻断 prelude
  }
  try {
    for (const item of await listDiskSkillsCompat(home, 'user')) {
      entries.push({
        slug: item.slug,
        name: item.name,
        description: item.description,
        content: item.content,
      });
    }
  } catch {
    // info 用户目录扫描失败不阻断 prelude
  }
  // info 本仓库约定的 .yuna/.agents 技能目录
  entries.push(
    ...(await scanExtraRoots([
      { dir: path.join(cwd, '.yuna', 'skills'), level: 'project' },
      { dir: path.join(cwd, '.agents', 'skills'), level: 'project' },
      { dir: path.join(home, '.yuna', 'skills'), level: 'user' },
      { dir: path.join(home, '.agents', 'skills'), level: 'user' },
    ])),
  );
  // info 同 slug 首胜去重（项目优先于用户）
  const seen = new Set<string>();
  const unique = entries.filter((item) => {
    if (seen.has(item.slug)) {
      return false;
    }
    seen.add(item.slug);
    return true;
  });
  return (
    renderSkillsIndexBlock(unique, {
      maxItems: ACP_SKILL_INDEX_MAX_ITEMS,
      budgetBytes: ACP_SKILL_INDEX_BUDGET_BYTES,
    }) ?? ''
  );
}
