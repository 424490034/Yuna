import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import {
  readMarkdownFrontmatterMeta,
  stripMarkdownFrontmatter,
} from '../../../aiRuntime/ide/chat/markdownFrontmatterCore';
import {
  DISK_COMMAND_DIRS,
  mergeDiscoveredCommands,
  scanCommandDirectories,
} from '../../../aiRuntime/ide/chat/commandDiscoveryCore';

/** 提示词模板固定目录（相对工作区根/用户主目录） */
const PROMPTS_DIR = '.yuna/prompts';

/** 提示词模板正文大小上限（防超大文件拖垮菜单装载） */
const PROMPT_TEMPLATE_MAX_CHARS = 32_000;

/** 提示词模板条目（渲染层 slash 菜单数据源；name 取 frontmatter 或文件名） */
export type PromptTemplateEntry = {
  /** 模板名（文件名去 .md，小写归一） */
  name: string;
  /** 展示名（frontmatter name 或文件名） */
  displayName: string;
  /** 描述（frontmatter description，可空） */
  description: string;
  /** 模板正文（frontmatter 剥离 + 截断） */
  body: string;
  /** 归属：project=工作区 / user=用户主目录 */
  origin: 'project' | 'user';
};

/** 解析 md frontmatter 中的 name/description（统一 YAML 口径） */
function parsePromptFrontmatter(content: string): { name?: string; description?: string } {
  return readMarkdownFrontmatterMeta(content);
}

/** 剥离 markdown frontmatter 段（--- 包围） */
function stripPromptFrontmatter(content: string): string {
  return stripMarkdownFrontmatter(content);
}

/** 扫描单个提示词模板目录（*.md 一级文件；目录缺失/读失败静默跳过） */
async function scanPromptRoot(promptsRootAbs: string, origin: 'project' | 'user'): Promise<PromptTemplateEntry[]> {
  const out: PromptTemplateEntry[] = [];
  let entries: import('fs').Dirent[];
  try {
    entries = await fs.readdir(promptsRootAbs, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (!ent.isFile() || !/\.md$/i.test(ent.name)) {
      continue;
    }
    try {
      const raw = await fs.readFile(path.join(promptsRootAbs, ent.name), 'utf-8');
      const meta = parsePromptFrontmatter(raw);
      const baseName = ent.name.replace(/\.md$/i, '');
      const body = stripPromptFrontmatter(raw).trim();
      if (!body) {
        continue;
      }
      out.push({
        name: baseName.toLowerCase(),
        displayName: meta.name || baseName,
        description: meta.description ?? '',
        body: body.slice(0, PROMPT_TEMPLATE_MAX_CHARS),
        origin,
      });
    } catch {
      continue;
    }
  }
  return out;
}

/** 扫描工作区与用户级提示词模板（.yuna/prompts/*.md；同名时项目级优先） */
export async function listPromptTemplates(root: string | null): Promise<PromptTemplateEntry[]> {
  const [projectPrompts, userPrompts] = await Promise.all([
    root ? scanPromptRoot(path.join(root, PROMPTS_DIR), 'project') : Promise.resolve([]),
    scanPromptRoot(path.join(os.homedir(), PROMPTS_DIR), 'user'),
  ]);
  const seen = new Set(projectPrompts.map((p) => p.name));
  return [...projectPrompts, ...userPrompts.filter((p) => !seen.has(p.name))];
}

/** 磁盘命令条目（渲染层 slash 菜单数据源；与 agent 预处理 AgentPrepCommand 同形状） */
export type DiskCommandEntry = {
  name: string;
  slash: string;
  body: string;
  invocation?: 'template' | 'prompt';
  /** 侧路问答命令（frontmatter side: true；发送时走 /btw 侧问答） */
  side?: boolean;
  description?: string;
};

/** 磁盘命令扫描依赖（fs 适配为最小只读形状） */
const commandScanDeps = {
  readdir: async (dirAbs: string): Promise<Array<{ name: string; isFile: boolean }>> => {
    const entries = await fs.readdir(dirAbs, { withFileTypes: true });
    return entries.map((ent) => ({ name: ent.name, isFile: ent.isFile() }));
  },
  readFile: (fileAbs: string): Promise<string> => fs.readFile(fileAbs, 'utf-8'),
};

/** 扫描工作区与用户级磁盘命令（.yuna / .claude / .opencode 的 commands 目录；同名时项目级优先） */
export async function listDiskCommands(root: string | null): Promise<DiskCommandEntry[]> {
  const [projectCommands, userCommands] = await Promise.all([
    scanCommandDirectories({
      dirsAbs: root ? DISK_COMMAND_DIRS.map((dir) => path.join(root, dir)) : [],
      deps: commandScanDeps,
    }),
    scanCommandDirectories({
      dirsAbs: DISK_COMMAND_DIRS.map((dir) => path.join(os.homedir(), dir)),
      deps: commandScanDeps,
    }),
  ]);
  return mergeDiscoveredCommands({ project: projectCommands, user: userCommands, takenSlash: new Set() });
}
