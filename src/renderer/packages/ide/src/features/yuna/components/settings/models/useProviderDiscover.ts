/**
 * useProviderDiscover — 模型面板「发现模型」与「OAuth 登录」流程状态。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import {
	mergeDiscoveredProviderModels,
	type DiscoveredProviderModel,
	type OAuthProviderKind,
	type UserLlmProvider,
	type UserModelEntry,
} from '../../../utils/modelCatalog';
import type { TFunction } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';

/** 提供商模型发现状态 */
export type ProviderDiscoverState = {
	status: 'idle' | 'loading' | 'done';
	ok?: boolean;
	message?: string;
};

/** 发现结果确认弹窗状态 */
export type ProviderDiscoverModalState = {
	providerId: string;
	providerName: string;
	mergedEntries: UserModelEntry[];
	addedCount: number;
	totalDiscovered: number;
	duplicateCount: number;
};

/** OAuth 登录流程状态 */
export type ProviderOAuthLoginState = {
	status: 'idle' | 'loading' | 'done';
	provider?: OAuthProviderKind;
	ok?: boolean;
	message?: string;
};

/** 可发起 OAuth 登录的提供商集合 */
export const OAUTH_LOGIN_PROVIDERS: OAuthProviderKind[] = ['codex', 'claude', 'antigravity'];

/** OAuth 登录 UI 超时（毫秒） */
export const PROVIDER_OAUTH_LOGIN_UI_TIMEOUT_MS = 5 * 60_000;

/** 登录风险确认弹窗：确认返回 true，取消/关闭返回 false */
function confirmProviderLoginWarning(t: TFunction, warning: string): Promise<boolean> {
	return new Promise((resolve) => {
		Modal.confirm({
			title: t('settings.oauthLoginWarningTitle'),
			content: `${t('settings.oauthLoginWarningBody')} ${warning}`,
			okText: t('settings.oauthLoginWarningOk'),
			cancelText: t('common.cancel'),
			centered: true,
			getContainer: getYunaRootPopupContainer,
			onOk: () => resolve(true),
			onCancel: () => resolve(false),
		});
	});
}

/** hook 入参 */
export interface UseProviderDiscoverProps {
	/** 渲染进程 shell（null 时禁用发现/登录） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 本地提供商列表 */
	modelProviders: UserLlmProvider[];
	/** 模型条目列表 */
	modelEntries: UserModelEntry[];
	/** 当前默认模型 id */
	defaultModel: string;
	/** 提供商补丁（发现到 OAuth 信息时回写） */
	patchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	/** 提供商列表写回 */
	onChangeModelProviders: (providers: UserLlmProvider[]) => void;
	/** 模型条目写回 */
	onChangeModelEntries: (entries: UserModelEntry[]) => void;
	/** 默认模型写回 */
	onPickDefaultModel: (id: string) => void;
	/** 短暂 toast 提示（可选） */
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	/** 翻译函数 */
	t: TFunction;
}

/** hook 返回：发现与 OAuth 登录的全部状态与动作 */
export interface UseProviderDiscoverResult {
	/** 各提供商发现状态表 */
	providerDiscoverStateById: Record<string, ProviderDiscoverState>;
	/** 发现结果确认弹窗状态 */
	providerDiscoverModal: ProviderDiscoverModalState | null;
	/** 关闭确认弹窗 */
	dismissDiscoverModal: () => void;
	/** 确认导入发现的模型 */
	applyProviderDiscoverImport: () => void;
	/** 发起提供商模型发现 */
	discoverModelsForProvider: (provider: UserLlmProvider) => Promise<void>;
	/** OAuth 登录流程状态 */
	oauthLoginState: ProviderOAuthLoginState;
	/** 发起/取消 OAuth 登录 */
	runProviderOAuthLogin: (provider: OAuthProviderKind) => Promise<void>;
}

/**
 * 模型面板「发现模型」与「OAuth 登录」流程状态
 */
