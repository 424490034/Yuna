/**
 * 模型条目编辑抽屉：显示名 / 请求名 / 高级参数。
 * 编辑态沿用原 onPatchEntry 逐键落盘；新建态先在本地草稿校验请求名再落库。
 */

import { useCallback, useEffect, useState } from 'react';
import { Button } from 'antd';
import {
	DEFAULT_MODEL_MAX_OUTPUT_TOKENS,
	createEmptyUserModel,
	type UserModelEntry,
} from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { ModelsModelAdvancedFields } from './ModelsModelAdvancedFields';

/** 模型条目编辑抽屉入参 */
export interface ModelsModelEditDrawerProps {
	/** 是否打开 */
	open: boolean;
	/** 所属提供商 id */
	providerId: string;
	/** 所属提供商展示名 */
	providerName: string;
	/** 编辑目标（null=新建） */
	entry: UserModelEntry | null;
	/** 关闭抽屉 */
	onClose: () => void;
	/** 模型条目补丁（编辑态逐键落盘） */
	onPatchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
	/** 新建模型入库（携带已校验字段） */
	onAddModelToProvider: (providerId: string, initial?: Partial<UserModelEntry>) => void;
}

/**
 * 模型条目编辑抽屉
 */
export function ModelsModelEditDrawer(props: ModelsModelEditDrawerProps) {
	const { open, providerId, providerName, entry, onClose, onPatchEntry, onAddModelToProvider } = props;
	const { t } = useI18n();
	/** 新建态草稿条目 */
	const [draft, setDraft] = useState<UserModelEntry>(() => createEmptyUserModel(providerId));
	/** 请求名缺失标记 */
	const [requestNameMissing, setRequestNameMissing] = useState(false);

	// info 打开新建模式时重置草稿与校验状态
	useEffect(() => {
		if (!open || entry) {
			return;
		}
		setDraft(createEmptyUserModel(providerId));
		setRequestNameMissing(false);
	}, [open, entry, providerId]);

	/** 当前展示条目（编辑目标优先） */
	const effective = entry ?? draft;
	/** 温度模式（仅 custom 视为自定义） */
	const temperatureMode = effective.temperatureMode === 'custom' ? 'custom' : 'auto';
	/** 最大输出 tokens（回填缺省值） */
	const maxOutputTokens = effective.maxOutputTokens ?? DEFAULT_MODEL_MAX_OUTPUT_TOKENS;

	/** 字段变更：编辑态走原补丁，新建态写入本地草稿 */
	const handlePatchEntry = useCallback(
		(id: string, patch: Partial<UserModelEntry>) => {
			if (entry) {
				onPatchEntry(entry.id, patch);
				return;
			}
			setRequestNameMissing(false);
			setDraft((prev) => ({ ...prev, ...patch, id }));
		},
		[entry, onPatchEntry],
	);

	/** 提交新建模型（请求名必填） */
	const handleCreate = useCallback(() => {
		/** 去空白后的请求名 */
		const requestName = draft.requestName.trim();
		if (!requestName) {
			setRequestNameMissing(true);
			return;
		}
		/** 显示名缺省回退请求名 */
		const displayName = draft.displayName.trim() || requestName;
		onAddModelToProvider(providerId, { ...draft, requestName, displayName });
		onClose();
	}, [draft, onAddModelToProvider, onClose, providerId]);

	/** 抽屉标题（编辑态展示模型名，新建态展示新建入口） */
	const title = entry
		? `${(entry.displayName ?? '').trim() || entry.requestName.trim() || providerName} · ${t('settings.openclawEditBtn')}`
		: `${providerName} · ${t('settings.addModelToProvider')}`;

	/** 新建态底部操作区 */
	const footer = entry ? undefined : (
		<div className="ref-settings-ocp-actions">
			<Button autoInsertSpace={false} onClick={onClose}>
				{t('common.cancel')}
			</Button>
			<Button type="primary" autoInsertSpace={false} disabled={!draft.requestName.trim()} onClick={handleCreate}>
				{t('common.save')}
			</Button>
		</div>
	);

	return (
		<SettingsOverlayDrawer
			open={open}
			onClose={onClose}
			title={title}
			width={520}
			rootClassName="ref-models-model-drawer"
			footer={footer}
		>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.displayName')}</span>
				<input
					value={effective.displayName}
					onChange={(event) => handlePatchEntry(effective.id, { displayName: event.target.value })}
					placeholder={t('settings.displayNamePh')}
					autoComplete="off"
				/>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.requestName')}</span>
				<input
					value={effective.requestName}
					onChange={(event) => handlePatchEntry(effective.id, { requestName: event.target.value })}
					placeholder={t('settings.requestNamePh')}
					autoComplete="off"
				/>
				{requestNameMissing ? (
					<p className="ref-settings-field-hint ref-settings-ocp-error">
						{t('settings.openclawFormModelRequired')}
					</p>
				) : null}
			</label>
			<ModelsModelAdvancedFields
				entry={effective}
				temperatureMode={temperatureMode}
				maxOutputTokens={maxOutputTokens}
				onPatchEntry={handlePatchEntry}
			/>
		</SettingsOverlayDrawer>
	);
}
