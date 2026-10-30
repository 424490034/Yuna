/**
 * useOpenClawBridge — 平台（openclaw）模型目录桥与账户表单状态。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	fetchOpenClawModelBridge,
	type OpenClawModelBridgeData,
} from '../openclawModelBridge';
import { useOpenClawAccounts } from '../../../hooks/useOpenClawAccounts';
import type { OpenClawFormSubmit } from '../OpenClawProviderForm';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { TFunction } from '../../../i18n';

/** hook 入参 */
export interface UseOpenClawBridgeProps {
	/** 平台提供商身份覆盖写入（key=ocp-<账户id>） */
	onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
	/** 平台提供商代理覆盖写入（key=ocp-<账户id>） */
	onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
	/** 当前默认模型 id（删除账户时清空指向其模型的默认选中） */
	defaultModel: string;
	/** 默认模型写回 */
	onPickDefaultModel: (id: string) => void;
	/** 翻译函数 */
	t: TFunction;
}

/** hook 返回：平台桥数据与账户表单状态/动作 */
export interface UseOpenClawBridgeResult {
	/** 平台已配置提供商/模型目录（只读展示分组） */
	openclawBridge: OpenClawModelBridgeData | null;
	/** 平台账户列表 */
	openclawAccountsList: ReturnType<typeof useOpenClawAccounts>['accounts'];
	/** 平台账户厂商列表 */
	openclawVendors: ReturnType<typeof useOpenClawAccounts>['vendors'];
	/** 平台默认账户 id */
	openclawDefaultAccountId: ReturnType<typeof useOpenClawAccounts>['defaultAccountId'];
	/** 平台表单是否打开 */
	openclawFormOpen: boolean;
	/** 编辑中的平台账户（null=新建模式） */
	editingOpenclawAccount: ReturnType<typeof useOpenClawAccounts>['accounts'][number] | null;
	/** 平台表单校验 */
	openclawValidateKey: ReturnType<typeof useOpenClawAccounts>['validateKey'];
	/** 打开平台提供商表单（新增模式） */
	openPlatformProviderForm: () => void;
	/** 编辑平台提供商（按账户 id 定位） */
	handleEditPlatformProvider: (accountKey: string) => void;
	/** 关闭平台表单 */
	closeOpenclawForm: () => void;
	/** 平台表单提交 */
	handleOpenclawFormSubmit: (payload: OpenClawFormSubmit) => Promise<void>;
	/** 删除平台提供商（确认后执行；默认模型指向其模型时一并清空） */
	handleDeletePlatformProvider: (accountKey: string) => void;
	/** 设为平台默认账户 */
	handleSetPlatformDefault: (accountKey: string) => void;
	/** 刷新平台只读分组 */
	refreshOpenclawBridge: () => Promise<void>;
}

/**
 * 平台（openclaw）模型目录桥与账户表单状态
 */
