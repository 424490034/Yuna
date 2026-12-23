/**
 * 模型面板工具条：搜索框 + OAuth 登录按钮 + 平台账户表单。
 */

import type { OAuthProviderKind } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type {
	ProviderPoliciesSettings,
	ProviderPolicySetting,
} from '../../../types/providerPolicyTypes';
import { useCallback } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { OpenClawProviderForm } from '../OpenClawProviderForm';
import { OAUTH_LOGIN_PROVIDERS, type ProviderOAuthLoginState } from './useProviderDiscover';
import { OAuthProviderMark, IconSearch, IconImport, IconExport } from './modelsPanel.icons';
import type { useOpenClawBridge } from './useOpenClawBridge';

/** 平台账户表单状态与动作（取自 useOpenClawBridge 的子集） */
type OpenClawBridge = Pick<
	ReturnType<typeof useOpenClawBridge>,
	| 'openclawAccountsList'
	| 'openclawVendors'
	| 'openclawFormOpen'
	| 'editingOpenclawAccount'
	| 'openclawValidateKey'
	| 'closeOpenclawForm'
	| 'handleOpenclawFormSubmit'
>;

interface ModelsToolbarProps {
	/** 搜索关键字 */
	search: string;
	/** 搜索关键字变更 */
	onChangeSearch: (next: string) => void;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** OAuth 登录流程状态 */
	oauthLoginState: ProviderOAuthLoginState;
	/** 发起/取消 OAuth 登录 */
	onRunOAuthLogin: (provider: OAuthProviderKind) => void;
	/** 平台提供商代理覆盖层（表单回显） */
	providerProxyOverrides?: Record<string, ProviderProxyOverride>;
	/** 平台提供商身份覆盖层（表单回显） */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** provider 级策略（编辑表单回显停用原因 / 登录风险） */
	providerPolicies?: ProviderPoliciesSettings;
	/** provider 级策略变更 */
	onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
	/** 打开平台提供商表单 */
	onOpenPlatformProviderForm: () => void;
	/** 平台账户桥状态与动作 */
	openclawBridge: OpenClawBridge;
	/** 打开导入文件选择 */
	onImport: () => void;
	/** 打开导出选项 */
	onExport: () => void;
	/** 导入文件选择进行中 */
	importDisabled?: boolean;
	/** 导出进行中 */
	exportDisabled?: boolean;
}

/**
 * 模型面板工具条：搜索 + OAuth 登录 + 平台账户表单
 */
