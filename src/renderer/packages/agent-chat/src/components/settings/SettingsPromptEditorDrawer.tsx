/**
 * SettingsPromptEditorDrawer — 提示词覆盖正文编辑抽屉。
 * 承载正文 textarea、覆盖开关、恢复默认与保存；保存成功后关闭并由调用方刷新目录。
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, Input, Switch } from 'antd';
import { useI18n } from '../../i18n';
import { SettingsOverlayDrawer, settingsOverlayConfirm } from './SettingsOverlayShells';
import type { PromptCatalogItem } from './SettingsPromptPanel';

/** 覆盖文本单条上限（与主进程 PROMPT_OVERRIDE_MAX_CHARS 一致） */
const PROMPT_OVERRIDE_MAX_CHARS = 32 * 1024;

/** 抽屉入参 */
export interface SettingsPromptEditorDrawerProps {
	/** 是否打开 */
	open: boolean;
	/** 当前条目 */
	item: PromptCatalogItem | null;
	/** 保存中 */
	saving: boolean;
	/** 保存覆盖（返回是否成功） */
	onSave: (key: string, text: string) => Promise<boolean>;
	/** 清除覆盖（恢复默认） */
	onClear: (key: string) => Promise<void>;
	/** 关闭抽屉 */
	onClose: () => void;
}

/** 提示词覆盖编辑抽屉 */
export function SettingsPromptEditorDrawer({
	open,
	item,
	saving,
	onSave,
	onClear,
	onClose,
}: SettingsPromptEditorDrawerProps) {
	const { t } = useI18n();
	/** 编辑草稿（null 表示沿用覆盖/默认文本） */
	const [draftText, setDraftText] = useState<string | null>(null);
	/** 草稿是否被修改 */
	const [draftDirty, setDraftDirty] = useState(false);

	/** 生效文本（覆盖优先，否则内置默认） */
	const effectiveText = item ? item.override?.text ?? item.defaultText : '';

	// info 打开或切换条目时重置草稿为当前覆盖文本
	useEffect(() => {
		if (!open || !item) {
			return;
		}
		setDraftText(item.override?.text ?? item.defaultText);
		setDraftDirty(false);
	}, [open, item]);

	/** 关闭抽屉（丢弃草稿） */
	const handleClose = useCallback(() => {
		if (saving) {
			return;
		}
		onClose();
	}, [saving, onClose]);

	/** 保存覆盖（成功后关闭抽屉） */
	const handleSave = useCallback(async () => {
		if (!item || item.readonly || !draftText || !draftDirty) {
			return;
		}
		if (draftText.trim().length === 0 || draftText.length > PROMPT_OVERRIDE_MAX_CHARS) {
			return;
		}
		const ok = await onSave(item.key, draftText);
		if (ok) {
			setDraftDirty(false);
			onClose();
		}
	}, [item, draftText, draftDirty, onSave, onClose]);

	/** 恢复默认（统一确认框二次确认后清除覆盖） */
	const handleRestore = useCallback(() => {
		if (!item) {
			return;
		}
		settingsOverlayConfirm({
			title: t('settings.prompt.clearConfirmTitle'),
			content: t('settings.prompt.clearConfirmDesc', { version: item.version }),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: async () => {
				await onClear(item.key);
				onClose();
			},
		});
	}, [item, onClear, onClose, t]);

	/** 覆盖开关：开启仅启用草稿，关闭立即清除覆盖 */
	const handleSwitch = useCallback(
		async (on: boolean) => {
			if (!item) {
				return;
			}
			if (on) {
				setDraftText(effectiveText || item.defaultText);
				setDraftDirty(true);
				return;
			}
			await onClear(item.key);
			setDraftText(item.defaultText);
			setDraftDirty(false);
		},
		[item, effectiveText, onClear],
	);

	return (
		<SettingsOverlayDrawer
			open={open}
			title={`${item?.title ?? t('settings.prompt.listAria')} · ${t('common.edit')}`}
			width={720}
			onClose={handleClose}
		>
			{item ? (
				<>
					<div className="ref-prompt-detail-head">
						<span className="ref-prompt-detail-key">{item.key}</span>
						<span className="ref-prompt-detail-version">v{item.version}</span>
						{item.override ? (
							<span className="ref-prompt-tag ref-prompt-tag--overridden">
								{t('settings.prompt.tagOverridden')}
							</span>
						) : (
							<span className="ref-prompt-tag">{t('settings.prompt.tagBuiltin')}</span>
						)}
					</div>
					{item.description ? <p className="ref-prompt-detail-desc">{item.description}</p> : null}
					{item.override?.stale ? (
						<div className="ref-prompt-stale" role="alert">
							{t('settings.prompt.staleNotice', {
								base: item.override.baseVersion,
								current: item.version,
							})}
						</div>
					) : null}
					{item.readonly ? (
						<Input.TextArea value={effectiveText} disabled rows={16} />
					) : (
						<Input.TextArea
							value={draftText ?? effectiveText}
							onChange={(event) => {
								setDraftText(event.target.value);
								setDraftDirty(event.target.value !== (item.override?.text ?? item.defaultText));
							}}
							rows={16}
						/>
					)}
					{draftText && draftText.length > PROMPT_OVERRIDE_MAX_CHARS ? (
						<div className="ref-prompt-limit" role="alert">
							{t('settings.prompt.tooLarge', { max: PROMPT_OVERRIDE_MAX_CHARS })}
						</div>
					) : null}
					{item.readonly ? null : (
						<div className="ref-prompt-actions">
							<span className="ref-prompt-switch-label">{t('settings.prompt.overrideSwitch')}</span>
							<Switch
								checked={draftDirty || !!item.override}
								disabled={saving}
								onChange={(on) => void handleSwitch(on)}
							/>
							<Button className="ref-prompt-btn" disabled={saving || !item.override} onClick={handleRestore}>
								{t('settings.prompt.restoreDefault')}
							</Button>
							<span className="ref-prompt-actions-spacer" aria-hidden />
							<Button
								type="primary"
								disabled={
									!draftDirty ||
									!draftText ||
									draftText.trim().length === 0 ||
									draftText.length > PROMPT_OVERRIDE_MAX_CHARS
								}
								loading={saving}
								onClick={() => void handleSave()}
							>
								{t('settings.prompt.save')}
							</Button>
						</div>
					)}
				</>
			) : null}
		</SettingsOverlayDrawer>
	);
}
