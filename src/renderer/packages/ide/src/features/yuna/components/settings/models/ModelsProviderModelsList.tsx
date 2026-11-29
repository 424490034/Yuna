/**
 * 提供商卡片模型列表：模型摘要行 + 编辑/删除操作 + 编辑抽屉。
 */

import { useCallback, useMemo, useState } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import type { ProviderDiscoverState } from './useProviderDiscover';
import { ModelsModelEditDrawer } from './ModelsModelEditDrawer';
import { ModelsModelRow } from './ModelsModelRow';

interface ModelsProviderModelsListProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 提供商下可见模型条目 */
	subModels: UserModelEntry[];
	/** 是否平台托管（只读） */
	isPlatformManaged: boolean;
	/** 当前默认模型 id */
	defaultModel: string;
	/** 模型发现状态 */
	discoverState?: ProviderDiscoverState;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 平台账户 key（有值时「添加模型」打开平台表单） */
	platformAccountKey: string | null;
	/** 发起模型发现 */
	onDiscover: (provider: UserLlmProvider) => void;
	/** 打开平台表单（添加模型分流） */
	onEditPlatformProvider: (accountKey: string) => void;
	/** 追加模型条目（可携带新建抽屉已填字段） */
	onAddModelToProvider: (providerId: string, initial?: Partial<UserModelEntry>) => void;
	/** 删除提供商 */
	onRemoveProvider: (pid: string) => void;
	/** 补丁模型条目 */
	onPatchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
	/** 删除模型条目 */
	onRemoveEntry: (id: string) => void;
	/** 设为默认模型 */
	onPickDefaultModel: (id: string) => void;
}

/**
 * 提供商卡片模型列表
 */
export function ModelsProviderModelsList(props: ModelsProviderModelsListProps) {
	const {
		provider,
		subModels,
		isPlatformManaged,
		defaultModel,
		discoverState,
		shell,
		platformAccountKey,
		onDiscover,
		onEditPlatformProvider,
		onAddModelToProvider,
		onRemoveProvider,
		onPatchEntry,
		onRemoveEntry,
		onPickDefaultModel,
	} = props;
	const { t } = useI18n();
	/** 编辑中的模型 id（null=未打开） */
	const [editingModelId, setEditingModelId] = useState<string | null>(null);
	/** 是否打开新建模型抽屉 */
	const [createOpen, setCreateOpen] = useState(false);

	/** 编辑目标模型（随列表过滤可能为空） */
	const editingModel = useMemo(
		() => (editingModelId ? subModels.find((model) => model.id === editingModelId) ?? null : null),
		[editingModelId, subModels],
	);

	/** 提供商展示名 */
	const providerName = useMemo(
		() => (provider.displayName ?? '').trim() || t('settings.providerUntitled'),
		[provider.displayName, t],
	);

	/** 抽屉是否打开 */
	const drawerOpen = editingModel !== null || createOpen;

	/** 关闭编辑抽屉并清空目标 */
	const closeEditDrawer = useCallback(() => {
		setEditingModelId(null);
		setCreateOpen(false);
	}, []);

	/** 打开新建模型抽屉 */
	const openCreateDrawer = useCallback(() => {
		setEditingModelId(null);
		setCreateOpen(true);
	}, []);

	/** 打开模型编辑抽屉 */
	const openEditDrawer = useCallback((modelId: string) => {
		setCreateOpen(false);
		setEditingModelId(modelId);
	}, []);

	/** 添加模型：平台提供商走平台表单，本地提供商走新建抽屉 */
	const handleAddModel = useCallback(() => {
		if (platformAccountKey) {
			onEditPlatformProvider(platformAccountKey);
			return;
		}
		openCreateDrawer();
	}, [onEditPlatformProvider, openCreateDrawer, platformAccountKey]);

	/** 删除模型前确认 */
	const confirmRemoveModel = useCallback(
		(model: UserModelEntry) => {
			/** 模型展示名（空值回退请求名） */
			const modelName = (model.displayName ?? '').trim() || model.requestName.trim();
			settingsOverlayConfirm({
				title: t('settings.removeModel'),
				content: modelName,
				danger: true,
				okText: t('common.delete'),
				cancelText: t('common.cancel'),
				onOk: () => onRemoveEntry(model.id),
			});
		},
		[onRemoveEntry, t],
	);

	/** 删除提供商前确认（连带其下所有模型） */
	const confirmRemoveProvider = useCallback(() => {
		settingsOverlayConfirm({
			title: t('settings.removeProvider'),
			content: t('settings.modelsProviderLead'),
			danger: true,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			onOk: () => onRemoveProvider(provider.id),
		});
	}, [onRemoveProvider, provider.id, t]);

	return (
		<>
			<div className="ref-settings-provider-models-head">
				<h3 className="ref-settings-provider-models-title">{t('settings.modelsInProvider')}</h3>
				<div className="ref-settings-provider-models-actions">
					{/* info 平台（openclaw）提供商模型由平台目录承载，不提供本地发现入口 */}
					{!isPlatformManaged &&
					(provider.paradigm === 'openai-compatible' || provider.oauthAuth?.provider === 'claude' || provider.oauthAuth?.provider === 'antigravity') ? (
						<button
							type="button"
							className="ref-settings-add-model ref-settings-add-model--small ref-settings-provider-search-btn"
							onClick={() => onDiscover(provider)}
							disabled={!shell || discoverState?.status === 'loading'}
						>
							{discoverState?.status === 'loading'
								? t('settings.searchProviderModelsRunning')
								: t('settings.searchProviderModels')}
						</button>
					) : null}
					<button
						type="button"
						className="ref-settings-add-model ref-settings-add-model--small"
						onClick={handleAddModel}
					>
						{t('settings.addModelToProvider')}
					</button>
					{!isPlatformManaged ? (
						<button
							type="button"
							className="ref-settings-remove-model"
							onClick={confirmRemoveProvider}
							title={t('settings.removeProvider')}
						>
							{t('settings.removeProvider')}
						</button>
					) : null}
				</div>
			</div>
			{discoverState?.status === 'done' && discoverState.message ? (
				<p
					className={`ref-settings-field-hint ref-settings-provider-models-status${
						discoverState.ok === false ? ' ref-settings-a-status-error' : ''
					}`}
				>
					{discoverState.message}
				</p>
			) : null}

			<ul className="ref-settings-provider-model-list">
				{subModels.map((m) => (
					<ModelsModelRow
						key={m.id}
						model={m}
						isPlatformModel={isPlatformManaged}
						isDefault={defaultModel === m.id}
						onPickDefaultModel={onPickDefaultModel}
						onEdit={openEditDrawer}
						onRemove={confirmRemoveModel}
					/>
				))}
			</ul>

			<ModelsModelEditDrawer
				open={drawerOpen}
				providerId={provider.id}
				providerName={providerName}
				entry={editingModel}
				onClose={closeEditDrawer}
				onPatchEntry={onPatchEntry}
				onAddModelToProvider={onAddModelToProvider}
			/>
		</>
	);
}
