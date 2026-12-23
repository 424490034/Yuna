/**
 * 文件历史提交上下文菜单构造：动作全部通过外部回调派发。
 */

import type { TFunction } from '../../../../i18n/types';
import type { ScmMenuItem } from '../../ScmContextMenu';
import type { TimelineCommit } from './types';

/** 构造菜单所需上下文 */
export interface TimelineMenuContext {
	/** 翻译函数 */
	t: TFunction;
	/** 目标提交 */
	commit: TimelineCommit;
	/** 打开提交差异（提交级多文件差异浮层） */
	onOpenCommitDiff(hash: string): void;
	/** 与当前版本比较（HEAD） */
	onCompareWithHead(hash: string): void;
	/** 复制文本 */
	onCopy(text: string): void;
}

/** 构造指定提交的上下文菜单项 */
export function buildTimelineMenuItems(context: TimelineMenuContext): ScmMenuItem[] {
	const { t, commit } = context;
	return [
		{ key: 'openDiff', label: t('scm.timeline.openCommitDiff'), onClick: () => context.onOpenCommitDiff(commit.hash) },
		{ key: 'compareHead', label: t('scm.timeline.compareWithHead'), onClick: () => context.onCompareWithHead(commit.hash) },
		{ key: 'copyId', label: t('scm.copyCommitId'), separatorBefore: true, onClick: () => context.onCopy(commit.hash) },
		{ key: 'copyMessage', label: t('scm.copyCommitMessage'), onClick: () => context.onCopy(commit.subject) },
	];
}
