/**
 * usePlatformModelSync — 平台（OpenClaw）模型桥接落库同步。
 *
 * 挂载与收到 models 域变更信号时拉取平台桥接数据（providers/list + models/catalog），
 * 将平台提供商与模型条目幂等合并进 settings.models 域（本地条目保留、平台条目整替）：
 * - 对话框模型选择器（modelPickerItems）与发送链因此实时反映平台侧提供商/模型的增删改；
 * - 平台条目 id 以 ocm-/ocp- 前缀命名，与本地手动条目天然隔离（设置页按前缀识别只读）。
 * 桥接不可达时保持现状不写入（不误删已落库的平台条目）；
 * 磁盘快照与合并结果逐字节一致时跳过写入，阻断「落库 → 广播 → 再落库」回流。
 */
import { useEffect, useRef } from 'react';
import { fetchOpenClawModelBridge } from '../components/settings/openclawModelBridge';
import type { UserLlmProvider, UserModelEntry } from '../utils/modelCatalog';

/** 平台提供商稳定 id 前缀（与设置页桥接一致） */
const PLATFORM_PROVIDER_ID_PREFIX = 'ocp-';
/** 平台模型条目稳定 id 前缀（与设置页桥接一致） */
const PLATFORM_ENTRY_ID_PREFIX = 'ocm-';

/** hook 入参 */
interface UsePlatformModelSyncParams {
	/** 壳层 API（浏览器 mock 环境无 shell 时不启用同步） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 同步信号：models 域广播计数（初值 0 驱动挂载首次同步） */
	syncTick: number;
	/** 提供商域写回回调（更新本地 state + 延迟落盘） */
	onChangeModelProviders: (providers: UserLlmProvider[]) => void;
	/** 模型条目域写回回调（更新本地 state + 合并启用集） */
	onChangeModelEntries: (entries: UserModelEntry[]) => void;
	/** 模型域落定回调：每轮同步（含跳过写入）后以最终条目集通知（用于失效覆盖清理） */
	onModelsSettled?: (entries: UserModelEntry[]) => void;
}

/** 平台模型桥接落库同步 */
export function usePlatformModelSync(params: UsePlatformModelSyncParams): void {
	const { shell, syncTick, onChangeModelProviders, onChangeModelEntries, onModelsSettled } = params;
	// info 回调镜像：effect 仅依赖 shell 与信号，避免回调引用变化导致重跑
	const applyProvidersRef = useRef(onChangeModelProviders);
	applyProvidersRef.current = onChangeModelProviders;
	const applyEntriesRef = useRef(onChangeModelEntries);
	applyEntriesRef.current = onChangeModelEntries;
	const onSettledRef = useRef(onModelsSettled);
	onSettledRef.current = onModelsSettled;

	useEffect(() => {
		if (!shell) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const st = (await shell.invoke('settings:get')) as {
					models?: { providers?: UserLlmProvider[]; entries?: UserModelEntry[] };
				} | null;
				if (cancelled) {
					return;
				}
				const diskProviders = Array.isArray(st?.models?.providers) ? st.models.providers : [];
				const diskEntries = Array.isArray(st?.models?.entries) ? st.models.entries : [];
				const bridge = await fetchOpenClawModelBridge();
				if (cancelled) {
					return;
				}
				if (!bridge) {
					// info 平台不可达：不写库，仍以磁盘条目集通知（覆盖清理按现状口径）
					onSettledRef.current?.(diskEntries);
					return;
				}
				// info 本地条目保留（剥离平台旧副本），平台条目整替：桥接数据即平台域权威视图
				const localProviders = diskProviders.filter(
					(p) => !String(p?.id ?? '').startsWith(PLATFORM_PROVIDER_ID_PREFIX),
				);
				const localEntries = diskEntries.filter(
					(e) => !String(e?.id ?? '').startsWith(PLATFORM_ENTRY_ID_PREFIX),
				);
				const nextProviders = [...localProviders, ...bridge.providers];
				const nextEntries = [...localEntries, ...bridge.entries];
				// info 磁盘已与桥接一致（本地保留+平台整替后逐字节相同）：跳过写入，避免广播回流
				const diskSig = JSON.stringify([diskProviders, diskEntries]);
				const nextSig = JSON.stringify([nextProviders, nextEntries]);
				if (diskSig === nextSig) {
					onSettledRef.current?.(diskEntries);
					return;
				}
				applyProvidersRef.current(nextProviders);
				applyEntriesRef.current(nextEntries);
				onSettledRef.current?.(nextEntries);
			} catch {
				// info 设置读取失败：跳过本轮，等待下次信号
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell, syncTick]);
}
