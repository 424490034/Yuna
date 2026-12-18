/**
 * diskScan — 磁盘子代理定义扫描（IO 层）
 * 语义：agentMessagePrep.loadClaudeWorkspaceSubagents 还原
 * 扫描 `<root>/agents/*.md` frontmatter 定义；损坏/缺 name 文件静默跳过
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeSubagent, type RuntimeSubagentDefinition } from './subagentProfileCore';

/** 磁盘子代理来源目录（工作区下；.yuna 为写域，.claude/.cursor/.opencode 只读兼容） */
const DISK_AGENT_DIR_NAMES = ['.yuna', '.claude', '.cursor', '.opencode'] as const;

/** 各兼容生态的 agents 子目录名候选（Claude/Cursor 复数 agents；OpenCode 官方单数 agent，兼容复数） */
const AGENTS_SUBDIR_CANDIDATES: Readonly<Record<(typeof DISK_AGENT_DIR_NAMES)[number], string[]>> = {
  '.yuna': ['agents'],
  '.claude': ['agents'],
  '.cursor': ['agents'],
  '.opencode': ['agent', 'agents'],
};

/** 单个子代理 md 文件读取字符上限 */
const MAX_AGENT_FILE_CHARS = 80_000;

/** 读取文本文件并按字符上限截断（超限附截断标记） */
async function readTextFileSafe(fullPath: string, maxChars: number): Promise<string> {
  const raw = await fs.readFile(fullPath, 'utf8');
  if (raw.length > maxChars) {
    return `${raw.slice(0, maxChars)}\n\n… (truncated)`;
  }
  return raw;
}

/** 解析 markdown frontmatter（key: value 简单键值；正文为 instructions；行首锚定切分防值内 --- 干扰） */
function parseAgentMarkdown(
  raw: string,
): { frontmatter: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(raw);
  const frontmatter: Record<string, string> = {};
  let body = raw.trim();
  if (match) {
    for (const line of match[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx <= 0) continue;
      frontmatter[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    body = (match[2] ?? '').trim();
  }
  return { frontmatter, body };
}

/**
 * 扫描单根下 agents 目录（`<baseRoot>/<dirName>/<agentsSubDir>/*.md`；OpenCode 兼容单数 agent 与复数 agents）
 * @param origin 来源标记：.yuna → disk（写域产物），.claude/.cursor/.opencode → disk（只读兼容）
 */
async function scanAgentDir(
  baseRoot: string,
  dirName: string,
): Promise<RuntimeSubagentDefinition[]> {
  const out: RuntimeSubagentDefinition[] = [];
  const seen = new Set<string>();
  for (const agentsSubDir of AGENTS_SUBDIR_CANDIDATES[dirName as keyof typeof AGENTS_SUBDIR_CANDIDATES] ?? ['agents']) {
    const agentsRoot = path.join(baseRoot, dirName, agentsSubDir);
    let files: string[];
    try {
      files = (await fs.readdir(agentsRoot, { withFileTypes: true }))
        .filter((e) => e.isFile() && /\.md$/i.test(e.name))
        .map((e) => e.name);
    } catch {
      continue;
    }
    for (const fileName of files) {
      if (seen.has(fileName)) {
        continue;
      }
      try {
        const raw = await readTextFileSafe(path.join(agentsRoot, fileName), MAX_AGENT_FILE_CHARS);
        const { frontmatter, body } = parseAgentMarkdown(raw);
        // info name 缺省回退文件名（去扩展名）；frontmatter instructions 优先于正文
        const name = frontmatter.name || fileName.replace(/\.md$/i, '');
        const def = normalizeSubagent(
          {
            id: `${dirName}-agent-${name}`,
            name,
            description: frontmatter.description ?? '',
            instructions: frontmatter.instructions || body,
            memoryScope: frontmatter.memoryScope,
            enabled: frontmatter.enabled !== 'false',
            model: frontmatter.model ?? '',
            // info tools 缺省保持 undefined（继承默认），显式空串按空允许清单告警
            tools: frontmatter.tools,
            thinkingLevel: frontmatter.thinkingLevel ?? '',
            spawns: frontmatter.spawns,
            inheritMainCapabilities: frontmatter.inheritMainCapabilities,
            output: frontmatter.output,
          },
          'disk',
        );
        if (def) {
          seen.add(fileName);
          out.push(def);
        }
      } catch {
        continue;
      }
    }
  }
  return out;
}

/**
 * 扫描工作区全部磁盘子代理（.yuna > .claude > .cursor > .opencode；同 name 首胜去重）
 */
export async function loadDiskSubagents(
  workspaceRoot: string,
): Promise<RuntimeSubagentDefinition[]> {
  const out: RuntimeSubagentDefinition[] = [];
  const seen = new Set<string>();
  for (const dirName of DISK_AGENT_DIR_NAMES) {
    for (const def of await scanAgentDir(workspaceRoot, dirName)) {
      if (seen.has(def.name)) {
        continue;
      }
      seen.add(def.name);
      out.push(def);
    }
  }
  return out;
}
