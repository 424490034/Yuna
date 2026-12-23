import { usePerfWatchdogDiagnostics } from '../../hooks/usePerfWatchdogDiagnostics';
import { PerfWatchdogView } from './SettingsDiagnosticsPerfView';

/** 性能看门狗诊断区块（容器：负责拉取快照并交给展示层） */
export function SettingsDiagnosticsPerfSection() {
	const { snapshot, loading, error, refresh } = usePerfWatchdogDiagnostics();
	return (
		<PerfWatchdogView
			snapshot={snapshot}
			loading={loading}
			error={error}
			onRefresh={() => void refresh()}
		/>
	);
}
