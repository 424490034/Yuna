/**
 * 提供商卡片模型列表：模型条目编辑 + 高级参数 + 操作按钮行。
 */

import { DEFAULT_MODEL_MAX_OUTPUT_TOKENS, type UserLlmProvider, type UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import type { ProviderDiscoverState } from './useProviderDiscover';
import { ModelsModelAdvancedFields } from './ModelsModelAdvancedFields';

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
	/** 追加空模型条目 */
	onAddModelToProvider: (providerId: string) => void;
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
					{platformAccountKey ? (
						<button
							type="button"
							className="ref-settings-add-model ref-settings-add-model--small"
							onClick={() => onEditPlatformProvider(platformAccountKey)}
						>
							{t('settings.addModelToProvider')}
						</button>
					) : (
						<button
							type="button"
							className="ref-settings-add-model ref-settings-add-model--small"
							onClick={() => onAddModelToProvider(provider.id)}
						>
							{t('settings.addModelToProvider')}
						</button>
					)}
					{!isPlatformManaged ? (
						<button
							type="button"
							className="ref-settings-remove-model"
							onClick={() => onRemoveProvider(provider.id)}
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
				{subModels.map((m) => {
					const maxOut = m.maxOutputTokens ?? DEFAULT_MODEL_MAX_OUTPUT_TOKENS;
					const temperatureMode = m.temperatureMode === 'custom' ? 'custom' : 'auto';
					// info 平台（openclaw）模型条目：只读展示，仅允许"设为默认"
					const isPlatformModel = isPlatformManaged;
					return (
						<li
							key={m.id}
							data-model-id={m.id}
							className="ref-settings-user-model-card ref-settings-user-model-card--v2 ref-settings-user-model-card--nested"
						>
							<div className="ref-settings-model-v2-head">
								<label className="ref-settings-field ref-settings-field--compact ref-settings-model-v2-name">
									<span>{t('settings.displayName')}</span>
									<input
										value={m.displayName}
										onChange={(e) => onPatchEntry(m.id, { displayName: e.target.value })}
										placeholder={t('settings.displayNamePh')}
										disabled={isPlatformModel}
									/>
								</label>
								<div className="ref-settings-model-v2-actions">
									{/* info 平台模型保留「平台」徽标，同时开放「设为默认」（IDE 全局默认模型可用平台模型） */}
									{isPlatformModel ? (
										<span className="ref-settings-default-pill">{t('settings.platformModelBadge')}</span>
									) : null}
									{defaultModel === m.id ? (
										<span className="ref-settings-default-pill">{t('settings.defaultChat')}</span>
									) : (
										<button type="button" className="ref-settings-set-default" onClick={() => onPickDefaultModel(m.id)}>
											{t('settings.setDefault')}
										</button>
									)}
									{!isPlatformModel ? (
										<button
											type="button"
											className="ref-settings-remove-model"
											onClick={() => onRemoveEntry(m.id)}
											title={t('settings.removeModel')}
										>
											{t('settings.removeModel')}
										</button>
									) : null}
								</div>
							</div>
							<div className="ref-settings-model-v2-grid ref-settings-model-v2-grid--single">
								<label className="ref-settings-field ref-settings-field--compact">
									<span>{t('settings.requestName')}</span>
									<input
										value={m.requestName}
										onChange={(e) => onPatchEntry(m.id, { requestName: e.target.value })}
										placeholder={t('settings.requestNamePh')}
										disabled={isPlatformModel}
									/>
								</label>
							</div>
							<details className="ref-settings-model-advanced">
								<summary className="ref-settings-model-advanced-summary">{t('settings.modelAdvanced')}</summary>
								<ModelsModelAdvancedFields
									entry={m}
									temperatureMode={temperatureMode}
									maxOutputTokens={maxOut}
									onPatchEntry={onPatchEntry}
								/>
							</details>
						</li>
					);
				})}
			</ul>
		</>
	);
}
