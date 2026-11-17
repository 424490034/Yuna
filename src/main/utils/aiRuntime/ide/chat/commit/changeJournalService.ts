/**
 * 编辑日志服务：按 IDE 线程解析日志目录并转发写入。
 *
 * 目录位于 userData 下的会话产物区，同一线程的根代理与子代理共享一份日志。
 */

import path from 'node:path';
import { app } from 'electron';
import { ChangeJournal, type ChangeInput } from './changeJournalCore';

/** 线程日志根目录名 */
const JOURNAL_ROOT = 'ide-agent-change-journal';

/** 线程日志实例表（避免重复创建） */
const threadJournals = new Map<string, ChangeJournal>();

/** 线程 id 转安全目录名（保留字母数字与少量符号） */
function safeThreadSegment(threadId: string): string {
	const cleaned = threadId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
	return cleaned || 'default';
}

/** 线程日志目录 */
export function journalDirForThread(threadId: string): string {
	return path.join(app.getPath('userData'), JOURNAL_ROOT, safeThreadSegment(threadId));
}

/** 取线程对应的编辑日志 */
export function journalForThread(threadId: string): ChangeJournal {
	const existing = threadJournals.get(threadId);
	if (existing) {
		return existing;
	}
	const created = ChangeJournal.at(journalDirForThread(threadId));
	threadJournals.set(threadId, created);
	return created;
}

/** 记录一次代理文件写入（日志写盘失败不影响编辑主流程） */
export function recordAgentChange(
	threadId: string,
	input: Omit<ChangeInput, 'agent' | 'parent'> & { agent: string; parent?: string },
): void {
	journalForThread(threadId).recordChange(input);
}

/** 记录一次代理 shell 调用时间窗 */
export function recordAgentCall(
	threadId: string,
	input: { agent: string; parent?: string; tool: string; start: number; end: number; label: string },
): void {
	journalForThread(threadId).recordCall(input);
}

/** 记录一次选择性提交结果 */
export function recordAgentCommit(
	threadId: string,
	input: { agent: string; parent?: string; sha: string; paths: string[] },
): Promise<void> {
	return journalForThread(threadId).recordCommit(input);
}