export function useOpenClawBridge(props: UseOpenClawBridgeProps): UseOpenClawBridgeResult {
	const { onChangeProviderIdentityOverride, onChangeProviderProxyOverride, defaultModel, onPickDefaultModel, t } = props;

	// info 平台（openclaw）已配置提供商/模型目录：只读展示分组，不参与本地持久化
	const [openclawBridge, setOpenclawBridge] = useState<OpenClawModelBridgeData | null>(null);
	// info 平台账户管理 hook（新增/编辑/删除/设默认，写入 openclaw.json 同一数据源）
	const {
		accounts: openclawAccountsList,
		vendors: openclawVendors,
		defaultAccountId: openclawDefaultAccountId,
		createAccount: openclawCreateAccount,
		updateAccount: openclawUpdateAccount,
		deleteAccount: openclawDeleteAccount,
		validateKey: openclawValidateKey,
		setDefaultAccount: openclawSetDefaultAccount,
	} = useOpenClawAccounts();
	// info 平台表单开关与编辑目标（accountKey 为账户 id，非 ocp- 前缀 id）
	const [openclawFormOpen, setOpenclawFormOpen] = useState(false);
	const [editingOpenclawAccountId, setEditingOpenclawAccountId] = useState<string | null>(null);
	// info 平台表单新建成功的账户 id 暂存（提交后按 ocp-<账户id> 写覆盖层；编辑分支走 payload.providerId）
	const resultAccountIdRef = useRef<string | null>(null);

	/** 编辑中的平台账户 */
	const editingOpenclawAccount = useMemo(
		() =>
			editingOpenclawAccountId
				? openclawAccountsList.find((account) => account.id === editingOpenclawAccountId) ?? null
				: null,
		[editingOpenclawAccountId, openclawAccountsList],
	);

	// info 挂载后拉取平台目录快照
	useEffect(() => {
		let cancelled = false;
		void fetchOpenClawModelBridge().then((data) => {
			if (!cancelled) {
				setOpenclawBridge(data);
			}
		});
		return () => {
			cancelled = true;
		};
	}, []);

	/** 刷新平台只读分组（账户增删改后同步目录视图） */
	const refreshOpenclawBridge = useCallback(() => {
		return fetchOpenClawModelBridge().then((data) => {
			if (data) {
				setOpenclawBridge(data);
			}
		});
	}, []);

	/** 打开平台提供商表单（新增模式） */
	const openPlatformProviderForm = useCallback(() => {
		setEditingOpenclawAccountId(null);
		setOpenclawFormOpen(true);
	}, []);

	/** 平台表单提交：创建/更新账户 + 覆盖层写入并刷新只读分组 */
	const handleOpenclawFormSubmit = useCallback(
		async (payload: OpenClawFormSubmit) => {
			if (payload.mode === 'create') {
				const result = await openclawCreateAccount(payload.account, payload.apiKey);
				if (!result.ok) {
					throw new Error(result.error || '创建失败');
				}
				resultAccountIdRef.current = result.accountId ?? null;
				// info 首个账户自动设为平台默认（与主应用模型页一致）
				if (!openclawDefaultAccountId && result.accountId) {
					await openclawSetDefaultAccount(result.accountId);
				}
			} else {
				const result = await openclawUpdateAccount(payload.providerId, payload.updates, payload.apiKey);
				if (!result.ok) {
					throw new Error(result.error || '更新失败');
				}
			}
			// info 覆盖层写入：新增用返回的 accountId，编辑用目标账户 id（键=ocp-<账户id>）
			const accountKey = payload.mode === 'update' ? payload.providerId : undefined;
			const createdKey =
				payload.mode === 'create' && resultAccountIdRef.current ? resultAccountIdRef.current : accountKey;
			if (createdKey) {
				onChangeProviderProxyOverride?.(`ocp-${createdKey}`, payload.proxyOverride ?? undefined);
				onChangeProviderIdentityOverride?.(`ocp-${createdKey}`, payload.identityOverride ?? undefined);
				resultAccountIdRef.current = null;
			}
			setOpenclawFormOpen(false);
			setEditingOpenclawAccountId(null);
			void refreshOpenclawBridge();
		},
		[
			openclawCreateAccount,
			openclawDefaultAccountId,
			openclawSetDefaultAccount,
			openclawUpdateAccount,
			refreshOpenclawBridge,
			onChangeProviderProxyOverride,
			onChangeProviderIdentityOverride,
		],
	);

	/** 关闭平台表单 */
	const closeOpenclawForm = useCallback(() => {
		setOpenclawFormOpen(false);
		setEditingOpenclawAccountId(null);
	}, []);

	/** 编辑平台提供商（按账户 id 定位） */
	const handleEditPlatformProvider = useCallback((accountKey: string) => {
		setEditingOpenclawAccountId(accountKey);
		setOpenclawFormOpen(true);
	}, []);

	/** 删除平台提供商（确认后执行并刷新分组；默认模型指向其模型时一并清空） */
	const handleDeletePlatformProvider = useCallback(
		(accountKey: string) => {
			if (!window.confirm(t('settings.openclawDeleteConfirm'))) {
				return;
			}
			// info 平台模型 id 形如 ocm-<账户id>-<请求名>，账户删除后默认模型不可再用
			if (defaultModel.startsWith(`ocm-${accountKey}-`)) {
				onPickDefaultModel('');
			}
			void openclawDeleteAccount(accountKey).then(() => refreshOpenclawBridge());
		},
		[openclawDeleteAccount, refreshOpenclawBridge, t, defaultModel, onPickDefaultModel],
	);

	/** 设为平台默认账户 */
	const handleSetPlatformDefault = useCallback(
		(accountKey: string) => {
			void openclawSetDefaultAccount(accountKey);
		},
		[openclawSetDefaultAccount],
	);

	return {
		openclawBridge,
		openclawAccountsList,
		openclawVendors,
		openclawDefaultAccountId,
		openclawFormOpen,
		editingOpenclawAccount,
		openclawValidateKey,
		openPlatformProviderForm,
		handleEditPlatformProvider,
		closeOpenclawForm,
		handleOpenclawFormSubmit,
		handleDeletePlatformProvider,
		handleSetPlatformDefault,
		refreshOpenclawBridge,
	};
}