export function useProviderDiscover(props: UseProviderDiscoverProps): UseProviderDiscoverResult {
	const {
		shell,
		modelProviders,
		modelEntries,
		defaultModel,
		patchProvider,
		onChangeModelProviders,
		onChangeModelEntries,
		onPickDefaultModel,
		showTransientToast,
		t,
	} = props;

	const [providerDiscoverStateById, setProviderDiscoverStateById] = useState<Record<string, ProviderDiscoverState>>({});
	const [providerDiscoverModal, setProviderDiscoverModal] = useState<ProviderDiscoverModalState | null>(null);
	const [oauthLoginState, setOauthLoginState] = useState<ProviderOAuthLoginState>({ status: 'idle' });
	const oauthLoginRequestIdRef = useRef(0);
	const oauthLoginTimeoutRef = useRef<number | undefined>(undefined);

	/** 关闭确认弹窗 */
	const dismissDiscoverModal = useCallback(() => {
		setProviderDiscoverModal(null);
	}, []);

	/** 确认导入发现的模型 */
	const applyProviderDiscoverImport = useCallback(() => {
		if (!providerDiscoverModal) {
			return;
		}
		onChangeModelEntries(providerDiscoverModal.mergedEntries);
		setProviderDiscoverStateById((prev) => ({
			...prev,
			[providerDiscoverModal.providerId]: {
				status: 'done',
				ok: true,
				message:
					providerDiscoverModal.addedCount > 0
						? t('settings.discoverModelsImported', {
								addedCount: providerDiscoverModal.addedCount,
								totalCount: providerDiscoverModal.totalDiscovered,
							})
						: t('settings.searchProviderModelsNothingNew'),
			},
		}));
		setProviderDiscoverModal(null);
	}, [onChangeModelEntries, providerDiscoverModal, t]);

	/** 发起提供商模型发现 */
	const discoverModelsForProvider = useCallback(
		async (provider: UserLlmProvider) => {
			if (!shell) {
				setProviderDiscoverStateById((prev) => ({
					...prev,
					[provider.id]: { status: 'done', ok: false, message: t('settings.discoverModelsUnavailable') },
				}));
				return;
			}

			setProviderDiscoverStateById((prev) => ({
				...prev,
				[provider.id]: { status: 'loading' },
			}));

			try {
				const result = (await shell.invoke('settings:discoverProviderModels', provider)) as
					| {
							ok?: boolean;
							models?: {
								id?: string;
								displayName?: string;
								contextWindowTokens?: number;
								maxOutputTokens?: number;
								supportsVision?: boolean;
							}[];
							oauthAuth?: UserLlmProvider['oauthAuth'];
							message?: string;
					  }
					| undefined;
				if (result?.ok !== true) {
					setProviderDiscoverStateById((prev) => ({
						...prev,
						[provider.id]: {
							status: 'done',
							ok: false,
							message: result?.message?.trim() || t('settings.discoverModelsFailed'),
						},
					}));
					return;
				}

				const discoveredModels: DiscoveredProviderModel[] = (result.models ?? [])
					.filter((model) => typeof model?.id === 'string' && model.id.trim().length > 0)
					.map((model) => ({
						requestName: String(model.id).trim(),
						displayName: typeof model.displayName === 'string' ? model.displayName.trim() : undefined,
						contextWindowTokens: model.contextWindowTokens,
						maxOutputTokens: model.maxOutputTokens,
						supportsVision: model.supportsVision,
					}));
				if (result.oauthAuth) {
					patchProvider(provider.id, {
						oauthAuth: result.oauthAuth,
						apiKey: result.oauthAuth.accessToken,
					});
				}
				const merged = mergeDiscoveredProviderModels(modelEntries, provider.id, discoveredModels);
				setProviderDiscoverStateById((prev) => ({
					...prev,
					[provider.id]: {
						status: 'done',
						ok: true,
						message: undefined,
					},
				}));
				setProviderDiscoverModal({
					providerId: provider.id,
					providerName: (provider.displayName ?? '').trim() || t('settings.providerUntitled'),
					mergedEntries: merged.entries,
					addedCount: merged.addedCount,
					totalDiscovered: merged.totalDiscovered,
					duplicateCount: Math.max(0, merged.totalDiscovered - merged.addedCount),
				});
			} catch (error) {
				setProviderDiscoverStateById((prev) => ({
					...prev,
					[provider.id]: {
						status: 'done',
						ok: false,
						message: error instanceof Error ? error.message : String(error ?? t('settings.discoverModelsFailed')),
					},
				}));
			}
		},
		[modelEntries, patchProvider, shell, t],
	);

	/** 清理 OAuth 登录超时定时器 */
	const clearOAuthLoginTimeout = useCallback(() => {
		if (oauthLoginTimeoutRef.current !== undefined) {
			window.clearTimeout(oauthLoginTimeoutRef.current);
			oauthLoginTimeoutRef.current = undefined;
		}
	}, []);

	/** OAuth 提供商展示名 */
	const oauthProviderLabel = useCallback(
		(provider: OAuthProviderKind) => t(`settings.oauthLogin.${provider}`),
		[t],
	);

	/** 组装 OAuth 登录成功文案 */
	const formatOAuthLoginSuccess = useCallback(
		(provider: OAuthProviderKind, result: { accountId?: string; planType?: string; email?: string; projectId?: string; modelCount?: number }) => {
			const detail = result.email || result.accountId || result.projectId || '';
			const base = detail
				? t('settings.oauthLoginSuccessWithDetail', { provider: oauthProviderLabel(provider), detail })
				: t('settings.oauthLoginSuccess', { provider: oauthProviderLabel(provider) });
			return result.modelCount && result.modelCount > 1
				? `${base} ${t('settings.oauthLoginModelsImported', { count: String(result.modelCount) })}`
				: base;
		},
		[oauthProviderLabel, t],
	);

	/** 收束 OAuth 登录状态（必要时 toast） */
	const finishOAuthLogin = useCallback(
		(provider: OAuthProviderKind, ok: boolean, message: string, options?: { toast?: boolean }) => {
			const trimmed = message.trim();
			const shouldToast = Boolean(trimmed) && (options?.toast ?? !ok);
			if (shouldToast && showTransientToast) {
				showTransientToast(ok, trimmed, ok ? 4200 : 6500);
			}
			setOauthLoginState({
				status: 'done',
				provider,
				ok,
				message: ok || !showTransientToast || !shouldToast ? trimmed : undefined,
			});
		},
		[showTransientToast],
	);

	/** 发起/取消 OAuth 登录 */
	const runProviderOAuthLogin = useCallback(
		async (provider: OAuthProviderKind) => {
			const providerLabel = oauthProviderLabel(provider);
			if (!shell) {
				finishOAuthLogin(provider, false, t('settings.oauthLoginUnavailable', { provider: providerLabel }));
				return;
			}
			if (oauthLoginState.status === 'loading') {
				if (oauthLoginState.provider !== provider) {
					return;
				}
				oauthLoginRequestIdRef.current += 1;
				clearOAuthLoginTimeout();
				finishOAuthLogin(provider, false, t('settings.oauthLoginCancelled', { provider: providerLabel }));
				void shell.invoke('settings:cancelProviderOAuthLogin').catch(() => undefined);
				return;
			}
			const requestId = oauthLoginRequestIdRef.current + 1;
			oauthLoginRequestIdRef.current = requestId;
			clearOAuthLoginTimeout();
			setOauthLoginState({ status: 'loading', provider });
			oauthLoginTimeoutRef.current = window.setTimeout(() => {
				if (oauthLoginRequestIdRef.current !== requestId) {
					return;
				}
				oauthLoginRequestIdRef.current += 1;
				oauthLoginTimeoutRef.current = undefined;
				finishOAuthLogin(provider, false, t('settings.oauthLoginTimedOut', { provider: providerLabel }));
				void shell.invoke('settings:cancelProviderOAuthLogin').catch(() => undefined);
			}, PROVIDER_OAUTH_LOGIN_UI_TIMEOUT_MS);
			/** 登录结果（含策略拦截 code 与风险文案） */
			type OAuthLoginResult =
				| {
						ok?: boolean;
						providers?: UserLlmProvider[];
						entries?: UserModelEntry[];
						defaultModel?: string;
						accountId?: string;
						planType?: string;
						email?: string;
						projectId?: string;
						modelCount?: number;
						message?: string;
						error?: string;
						loginWarning?: string;
				  }
				| undefined;
			/** 发起登录（confirmed=true 表示已确认登录风险） */
			const invokeLogin = (confirmed: boolean): Promise<OAuthLoginResult> =>
				shell.invoke('settings:runProviderOAuthLogin', {
					provider,
					providers: modelProviders,
					entries: modelEntries,
					defaultModel,
					timeoutMs: PROVIDER_OAUTH_LOGIN_UI_TIMEOUT_MS + 5_000,
					...(confirmed ? { loginWarningConfirmed: true } : {}),
				}) as Promise<OAuthLoginResult>;
			try {
				let result = await invokeLogin(false);
				if (oauthLoginRequestIdRef.current !== requestId) {
					return;
				}
				// info 登录风险未确认：展示风险文案，确认后带标记重试；取消则不发起 OAuth
				if (
					result?.ok !== true &&
					result?.error === 'PROVIDER_LOGIN_WARNING_UNCONFIRMED'
				) {
					const accepted = await confirmProviderLoginWarning(
						t,
						result.loginWarning?.trim() || result.message?.trim() || '',
					);
					if (oauthLoginRequestIdRef.current !== requestId) {
						return;
					}
					if (!accepted) {
						clearOAuthLoginTimeout();
						finishOAuthLogin(
							provider,
							false,
							t('settings.oauthLoginCancelled', { provider: providerLabel }),
						);
						return;
					}
					result = await invokeLogin(true);
					if (oauthLoginRequestIdRef.current !== requestId) {
						return;
					}
				}
				clearOAuthLoginTimeout();
				if (result?.ok !== true || !Array.isArray(result.providers) || !Array.isArray(result.entries)) {
					finishOAuthLogin(provider, false, result?.message?.trim() || t('settings.oauthLoginFailed', { provider: providerLabel }));
					return;
				}
				onChangeModelProviders(result.providers);
				onChangeModelEntries(result.entries);
				if (!defaultModel && result.defaultModel) {
					void onPickDefaultModel(result.defaultModel);
				}
				finishOAuthLogin(provider, true, formatOAuthLoginSuccess(provider, result), { toast: false });
			} catch (error) {
				if (oauthLoginRequestIdRef.current !== requestId) {
					return;
				}
				clearOAuthLoginTimeout();
				finishOAuthLogin(
					provider,
					false,
					error instanceof Error ? error.message : String(error ?? t('settings.oauthLoginFailed', { provider: providerLabel })),
				);
			}
		},
		[
			clearOAuthLoginTimeout,
			defaultModel,
			finishOAuthLogin,
			formatOAuthLoginSuccess,
			modelEntries,
			modelProviders,
			oauthLoginState.provider,
			oauthLoginState.status,
			oauthProviderLabel,
			onChangeModelEntries,
			onChangeModelProviders,
			onPickDefaultModel,
			shell,
			t,
		],
	);

	// info 卸载时取消进行中的 OAuth 登录并清理定时器
	useEffect(() => {
		return () => {
			oauthLoginRequestIdRef.current += 1;
			if (oauthLoginTimeoutRef.current !== undefined) {
				window.clearTimeout(oauthLoginTimeoutRef.current);
				oauthLoginTimeoutRef.current = undefined;
			}
			void shell?.invoke('settings:cancelProviderOAuthLogin').catch(() => undefined);
		};
	}, [shell]);

	return {
		providerDiscoverStateById,
		providerDiscoverModal,
		dismissDiscoverModal,
		applyProviderDiscoverImport,
		discoverModelsForProvider,
		oauthLoginState,
		runProviderOAuthLogin,
	};
}
