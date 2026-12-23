/**
 * ExplorerImportDialogs — 导入类确认弹窗（同名覆盖确认、系统剪贴板文件导入确认）。
 * 仅负责弹窗渲染与清单展示，导入链路与只读门禁由树层闭包承担。
 */

import { useMemo } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import { summarizeClipboardImport } from '../clipboardImportSummary';

/** 系统剪贴板导入目标目录说明 */
const ImportDestLine = styled.p`
	margin: 0 0 6px;
	color: var(--void-fg-3);
	font-size: var(--void-font-size-sm, 12px);
`;

/** 文件名清单（限高滚动） */
const ImportNameList = styled.ul`
	max-height: 180px;
	margin: 4px 0 0;
	padding-left: 18px;
	overflow-y: auto;
	color: var(--void-fg-2);
	font-size: var(--void-font-size-sm, 12px);
`;

/** 文件名条目（单行省略） */
const ImportNameItem = styled.li`
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 导入溢出提示 */
const ImportOverflowLine = styled.p`
	margin: 4px 0 0;
	color: var(--void-fg-3);
	font-size: var(--void-font-size-sm, 12px);
`;

/** 待确认的同名覆盖导入（外部拖入冲突清单） */
export type ExplorerOverwritePending = {
	/** 冲突条目名 */
	names: string[];
	/** 目标目录展示名 */
	destLabel: string;
	/** 放行回调 */
	resolve: (ok: boolean) => void;
};

/** 待确认的系统剪贴板文件导入（内部剪贴板为空时 Ctrl+V 触发） */
export type ExplorerClipboardImportPending = {
	/** 目标目录相对路径 */
	destRel: string;
	/** 目标根键 */
	rootKey: string;
	/** 待导入绝对路径 */
	paths: string[];
};

/** 同名覆盖确认弹窗 props */
export type ExplorerOverwriteDialogProps = {
	/** 待确认状态（null 不渲染） */
	pending: ExplorerOverwritePending | null;
	/** 覆盖导入执行中（确认按钮 loading） */
	overwriting: boolean;
	/** 确认覆盖 */
	onConfirm: () => void;
	/** 取消覆盖 */
	onCancel: () => void;
};

/** 系统剪贴板导入确认弹窗 props */
export type ExplorerClipboardImportDialogProps = {
	/** 待确认状态（null 不渲染） */
	pending: ExplorerClipboardImportPending | null;
	/** 导入进行中（确认按钮 loading） */
	importing: boolean;
	/** 确认导入 */
	onConfirm: () => void;
	/** 取消导入 */
	onCancel: () => void;
};

/**
 * 同名覆盖确认弹窗。
 * @param p 待确认状态、执行态与回调
 */
export function ExplorerOverwriteDialog(p: ExplorerOverwriteDialogProps) {
	const { t } = useI18n();
	const pending = p.pending;
	if (!pending) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={t('explorer.overwriteTitle')}
			okText={t('explorer.overwriteConfirm')}
			cancelText={t('common.cancel')}
			confirmLoading={p.overwriting}
			okButtonProps={{ danger: true, disabled: p.overwriting }}
			cancelButtonProps={{ disabled: p.overwriting }}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>{t('explorer.overwriteMain', { dest: pending.destLabel, count: pending.names.length })}</p>
			<p>{t('explorer.overwriteWarning')}</p>
			<ImportNameList>
				{pending.names.map((name, index) => (
					<ImportNameItem key={`${name}:${index}`}>{name}</ImportNameItem>
				))}
			</ImportNameList>
		</EditorThemeModal>
	);
}

/**
 * 系统剪贴板导入确认弹窗。
 * @param p 待确认状态、执行态与回调
 */
export function ExplorerClipboardImportDialog(p: ExplorerClipboardImportDialogProps) {
	const { t } = useI18n();
	/** 待确认导入目标与路径 */
	const pending = p.pending;
	/** 导入确认清单（文件名限条展示 + 目标相对目录） */
	const summary = useMemo(
		() => (pending ? summarizeClipboardImport(pending.paths, pending.destRel) : null),
		[pending],
	);
	if (!pending) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={t('explorer.importClipboardTitle')}
			okText={t('common.confirm')}
			cancelText={t('common.cancel')}
			confirmLoading={p.importing}
			okButtonProps={{ disabled: p.importing }}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>{t('explorer.confirmImportClipboardFiles', { count: pending.paths.length })}</p>
			{summary ? (
				<>
					<ImportDestLine>
						{t('explorer.confirmImportClipboardDest', { dest: summary.destRel || '/' })}
					</ImportDestLine>
					<ImportNameList>
						{summary.names.map((name, index) => (
							<ImportNameItem key={`${name}:${index}`}>{name}</ImportNameItem>
						))}
					</ImportNameList>
					{summary.overflowCount > 0 ? (
						<ImportOverflowLine>
							{t('explorer.confirmImportClipboardOverflow', { count: summary.overflowCount })}
						</ImportOverflowLine>
					) : null}
				</>
			) : null}
		</EditorThemeModal>
	);
}
