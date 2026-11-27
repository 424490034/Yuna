/**
 * 选择性提交草稿构建：读取仓库当前改动，按编辑日志把变更行归属到代理并预选目标代理的行。
 *
 * 范围默认是调用方及其子代理；`self` 仅调用方，`*` 为会话内全部代理，也可指定代理 id。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { classify, type Classification } from './selectiveAttributionCore';
import type { CallRecord, ChangeJournal, ChangeRecord, JournalRecord } from './changeJournalCore';
import { Draft, type FileChange } from './selectiveDraft';
import { loadDraftFile } from './selectiveDraftFileCore';
import { BlobFreezeBudget } from './selectiveBlobCore';
import { resolveScope, type ScopeSpec } from './selectiveDraftScopeCore';
import { listDirtyPaths, readHeadModes, readRepoIdentity } from './selectiveRepoCore';

export type { ScopeSpec } from './selectiveDraftScopeCore';

/** 调用窗口与文件 mtime 的时钟容差 */
const WINDOW_SLACK_MS = 1500;

/** 草稿输入 */
export interface DraftSource {
	/** 仓库内任意目录（支持外部仓库） */
	cwd: string;
	/** 会话编辑日志；无产物时可为 null，此时不做归属 */
	journal: ChangeJournal | null;
	/** 发起提交的代理（默认范围根） */
	caller: string;
	/** 范围选择 */
	agents?: ScopeSpec;
	/** 代理是否仍在运行 */
	isRunning?: (agent: string) => boolean;
}

/** 预选范围内代理的行并返回分类 */
function preselect(file: FileChange, scope: ReadonlySet<string>): Classification {
	if (!file.attribution) {
		return { status: [], reasons: new Map(), likely: new Set() };
	}
	const classification = classify(file.attribution, scope);
	for (const op of file.attribution.ops) {
		if (classification.status[op.id] === 'own') {
			file.selected.add(op.id);
		}
	}
	return classification;
}

/** 构建仓库改动草稿 */
export async function createDraft(source: DraftSource): Promise<Draft> {
	const repo = await readRepoIdentity(source.cwd);
	if (!repo) {
		throw new Error(`Not inside a git repository: ${source.cwd}`);
	}
	const records = source.journal ? await source.journal.read() : [];
	const parents = new Map<string, string | undefined>();
	for (const record of records) {
		if (!parents.has(record.agent) || record.parent !== undefined) {
			parents.set(record.agent, record.parent);
		}
	}
	const scope = resolveScope(source.agents, source.caller, parents);
	const calls = records.filter((record): record is CallRecord => record.type === 'call');
	// info 仅当覆盖窗口的调用都来自范围内代理时才用于解释改动
	const windowCall = (ms: number | undefined): CallRecord | undefined => {
		if (ms === undefined) {
			return undefined;
		}
		const covering = calls.filter((call) => call.start - WINDOW_SLACK_MS <= ms && ms <= call.end + WINDOW_SLACK_MS);
		if (covering.length === 0 || covering.some((call) => !scope.has(call.agent))) {
			return undefined;
		}
		return covering[covering.length - 1];
	};
	const byPath = await groupRecordsByPath(records, repo.topLevel);
	const dirty = await listDirtyPaths(repo.topLevel);
	const dirtyPaths = [...new Set(dirty.map((entry) => entry.path))];
	const skipped = dirty.filter((entry) => entry.submodule).map((entry) => entry.path);
	const tracked = dirtyPaths.filter((rel) => !skipped.includes(rel));
	const headModes = repo.head ? await readHeadModes(repo.topLevel, repo.head, tracked) : new Map<string, string>();
	const files: FileChange[] = [];
	const freeze = new BlobFreezeBudget();
	for (const rel of tracked) {
		const file = await loadDraftFile({
			repo: { topLevel: repo.topLevel, gitDir: repo.gitDir, head: repo.head },
			rel,
			headMode: headModes.get(rel) ?? null,
			records: byPath.get(rel) ?? [],
			journal: source.journal,
			windowCall,
			freeze,
		});
		if (file) {
			files.push(file);
		}
	}
	files.sort((a, b) => a.path.localeCompare(b.path));
	for (const file of files) {
		if (file.attribution) {
			file.classification = preselect(file, scope);
		}
	}
	const staged = dirty.filter((entry) => entry.staged).map((entry) => entry.path);
	const agents = [...new Set([source.caller, ...parents.keys()])].map((id) => ({
		id,
		parent: parents.get(id),
		inScope: scope.has(id),
		running: source.isRunning?.(id) ?? false,
	}));
	return new Draft({
		root: repo.topLevel,
		head: repo.head,
		branch: repo.branch,
		caller: source.caller,
		scope,
		agents,
		files,
		staged,
		skipped,
	});
}

/** 把日志中的编辑记录按仓库相对路径分组（容忍目录软链写法） */
async function groupRecordsByPath(
	records: readonly JournalRecord[],
	topLevel: string,
): Promise<Map<string, ChangeRecord[]>> {
	const realRoot = await fs.realpath(topLevel).catch(() => topLevel);
	const realDirs = new Map<string, string>();
	const byPath = new Map<string, ChangeRecord[]>();
	for (const record of records) {
		if (record.type !== 'change') {
			continue;
		}
		let rel = path.relative(topLevel, record.path);
		if (rel.startsWith('..') || path.isAbsolute(rel)) {
			const dir = path.dirname(record.path);
			let realDir = realDirs.get(dir);
			if (realDir === undefined) {
				realDir = await fs.realpath(dir).catch(() => dir);
				realDirs.set(dir, realDir);
			}
			rel = path.relative(realRoot, path.join(realDir, path.basename(record.path)));
		}
		if (rel.startsWith('..') || path.isAbsolute(rel)) {
			continue;
		}
		rel = rel.split(path.sep).join('/');
		const list = byPath.get(rel);
		if (list) {
			list.push(record);
		} else {
			byPath.set(rel, [record]);
		}
	}
	return byPath;
}