export function ModelsToolbar(props: ModelsToolbarProps) {
	const {
		search,
		onChangeSearch,
		shell,
		oauthLoginState,
		onRunOAuthLogin,
		providerProxyOverrides,
		providerIdentityOverrides,
		providerPolicies,
		onChangeProviderPolicies,
		onOpenPlatformProviderForm,
		openclawBridge,
		onImport,
		onExport,
		importDisabled,
		exportDisabled,
	} = props;
	const { t } = useI18n();

	/** 编辑表单策略变更：清洗字段并按账户键合并回策略层 */
	const handleEditingPolicyChange = useCallback(
		(next: ProviderPolicySetting) => {
			const editing = openclawBridge.editingOpenclawAccount;
			if (!editing?.id || !onChangeProviderPolicies) {
				return;
			}
			const disabledReason = next.disabledReason?.trim() ?? '';
			const loginWarning = next.loginWarning?.trim() ?? '';
			const merged: ProviderPoliciesSettings = { ...(providerPolicies ?? {}) };
			const policyKey = editing.id;
			if (disabledReason || loginWarning) {
				merged[policyKey] = { disabledReason, loginWarning };
			} else {
				delete merged[policyKey];
			}
			onChangeProviderPolicies(merged);
		},
		[openclawBridge.editingOpenclawAccount, providerPolicies, onChangeProviderPolicies],
	);

	/** 编辑态当前账户（策略回显 / 代理身份覆盖回显取键用） */
	const editingOpenclawAccount = openclawBridge.editingOpenclawAccount;
	/** 编辑态当前策略值 */
	const editingPolicy = editingOpenclawAccount?.id ? providerPolicies?.[editingOpenclawAccount.id] : undefined;

	return (
		<>
			<div className="ref-settings-models-toolbar">
				<div className="ref-settings-models-primary-row">
					<div className="ref-settings-models-search-wrap ref-settings-models-search-wrap--compact">
						<IconSearch className="ref-settings-models-search-ico" />
						<input
							className="ref-settings-models-search"
							placeholder={t('settings.modelSearchPlaceholder')}
							value={search}
							onChange={(e) => onChangeSearch(e.target.value)}
						/>
					</div>
					<button type="button" className="ref-settings-add-model ref-settings-model-action-btn" onClick={onOpenPlatformProviderForm}>
						{t('settings.openclawFormAddProvider')}
					</button>
					<div className="ref-settings-models-transfer-actions">
						<button
							type="button"
							className="ref-settings-models-icon-btn"
							onClick={onImport}
							disabled={importDisabled}
							title={t('settings.providerTransfer.import')}
							aria-label={t('settings.providerTransfer.import')}
						>
							<IconImport />
						</button>
						<button
							type="button"
							className="ref-settings-models-icon-btn"
							onClick={onExport}
							disabled={exportDisabled}
							title={t('settings.providerTransfer.export')}
							aria-label={t('settings.providerTransfer.export')}
						>
							<IconExport />
						</button>
					</div>
				</div>
				<div className="ref-settings-models-actions">
					{OAUTH_LOGIN_PROVIDERS.map((provider) => {
						const isLoading = oauthLoginState.status === 'loading' && oauthLoginState.provider === provider;
						const anotherLoading = oauthLoginState.status === 'loading' && oauthLoginState.provider !== provider;
						return (
							<button
								key={provider}
								type="button"
								className={`ref-settings-add-model ref-settings-oauth-login-btn ref-settings-oauth-login-btn--${provider} ${
									isLoading ? 'is-loading' : ''
								}`}
								onClick={() => onRunOAuthLogin(provider)}
								disabled={!shell || anotherLoading}
								aria-busy={isLoading}
							>
								<OAuthProviderMark provider={provider} />
								<span>{isLoading ? t('settings.oauthLoginCancel') : t(`settings.oauthLogin.${provider}`)}</span>
							</button>
						);
					})}
				</div>
			</div>
			{oauthLoginState.status === 'done' && oauthLoginState.message ? (
				<p
					className={`ref-settings-field-hint ref-settings-oauth-login-message${
						oauthLoginState.ok === false ? ' ref-settings-a-status-error' : ''
					}`}
				>
					{oauthLoginState.message}
				</p>
			) : null}

			<SettingsOverlayDrawer
				open={openclawBridge.openclawFormOpen}
				onClose={openclawBridge.closeOpenclawForm}
				title={
					openclawBridge.editingOpenclawAccount
						? t('settings.openclawFormEdit')
						: t('settings.openclawFormAdd')
				}
				width={560}
				rootClassName="ref-openclaw-provider-drawer"
			>
				<OpenClawProviderForm
					vendors={openclawBridge.openclawVendors}
					editing={openclawBridge.editingOpenclawAccount}
					onSubmit={openclawBridge.handleOpenclawFormSubmit}
					onValidate={openclawBridge.openclawValidateKey}
					initialProxyOverride={editingOpenclawAccount ? providerProxyOverrides?.[`ocp-${editingOpenclawAccount.id}`] : undefined}
					initialIdentityOverride={editingOpenclawAccount ? providerIdentityOverrides?.[`ocp-${editingOpenclawAccount.id}`] : undefined}
					policy={editingPolicy}
					onPolicyChange={handleEditingPolicyChange}
					shell={shell}
					onCancel={openclawBridge.closeOpenclawForm}
				/>
			</SettingsOverlayDrawer>
		</>
	);
}
