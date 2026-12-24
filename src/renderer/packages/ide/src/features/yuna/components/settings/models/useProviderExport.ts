/**
 * 模型提供商导出状态：选项弹窗、全量快照构造与文件保存。
 */

import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderPoliciesSettings } from '../../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import {
	createModelProviderBackup,
	type ModelProviderBackupContext,
} from '../../../utils/modelProviderBackupFormat';
import { saveModelProviderBackupFile } from './modelProviderTransferFiles';

/** 导出 hook 入参 */
export interface UseProviderExportOptions {
	localProviders: readonly UserLlmProvider[];
	localModels: readonly UserModelEntry[];
	platformProviders: readonly UserLlmProvider[];
	platformModels: readonly UserModelEntry[];
	platformIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	platformProxyOverrides?: Record<string, ProviderProxyOverride>;
	providerPolicies?: ProviderPoliciesSettings;
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	t: TFunction;
}

/** 导出 hook 返回 */
export interface UseProviderExportResult {
	exportOpen: boolean;
	openExport: () => void;
	closeExport: () => void;
	includesCredentials: boolean;
	setIncludesCredentials: (value: boolean) => void;
	exporting: boolean;
	confirmExport: () => Promise<void>;
}

/** 导出状态与动作 */
export function useProviderExport(options: UseProviderExportOptions): UseProviderExportResult {
	const {
		localProviders,
		localModels,
		platformProviders,
		platformModels,
		platformIdentityOverrides,
		platformProxyOverrides,
		providerPolicies = {},
		showTransientToast,
		t,
	} = options;
	const [exportOpen, setExportOpen] = useState(false);
	const [includesCredentials, setIncludesCredentials] = useState(false);
	const [exporting, setExporting] = useState(false);
	/** 防止同一导出动作并发触发 */
	const exportBusyRef = useRef(false);

	/** 打开导出选项（默认不写凭据） */
	const openExport = useCallback(() => {
		setIncludesCredentials(false);
		setExportOpen(true);
	}, []);

	/** 关闭导出选项；导出进行中不关闭 */
	const closeExport = useCallback(() => {
		if (!exportBusyRef.current) {
			setExportOpen(false);
		}
	}, []);

	/** 确认导出：构造当前全部提供商快照并交给保存框 */
	const confirmExport = useCallback(async () => {
		if (exportBusyRef.current) {
			return;
		}
		exportBusyRef.current = true;
		setExporting(true);
		try {
			const context: ModelProviderBackupContext = {
				localProviders,
				localModels,
				localPolicies: providerPolicies,
				platformProviders,
				platformModels,
				platformIdentityOverrides,
				platformProxyOverrides,
				platformPolicies: providerPolicies,
			};
			const backup = createModelProviderBackup(context, {
				includesCredentials,
				exportedAt: new Date().toISOString(),
			});
			const result = await saveModelProviderBackupFile(backup, t);
			if (result.status === 'saved') {
				setExportOpen(false);
				showTransientToast?.(
					true,
					t('settings.providerTransfer.exportDone', { count: backup.providers.length }),
				);
			} else if (result.status === 'error') {
				showTransientToast?.(false, result.message);
			}
		} finally {
			exportBusyRef.current = false;
			setExporting(false);
		}
	}, [
		includesCredentials,
		localModels,
		localProviders,
		platformIdentityOverrides,
		platformModels,
		platformProviders,
		platformProxyOverrides,
		providerPolicies,
		showTransientToast,
		t,
	]);

	return { exportOpen, openExport, closeExport, includesCredentials, setIncludesCredentials, exporting, confirmExport };
}
