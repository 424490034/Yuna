/**
 * extConfigurationRuntime — 扩展配置值 → vscode 用户配置的接线（P6-2）。
 *
 * 落盘单一事实源是 IDE 设置快照（主进程 `editor.extensions.configuration`，见 extHostSettings）；
 * 扩展侧 `workspace.getConfiguration()` 读的是 vscode 用户配置，故需要把持久化值投影过去：
 * - 宿主初始化前：`initUserConfiguration(json)`（服务就绪前写入用户配置文件）
 * - 运行期修改：`updateUserConfiguration(json)`（服务就绪后更新）
 *
 * 投影是「整份覆盖」：快照即权威，避免增量合并产生两份状态。
 */
import { getExtensionConfiguration } from './extensionsClient';
import type { ExtConfigurationValues } from './extensionsClient';

/** 扩展配置值标量类型（与 extensionsClient 的 JSON 值口径一致） */
export type ExtConfigurationScalar = boolean | string | number | null | ExtConfigurationScalar[] | { [key: string]: ExtConfigurationScalar };

/**
 * 把「extId → 配置键 → 值」拍平为 vscode 用户配置的 `key → value` 形态。
 * 键冲突（不同扩展声明同名键）时后者覆盖前者：与 vscode 单一用户配置文件的语义一致。
 */
export function flattenExtensionConfiguration(
	values: ExtConfigurationValues
): Record<string, ExtConfigurationScalar> {
	const flat: Record<string, ExtConfigurationScalar> = {};
	for (const perExtension of Object.values(values)) {
		for (const [key, value] of Object.entries(perExtension)) {
			flat[key] = value;
		}
	}
	return flat;
}

/** 读取已保存配置并序列化为 vscode 用户配置 JSON（无任何值时返回空对象 JSON） */
export async function readUserConfigurationJson(): Promise<string> {
	try {
		return JSON.stringify(flattenExtensionConfiguration(await getExtensionConfiguration()));
	} catch (error) {
		// info 读取失败不阻断宿主初始化：回落空配置（扩展读默认值），并如实记录
		console.warn('[ext-host] 读取扩展配置失败，回落空用户配置:', error);
		return '{}';
	}
}

/** 把已保存配置投影到 vscode 用户配置（服务就绪后调用；失败记录并抛给宿主窗口重试/诊断） */
export async function applyExtensionConfigurationToHost(values: ExtConfigurationValues): Promise<void> {
	const flat = flattenExtensionConfiguration(values);
	try {
		// info 动态导入：vscode 配置服务要求宿主已引导，静态导入会把加载时机提前到模块求值期
		const { updateUserConfiguration } = await import('@codingame/monaco-vscode-configuration-service-override');
		await updateUserConfiguration(JSON.stringify(flat));
	} catch (error) {
		console.warn('[ext-host] 扩展配置投影到宿主失败:', error);
		throw error instanceof Error ? error : new Error(String(error));
	}
}
