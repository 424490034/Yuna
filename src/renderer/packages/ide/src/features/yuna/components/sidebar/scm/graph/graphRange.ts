/**
 * SCM Graph RPC 响应解析：提交分页、上游差异与提交详情。
 */

import type { GraphCommit } from '../../../../types/scmGraph';
import type { GraphFileChange } from './types';

/** git:logGraph 响应形状 */
export interface LogGraphResponse {
	/** 是否成功 */
	ok?: boolean;
	/** 提交列表 */
	commits?: GraphCommit[];
	/** 语义错误 */
	error?: string;
	/** 错误详情 */
	detail?: string;
}

/** 上游差异提交条目（incoming / outgoing 共用形状） */
export interface GraphRangeCommit {
	/** 提交 hash */
	hash: string;
	/** 提交标题 */
	subject: string;
	/** 作者 */
	author: string;
	/** 作者时间（unix 秒） */
	date: number;
}

/** git:showCommit 响应形状 */
export interface ShowCommitResponse {
	/** 是否成功 */
	ok?: boolean;
	/** 变更文件列表 */
	files?: GraphFileChange[];
	/** 语义错误 */
	error?: string;
	/** 错误详情 */
	detail?: string;
}

/** 读取响应错误文案（detail 优先，失败回退翻译键） */
export function readResponseError(raw: unknown): string | null {
	if (!raw || typeof raw !== 'object') {
		return 'scm.errAction';
	}
	const r = raw as { ok?: boolean; error?: string; detail?: string };
	if (r.ok === false) {
		return r.detail || r.error || 'scm.errAction';
	}
	return null;
}

/** 读取上游差异列表（响应缺字段时回退空数组） */
export function readRangeList(raw: unknown, key: 'incoming' | 'outgoing'): GraphRangeCommit[] {
	if (!raw || typeof raw !== 'object') {
		return [];
	}
	const value = (raw as Record<string, unknown>)[key];
	return Array.isArray(value) ? (value as GraphRangeCommit[]) : [];
}

/** 把上游差异条目串成单链提交（按时间新→旧，父提交指向下一条） */
export function buildIncomingCommits(list: readonly GraphRangeCommit[]): GraphCommit[] {
	const sorted = [...list].sort((a, b) => b.date - a.date);
	return sorted.map((commit, index) => ({
		hash: commit.hash,
		parents: sorted[index + 1] ? [sorted[index + 1]!.hash] : [],
		author: commit.author,
		date: commit.date,
		subject: commit.subject,
		body: '',
		refs: [],
		isHead: false,
	}));
}

/** 读取待推送提交 hash 集合 */
export function readOutgoingHashes(raw: unknown): ReadonlySet<string> {
	return new Set(readRangeList(raw, 'outgoing').map((commit) => commit.hash));
}
