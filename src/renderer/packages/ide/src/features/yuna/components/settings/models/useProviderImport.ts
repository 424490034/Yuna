/**
 * 模型提供商导入状态：预览、逐项动作与应用写回。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderPoliciesSettings } from '../../../../../../../agent-chat/src/types/providerPolicyTypes';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import type { ModelProviderBackupFileV1 } from '../../../utils/modelProviderBackupFormat';
import {
	applyModelProviderImport,
	createModelProviderImportPreview,
	type ModelProviderImportAction,
	type ModelProviderImportPreviewItem,
	type ModelProviderImportResult,
} from '../../../utils/modelProviderBackupApply';
import { pickModelProviderBackupFile } from './modelProviderTransferFiles';

/** 导入 hook 入参 */
export interface UseProviderImportOptions {
	localProviders: readonly UserLlmProvider[];
	localModels: readonly UserModelEntry[];
	defaultModel: string;
	providerPolicies?: ProviderPoliciesSettings;
	applyImportResult: (result: ModelProviderImportResult) => void;
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
	t: TFunction;
}

/** 导入 hook 返回 */
export interface UseProviderImportResult {
	importOpen: boolean;
	importBusy: boolean;
	importApplying: boolean;
	importError: string | null;
	importPreview: readonly ModelProviderImportPreviewItem[];
	importSelections: Readonly<Record<string, ModelProviderImportAction>>;
	pickImportFile: () => Promise<void>;
	setImportSelection: (sourceId: string, action: ModelProviderImportAction) => void;
	confirmImport: () => void;
	closeImport: () => void;
}

/** 导入状态与动作 */
export function useProviderImport(options: UseProviderImportOptions): UseProviderImportResult {
	const {
		localProviders,
		localModels,
		defaultModel,
		providerPolicies = {},
		applyImportResult,
		showTransientToast,
		t,
	} = options;
	const [importOpen, setImportOpen] = useState(false);
	const [importBusy, setImportBusy] = useState(false);
	const [importApplying, setImportApplying] = useState(false);
	const [importError, setImportError] = useState<string | null>(null);
	const [importBackup, setImportBackup] = useState<ModelProviderBackupFileV1 | null>(null);
	const [importSelections, setImportSelections] = useState<Record<string, ModelProviderImportAction>>({});
	/** 防止文件选择与导入应用并发触发 */
	const fileBusyRef = useRef(false);
	const applyBusyRef = useRef(false);

	/** 当前导入上下文，供预览与应用复用 */
	const importContext = useMemo(
		() => ({ localProviders, localEntries: localModels, defaultModel, policies: providerPolicies }),
		[localProviders, localModels, defaultModel, providerPolicies],
	);

	/** 由文件与当前本地配置实时计算导入预览 */
	const importPreview = useMemo<readonly ModelProviderImportPreviewItem[]>(
		() => (importBackup ? createModelProviderImportPreview(importBackup, importContext) : []),
		[importBackup, importContext],
	);

	/** 清空预览、错误与动作选择 */
	const resetImport = useCallback(() => {
		setImportBackup(null);
		setImportError(null);
		setImportSelections({});
	}, []);

	/** 选择并校验备份文件，成功或失败都打开预览弹窗 */
	const pickImportFile = useCallback(async () => {
		if (fileBusyRef.current) {
			return;
		}
		fileBusyRef.current = true;
		setImportBusy(true);
		try {
			const result = await pickModelProviderBackupFile(t);
			if (result.status === 'canceled') {
				return;
			}
			resetImport();
			if (result.status === 'ok') {
				setImportBackup(result.backup);
			} else {
				setImportError(result.message);
			}
			setImportOpen(true);
		} finally {
			fileBusyRef.current = false;
			setImportBusy(false);
		}
	}, [resetImport, t]);

	/** 关闭导入弹窗，不产生配置写入 */
	const closeImport = useCallback(() => {
		if (importBusy || importApplying) {
			return;
		}
		setImportOpen(false);
		resetImport();
	}, [importApplying, importBusy, resetImport]);

	/** 记录单个提供商的导入动作 */
	const setImportSelection = useCallback((sourceId: string, action: ModelProviderImportAction) => {
		setImportSelections((previous) => ({ ...previous, [sourceId]: action }));
	}, []);

	/** 应用当前预览选择并写回设置；全部跳过时不改配置 */
	const confirmImport = useCallback(() => {
		if (!importBackup || applyBusyRef.current) {
			return;
		}
		applyBusyRef.current = true;
		setImportApplying(true);
		try {
			const result = applyModelProviderImport(importBackup, importSelections, importContext);
			if (!result.hasChanges) {
				showTransientToast?.(true, t('settings.providerTransfer.importSkippedAll'));
			} else {
				applyImportResult(result);
				showTransientToast?.(
					true,
					result.credentialsNeededCount > 0
						? t('settings.providerTransfer.importDoneCredentials', {
								added: result.addedCount,
								overwritten: result.overwrittenCount,
								skipped: result.skippedCount,
								credentials: result.credentialsNeededCount,
							})
						: t('settings.providerTransfer.importDone', {
								added: result.addedCount,
								overwritten: result.overwrittenCount,
								skipped: result.skippedCount,
							}),
				);
			}
			setImportOpen(false);
			resetImport();
		} finally {
			applyBusyRef.current = false;
			setImportApplying(false);
		}
	}, [applyImportResult, importBackup, importContext, importSelections, resetImport, showTransientToast, t]);

	return {
		importOpen,
		importBusy,
		importApplying,
		importError,
		importPreview,
		importSelections,
		pickImportFile,
		setImportSelection,
		confirmImport,
		closeImport,
	};
}
