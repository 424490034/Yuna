import { useCallback, useState } from 'react';
import { usePerfWatchdogRawSamples } from '../../apis/perfWatchdog';
import { usePerfWatchdogDiagnostics } from '../../hooks/usePerfWatchdogDiagnostics';
import { useI18n } from '../../i18n';
import {
	buildRawSamplesCsv,
	buildRawSamplesFilename,
	buildRawSamplesJson,
} from '../../utils/perfDiagnosticsFormat';
import { showStatusToast } from '../../utils/statusToastStore';
import { PerfWatchdogView } from './SettingsDiagnosticsPerfView';

/** 性能看门狗诊断区块（容器：负责拉取快照并交给展示层） */
export function SettingsDiagnosticsPerfSection() {
	const { snapshot, loading, error, refresh } = usePerfWatchdogDiagnostics();
	const [, requestRawSamples] = usePerfWatchdogRawSamples();
	const { t } = useI18n();
	/** 正在导出的格式（null 表示空闲） */
	const [exporting, setExporting] = useState<'json' | 'csv' | null>(null);

	/** 导出原始采样：请求有界窗口样本，前端转 JSON/CSV 并触发下载 */
	const handleExport = useCallback(
		async (format: 'json' | 'csv'): Promise<void> => {
			if (exporting !== null) {
				return;
			}
			setExporting(format);
			try {
				const response = await requestRawSamples();
				const result = response?.data;
				if (result?.status !== 'ok') {
					throw new Error(
						result?.status === 'error' ? result.message : '性能原始采样响应格式异常',
					);
				}
				const content =
					format === 'csv'
						? buildRawSamplesCsv(result.samples)
						: buildRawSamplesJson(result.samples);
				const blob = new Blob([content], {
					type:
						format === 'csv'
							? 'text/csv;charset=utf-8'
							: 'application/json;charset=utf-8',
				});
				const url = URL.createObjectURL(blob);
				const anchor = document.createElement('a');
				anchor.href = url;
				anchor.download = buildRawSamplesFilename(result.samples.capturedAt, format);
				anchor.click();
				URL.revokeObjectURL(url);
				showStatusToast({
					message: t('settings.diagnostics.perfExportDone', {
						fileName: anchor.download,
					}),
					tone: 'success',
				});
			} catch (exportError) {
				showStatusToast({
					message: t('settings.diagnostics.perfExportFailed', {
						message:
							exportError instanceof Error ? exportError.message : String(exportError),
					}),
					tone: 'error',
				});
			} finally {
				setExporting(null);
			}
		},
		[exporting, requestRawSamples, t],
	);

	return (
		<PerfWatchdogView
			snapshot={snapshot}
			loading={loading}
			error={error}
			onRefresh={() => void refresh()}
			exporting={exporting}
			onExport={(format) => void handleExport(format)}
		/>
	);
}
