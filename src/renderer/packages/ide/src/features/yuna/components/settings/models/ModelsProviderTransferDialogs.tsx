/**
 * 模型面板的导入、导出与复制弹层组合。
 */

import type { ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { UseModelProviderTransferResult } from './useModelProviderTransfer';
import { ModelProviderExportDialog } from './ModelProviderExportDialog';
import { ModelProviderImportDialog } from './ModelProviderImportDialog';
import { ModelProviderCopyDrawer } from './ModelProviderCopyDrawer';

/** 弹层组合入参 */
export interface ModelsProviderTransferDialogsProps {
	transfer: UseModelProviderTransferResult;
	providerCount: number;
	globalProviderIdentity: ProviderIdentitySettings;
	onPickFile: () => void;
}

/** 模型面板的导入、导出与复制弹层 */
export function ModelsProviderTransferDialogs(props: ModelsProviderTransferDialogsProps) {
	const { transfer, providerCount, globalProviderIdentity, onPickFile } = props;
	return (
		<>
			<ModelProviderExportDialog
				open={transfer.exportOpen}
				providerCount={providerCount}
				includesCredentials={transfer.includesCredentials}
				exporting={transfer.exporting}
				onChangeIncludesCredentials={transfer.setIncludesCredentials}
				onConfirm={() => void transfer.confirmExport()}
				onClose={transfer.closeExport}
			/>
			<ModelProviderImportDialog
				open={transfer.importOpen}
				preview={transfer.importPreview}
				selections={transfer.importSelections}
				error={transfer.importError}
				busy={transfer.importBusy}
				applying={transfer.importApplying}
				onSelect={transfer.setImportSelection}
				onApply={transfer.confirmImport}
				onClose={transfer.closeImport}
				onPickFile={onPickFile}
			/>
			{transfer.copyDraft ? (
				<ModelProviderCopyDrawer
					draft={transfer.copyDraft}
					globalProviderIdentity={globalProviderIdentity}
					onClose={transfer.closeCopy}
					onSave={transfer.saveCopy}
				/>
			) : null}
		</>
	);
}
