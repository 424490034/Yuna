/**
 * extHostRegistrySync — 扩展宿主与主进程注册表的集合比对（纯函数，便于单测）。
 *
 * 面板安装/启停/卸载后需要让宿主内的扩展集合立刻跟上，免去重载 IDE：
 * 注册方向由宿主引导完成（幂等、跳过已注册），注销方向由本模块算出「应注销」的 id。
 */

/** 已安装扩展的最小形态（主进程注册表条目） */
export interface InstalledExtLike {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 是否启用 */
	enabled: boolean;
}

/**
 * 计算宿主内应存在的扩展 id（扩展总开关关闭时为空集；否则取已启用项）。
 * 禁用与卸载都表现为「不在目标集合内」，由调用方统一走注销。
 */
export function resolveDesiredHostIds(
	installed: readonly InstalledExtLike[],
	hostEnabled: boolean
): string[] {
	if (!hostEnabled) {
		return [];
	}
	return installed.filter((item) => item.enabled).map((item) => item.id);
}

/** 计算需要从宿主注销的扩展 id（宿主内已注册但不在目标集合内） */
export function resolveUnregisterIds(
	registered: readonly string[],
	desired: readonly string[]
): string[] {
	const wanted = new Set(desired);
	return registered.filter((id) => !wanted.has(id));
}
