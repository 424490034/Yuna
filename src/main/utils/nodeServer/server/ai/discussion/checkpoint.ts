// info 语音讨论检查点落盘：<工作区根>/.yuna/discussions/<sessionId>/（brief.md + discussion.md + meta.json）
// info 工作区根解析走 workspaceSnapshotStore 全局快照（与 workspaceRpc 同口径）；测试可注入 workspaceRoot
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionMessage,
  DiscussionRail,
} from '../../../../../../shared/ide/discussionSettings';
import { readIdeWorkspaceRoot } from '../../ideAsync/workspaceSnapshotStore';
import { briefDepsRef } from './brief';

/** 附件内容进 discussion.md 的截断上限（字） */
const ATTACHMENT_MAX_CHARS = 2000;

/** 落盘结果 */
export interface CheckpointResult {
  /** 检查点目录（相对工作区） */
  dir: string;
  /** brief.md 路径 */
  briefPath: string;
  /** discussion.md 路径 */
  discussionPath: string;
  /** meta.json 路径 */
  metaPath: string;
}

/** 检查点写入入参 */
export interface WriteCheckpointInput {
  /** 会话 id */
  sessionId: string;
  /** 收敛产物 brief（markdown 原样落盘） */
  brief: DesignBrief;
  /** 消息历史（逐字稿） */
  messages: DiscussionMessage[];
  /** Rail 状态（meta 记录根问题） */
  rail: DiscussionRail;
  /** 讨论深度 */
  depth: DiscussionDepth;
  /** 已过秒数 */
  elapsedSec: number;
  /** 工作区根（缺省走默认解析；测试注入 tmp） */
  workspaceRoot?: string;
}

/** 解析工作区根：显式入参 > 测试注入 > 全局快照（无根抛错由调用方降级处理） */
function resolveWorkspaceRoot(explicit?: string): string {
  const root = explicit ?? briefDepsRef.workspaceRootOverride ?? readIdeWorkspaceRoot();
  if (!root) {
    throw new Error('workspace-root-missing');
  }
  return root;
}

/** 单条消息转逐字稿段（file 消息列附件名与内容前 2000 字；createdAt 缺失时标题不带时间） */
function messageToSection(msg: DiscussionMessage): string {
  const roleLabel = msg.role === 'user' ? '用户' : '助手';
  const timeSuffix = typeof msg.createdAt === 'number' ? ` ${new Date(msg.createdAt).toISOString()}` : '';
  const header = `## ${roleLabel}${timeSuffix}`;
  if (msg.kind === 'file' && msg.attachment) {
    return `${header}\n\n[附件] ${msg.attachment.name}\n${msg.attachment.content.slice(0, ATTACHMENT_MAX_CHARS)}`;
  }
  if (msg.attachment) {
    // info text+attachment 同传：正文已含附件名行（chat 写入惯例），只补内容截断
    return `${header}\n\n${msg.text}\n${msg.attachment.content.slice(0, ATTACHMENT_MAX_CHARS)}`;
  }
  return `${header}\n\n${msg.text}`;
}

/** 组装 discussion.md 逐字稿全文 */
function buildTranscript(messages: DiscussionMessage[]): string {
  return messages.map((msg) => messageToSection(msg)).join('\n\n');
}

/** 组装 meta.json 内容 */
function buildMeta(input: WriteCheckpointInput): string {
  const turnCount = input.messages.filter((m) => m.role === 'user').length;
  return JSON.stringify({
    sessionId: input.sessionId,
    depth: input.depth,
    elapsedSec: input.elapsedSec,
    turnCount,
    changeCount: input.brief.changeCount,
    rootQuestion: input.rail.rootQuestion,
    persistedAt: Date.now(),
  });
}

/** 计算会话目录相对路径（统一正斜杠便于跨端展示） */
function relativeDir(sessionId: string): string {
  return ['.yuna', 'discussions', sessionId].join('/');
}

/** 会话 id 是否可安全用作目录名（限定服务端生成的 disc-* 形态，阻断路径穿越） */
function isSafeSessionId(sessionId: string): boolean {
  return /^disc-[A-Za-z0-9-]+$/.test(sessionId) && path.basename(sessionId) === sessionId;
}

/**
 * 删除会话检查点目录（不存在按已删除处理；工作区根缺失时跳过）。
 * 非法 sessionId 直接忽略，避免误删工作区其他目录。
 */
export async function removeCheckpoint(sessionId: string, workspaceRoot?: string): Promise<void> {
  if (!isSafeSessionId(sessionId)) {
    return;
  }
  let root: string;
  try {
    root = resolveWorkspaceRoot(workspaceRoot);
  } catch {
    return;
  }
  await rm(path.join(root, '.yuna', 'discussions', sessionId), { recursive: true, force: true });
}

/**
 * 写检查点到 <工作区根>/.yuna/discussions/<sessionId>/（md+meta 双写；目录不存在递归创建）
 */
export async function writeCheckpoint(input: WriteCheckpointInput): Promise<CheckpointResult> {
  const root = resolveWorkspaceRoot(input.workspaceRoot);
  const absDir = path.join(root, '.yuna', 'discussions', input.sessionId);
  await mkdir(absDir, { recursive: true });
  const briefPath = path.join(absDir, 'brief.md');
  const discussionPath = path.join(absDir, 'discussion.md');
  const metaPath = path.join(absDir, 'meta.json');
  await writeFile(briefPath, input.brief.markdown, 'utf-8');
  await writeFile(discussionPath, buildTranscript(input.messages), 'utf-8');
  await writeFile(metaPath, buildMeta(input), 'utf-8');
  return { dir: relativeDir(input.sessionId), briefPath, discussionPath, metaPath };
}
