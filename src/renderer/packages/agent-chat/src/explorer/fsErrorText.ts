/**
 * fsErrorText — 资源管理器 fs 错误码到本地化文案的映射（纯函数）。
 *
 * 供写操作集与拖拽投递共用，保证同一错误码在各入口呈现一致文案。
 */

import type { TFunction } from '../i18n';
import type { ExplorerPasteResult } from './types';

/** 错误文案语境（影响源缺失/未完成计数的措辞） */
export type ExplorerFsErrorContext = 'paste' | 'move' | 'delete' | 'generic';

/** 粘贴/移动方向标识（决定未完成计数文案） */
export type ExplorerPasteKind = 'copy' | 'move';

/**
 * fs 错误码 → 本地化文案（未知错误回落调用方兜底文案，不直出裸错误码）。
 * @param t 翻译函数
 * @param code 主进程错误码
 * @param fallbackKey 未知错误的兜底文案键
 * @param context 文案语境
 */
export function translateFsError(
	t: TFunction,
	code: string | undefined,
	fallbackKey: string,
	context: ExplorerFsErrorContext,
): string {
	switch (code) {
		case 'path-readonly':
			return t('explorer.errTargetReadonly');
		case 'source-readonly':
			return t('explorer.errSourceReadonly');
		case 'not found':
		case 'not-found':
		case 'ENOENT':
			return context === 'paste' || context === 'move'
				? t('explorer.pasteSourceMissing')
				: t('explorer.errPathMissing');
		case 'destination exists':
			return t('explorer.errNameConflict');
		case 'name-conflict':
			return t('explorer.errNameConflict');
		default:
			return t(fallbackKey);
	}
}

/**
 * 粘贴/移动失败文案：只读、源缺失、同名冲突分别给出专用提示，其余按未完成计数。
 * @param t 翻译函数
 * @param kind 复制或移动
 * @param result 结构化粘贴结果
 */
export function describePasteFailure(
	t: TFunction,
	kind: ExplorerPasteKind,
	result: ExplorerPasteResult,
): string {
	/** 未完成计数文案键 */
	const countKey = kind === 'move' ? 'explorer.moveFailedCount' : 'explorer.pasteFailedCount';
	switch (result.errorCode) {
		case 'path-readonly':
			return t('explorer.errTargetReadonly');
		case 'source-readonly':
			return t('explorer.errSourceReadonly');
		case 'not found':
		case 'not-found':
		case 'ENOENT':
			return t('explorer.pasteSourceMissing');
		case 'destination exists':
		case 'name-conflict':
			return t('explorer.errNameConflict');
		default:
			return result.failed.length > 0
				? t(countKey, { count: result.failed.length })
				: t(kind === 'move' ? 'explorer.errMove' : 'explorer.errPaste');
	}
}
