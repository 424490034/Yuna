/**
 * SCM 仓库组纯工具：提交信息自动生成与 porcelain XY 分区推导。
 */

import type { TFunction } from '../../../i18n';
import type { GitPathStatusMap } from '../../../explorer/types';

/** 主项目留空时按变更路径自动生成提交信息 */
export function buildAutoMessage(rels: readonly string[]): string {
	const cleaned = rels.map((p) => p.trim()).filter(Boolean);
	const first = cleaned[0]?.split(/[\\/]/).filter(Boolean).pop() ?? cleaned[0] ?? '';
	if (cleaned.length <= 1) {
		return `chore: update ${first}`.slice(0, 72);
	}
	return `chore: update ${first} (and ${cleaned.length - 1} more)`.slice(0, 72);
}

/** 参考根留空时按变更路径自动生成提交信息 */
export function buildRefCommitMessage(paths: readonly string[]): string {
	const cleaned = paths.map((p) => p.trim()).filter(Boolean);
	if (cleaned.length === 0) {
		return 'chore: update changes';
	}
	const first = cleaned[0]!.split(/[\\/]/).filter(Boolean).pop() ?? cleaned[0]!;
	if (cleaned.length === 1) {
		return `chore: update ${first}`.slice(0, 72);
	}
	return `chore: update ${first} and ${cleaned.length - 1} more`.slice(0, 72);
}

/** porcelain XY → 行分区（可双归属） */
export function sectionsOf(xy: string): Array<'staged' | 'unstaged' | 'conflict' | 'untracked'> {
	if (xy === '??') {
		return ['untracked'];
	}
	if (xy.includes('U') || xy === 'AA' || xy === 'DD') {
		return ['conflict'];
	}
	const out: Array<'staged' | 'unstaged'> = [];
	const x = xy[0];
	const y = xy[1];
	if (x !== undefined && x !== ' ' && x !== '.') {
		out.push('staged');
	}
	if (y !== undefined && y !== ' ' && y !== '.') {
		out.push('unstaged');
	}
	if (out.length === 0) {
		out.push('unstaged');
	}
	return out;
}

/** 变更路径 → 四分区（可双归属） */
export function buildSections(paths: readonly string[], pathStatus: GitPathStatusMap) {
	const conflictRels: string[] = [];
	const stagedRels: string[] = [];
	const unstagedRels: string[] = [];
	const untrackedRels: string[] = [];
	for (const rel of paths) {
		const secs = sectionsOf(pathStatus[rel]?.xy ?? ' M');
		for (const sec of secs) {
			if (sec === 'conflict') {
				conflictRels.push(rel);
			} else if (sec === 'staged') {
				stagedRels.push(rel);
			} else if (sec === 'untracked') {
				untrackedRels.push(rel);
			} else {
				unstagedRels.push(rel);
			}
		}
	}
	return { conflictRels, stagedRels, unstagedRels, untrackedRels };
}

/** 当前提交动作文案 */
export function scmCommitActionLabel(t: TFunction, action: 'commit' | 'commitPush' | 'commitSync'): string {
	if (action === 'commitPush') {
		return t('scm.action.commitAndPush');
	}
	if (action === 'commitSync') {
		return t('scm.action.commitAndSync');
	}
	return t('scm.action.commitChanges');
}
