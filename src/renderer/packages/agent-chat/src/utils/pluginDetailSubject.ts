/**
 * pluginDetailSubject — 插件详情槽位 owner 载荷构造工具。
 *
 * 把宿主插件视图投影为官方详情槽位契约形态（PluginDetailOwnerProps：{ subject }），
 * 供 plugins.detail.actions / plugins.detail.badge / plugins.detail.section 出口消费。
 */
import type {
	PluginDetailOwnerProps,
	PluginDetailPackageRef,
	PluginDetailRowRef,
	PluginDetailSubject,
} from '../types/pluginDetailTypes';

/** 构造 bundle 引用所需的宿主插件字段 */
export interface PluginDetailSource {
	/** 插件清单包名 */
	pluginName: string;
	/** 已安装版本（无版本为空） */
	version: string | null;
	/** 是否启用 */
	enabled: boolean;
	/** bundle 声明的行（未知时为空） */
	rows?: PluginDetailRowRef[];
	/** 是否官方包（宿主默认非官方） */
	official?: boolean;
}

/**
 * 构造详情槽位的 bundle 引用
 *
 * @param source 宿主插件视图字段
 * @returns 官方 PluginPackageRef 同形对象
 */
export function buildPluginDetailPackageRef(source: PluginDetailSource): PluginDetailPackageRef {
	return {
		name: source.pluginName,
		...(source.version ? { version: source.version } : {}),
		installed: true,
		availability: 'profile',
		official: source.official === true,
		enabled: source.enabled,
		rows: source.rows ?? [],
	};
}

/**
 * 构造 bundle 详情主体
 *
 * @param source 宿主插件视图字段
 * @returns bundle 主体
 */
export function buildBundleDetailSubject(source: PluginDetailSource): PluginDetailSubject {
	return { kind: 'bundle', pkg: buildPluginDetailPackageRef(source) };
}

/**
 * 构造 row 详情主体（bundle 引用 + 单行引用）
 *
 * @param source 宿主插件视图字段
 * @param row 当前打开的行引用
 * @returns row 主体
 */
export function buildRowDetailSubject(source: PluginDetailSource, row: PluginDetailRowRef): PluginDetailSubject {
	return { kind: 'row', pkg: buildPluginDetailPackageRef(source), row };
}

/**
 * 构造 bundle 详情槽位 owner props
 *
 * @param source 宿主插件视图字段
 * @returns 详情槽位 owner props
 */
export function buildBundleDetailOwner(source: PluginDetailSource): PluginDetailOwnerProps {
	return { subject: buildBundleDetailSubject(source) };
}

/**
 * 构造 row 详情槽位 owner props
 *
 * @param source 宿主插件视图字段
 * @param row 当前打开的行引用
 * @returns 详情槽位 owner props
 */
export function buildRowDetailOwner(source: PluginDetailSource, row: PluginDetailRowRef): PluginDetailOwnerProps {
	return { subject: buildRowDetailSubject(source, row) };
}
