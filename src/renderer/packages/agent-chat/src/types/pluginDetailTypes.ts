/**
 * pluginDetailTypes — 插件详情槽位 owner 契约（与官方 plugin-manager 详情面同形）。
 *
 * 详情类槽位（plugins.detail.actions / plugins.detail.badge / plugins.detail.section）
 * 统一收到 owner props `{ subject }`，由插件按主体类型与标识决定是否渲染。
 */

/** 详情页 bundle 内的一行 */
export interface PluginDetailRowRef {
	/** 行 id */
	rowId: string;
	/** 行模块名 */
	moduleName: string;
	/** 行是否启用 */
	enabled: boolean;
}

/** 详情页 bundle 引用（插件贡献据其判断是否渲染） */
export interface PluginDetailPackageRef {
	/** 包名 */
	name: string;
	/** 已安装版本（宿主未知时省略） */
	version?: string;
	/** 是否已安装 */
	installed: boolean;
	/** 可读位置（profile 表示已安装依赖，missing 表示缺失） */
	availability: 'installation' | 'profile' | 'missing';
	/** 是否官方包 */
	official: boolean;
	/** 是否启用 */
	enabled: boolean;
	/** bundle 声明的行 */
	rows: PluginDetailRowRef[];
}

/** 详情页主体：bundle、bundle 内的一行，或官方插件条目 */
export type PluginDetailSubject =
	| { kind: 'bundle'; pkg: PluginDetailPackageRef }
	| { kind: 'row'; pkg: PluginDetailPackageRef; row: PluginDetailRowRef }
	| { kind: 'item'; id: string };

/** 详情槽位 owner props */
export interface PluginDetailOwnerProps {
	/** 当前详情页主体 */
	subject: PluginDetailSubject;
}
