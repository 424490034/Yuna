/**
 * agentMemoryCore — 子代理 memoryScope 持久记忆（目录解析纯函数 + 轻量 IO）
 * 基准：原版 agentMemory 三级目录语义（user→全局 / project→工作区 / local→工作区本地）
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import type { AgentMemoryScope } from './subagentProfileCore';

/** 子代理记忆 MEMORY.md 固定文件名 */
const AGENT_MEMORY_ENTRYPOINT = 'MEMORY.md';

/** 记忆目录解析入参 */
export type AgentMemoryDirInput = {
  scope: AgentMemoryScope;
  workspaceRoot: string;
  homeDir: string;
  agentName: string;
};

/**
 * 解析子代理记忆目录：
 * user → `~/.yuna/agent-memory/<agent>`；project → `<ws>/.yuna/agent-memory/<agent>`；
 * local → `<ws>/.yuna/agent-memory-local/<agent>`；none → null
 */
export function resolveAgentMemoryDir(input: AgentMemoryDirInput): string | null {
  const agentDir = input.agentName.replace(/[^\w.-]+/g, '-') || 'default';
  switch (input.scope) {
    case 'user':
      return path.join(input.homeDir, '.yuna', 'agent-memory', agentDir);
    case 'project':
      return path.join(input.workspaceRoot, '.yuna', 'agent-memory', agentDir);
    case 'local':
      return path.join(input.workspaceRoot, '.yuna', 'agent-memory-local', agentDir);
    default:
      return null;
  }
}

/**
 * 构建子代理长期记忆提示段（空内容返回空串，调用方按空值省略段落）
 */
export function buildAgentMemoryPrompt(memoryContent: string, agentName: string): string {
  const trimmed = memoryContent.trim();
  if (!trimmed) {
    return '';
  }
  return `【长期记忆（${agentName}）】\n以下是你在过往任务中沉淀的记忆，可参考但不必复述：\n${trimmed}`;
}

/**
 * 确保记忆目录存在并读取 MEMORY.md 内容（无文件返回空串；失败静默）
 */
export async function ensureAgentMemoryReady(dir: string): Promise<string> {
  try {
    await fs.mkdir(dir, { recursive: true });
    return await fs.readFile(path.join(dir, AGENT_MEMORY_ENTRYPOINT), 'utf8');
  } catch {
    return '';
  }
}

/**
 * 追加子代理任务记忆（IO；追加条目写入 MEMORY.md 末尾，失败静默）
 * @param dir 记忆目录（resolveAgentMemoryDir 产物）
 * @param entry 记忆条目文本（一行或多行摘要）
 */
export async function appendAgentMemoryEntry(dir: string, entry: string): Promise<void> {
  const text = entry.trim();
  if (!text) {
    return;
  }
  try {
    await fs.mkdir(dir, { recursive: true });
    const entrypoint = path.join(dir, AGENT_MEMORY_ENTRYPOINT);
    const existing = await fs
      .readFile(entrypoint, 'utf8')
      .catch(() => '');
    const next = existing.trim()
      ? `${existing.replace(/\s+$/, '')}\n- ${text.replace(/\s+$/, '')}\n`
      : `- ${text.replace(/\s+$/, '')}\n`;
    await fs.writeFile(entrypoint, next, 'utf8');
  } catch {
    /* 记忆写入失败静默（不阻塞任务收尾） */
  }
}
