// info 编程 CLI 技能目录映射（CLI → 该 CLI 实际读取技能的目录）
// info 读写两侧共用：技能同步写入此处，技能发现从此处读取，避免路径漂移
// info 仅登记已确认技能目录的 CLI；未登记的 CLI 不参与技能同步（不臆造路径）

import { app } from 'electron';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { CodeCli } from '../../../../shared/types/codeCli';

// info 技能目录描述：相对用户 home 或应用数据目录
interface CliSkillDirSpec {
  // info 目录类型：home=用户主目录，userData=应用数据目录
  base: 'home' | 'userData';
  // info 相对 base 的路径段
  segments: string[];
  // info 展示名（技能来源列表用）
  label: string;
}

// info CLI → 技能目录描述表
const CLI_SKILL_DIR_SPECS: Partial<Record<CodeCli, CliSkillDirSpec>> = {
  [CodeCli.CLAUDE_CODE]: {
    base: 'home',
    segments: ['.claude', 'skills'],
    label: 'Claude Code',
  },
  [CodeCli.OPENAI_CODEX]: {
    base: 'home',
    segments: ['.codex', 'skills'],
    label: 'OpenAI Codex',
  },
  [CodeCli.OPEN_CODE]: {
    base: 'home',
    segments: ['.opencode', 'skills'],
    label: 'OpenCode',
  },
  // info antigravity 使用 --gemini_dir 隔离数据目录，技能目录为该隔离目录下的 skills
  [CodeCli.ANTIGRAVITY_CLI]: {
    base: 'userData',
    segments: ['CodeCli', 'Antigravity', 'skills'],
    label: 'Antigravity CLI',
  },
  [CodeCli.GITHUB_COPILOT_CLI]: {
    base: 'home',
    segments: ['.github', 'copilot', 'skills'],
    label: 'GitHub Copilot',
  },
  [CodeCli.QODER_CLI]: {
    base: 'home',
    segments: ['.qoder', 'skills'],
    label: 'Qoder',
  },
  [CodeCli.MINIMAX_CODE]: {
    base: 'home',
    segments: ['.minimax', 'skills'],
    label: 'MiniMax Code',
  },
};

/** 解析 CLI 的技能目录绝对路径（未登记返回 null） */
export function getCliSkillDir(cli: CodeCli): string | null {
  const spec = CLI_SKILL_DIR_SPECS[cli];
  if (!spec) return null;
  const base = spec.base === 'home' ? homedir() : app.getPath('userData');
  return join(base, ...spec.segments);
}

/** 是否参与技能同步（已登记技能目录） */
export function hasCliSkillDir(cli: CodeCli): boolean {
  return CLI_SKILL_DIR_SPECS[cli] !== undefined;
}

/** 列出全部已登记技能目录的 CLI（供技能发现复用） */
export function listCliSkillDirs(): Array<{
  cli: CodeCli;
  label: string;
  directoryPath: string;
}> {
  return (Object.keys(CLI_SKILL_DIR_SPECS) as CodeCli[])
    .map((cli) => {
      const directoryPath = getCliSkillDir(cli);
      const label = CLI_SKILL_DIR_SPECS[cli]?.label ?? cli;
      return directoryPath ? { cli, label, directoryPath } : null;
    })
    .filter((item): item is { cli: CodeCli; label: string; directoryPath: string } => item !== null);
}
