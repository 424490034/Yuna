export type PluginInstallScope = 'user' | 'project';

export type PluginMarketplaceSourceKind = 'github' | 'git' | 'url' | 'directory' | 'file' | 'unknown';

export type PluginSourceKind =
	| 'relative'
	| 'github'
	| 'git'
	| 'git-subdir'
	| 'url'
	| 'npm'
	| 'pip'
	| 'file'
	| 'directory'
	| 'unknown';

export type InstalledPluginView = {
	id: string;
	pluginName: string;
	displayName: string;
	marketplaceName: string | null;
	scope: PluginInstallScope;
	installDir: string;
	enabled: boolean;
	version: string | null;
  description: string | null;
  sourceKind: 'marketplace' | 'local';
  /** 组合激活失败原因（启用但未能进入运行时） */
  activationError?: string | null;
};

export type MarketplacePluginInstallView = {
	scope: PluginInstallScope;
	installDir: string;
	enabled: boolean;
	version: string | null;
};

export type MarketplacePluginView = {
	name: string;
	description: string | null;
	version: string | null;
	category: string | null;
	tags: string[];
	sourceKind: PluginSourceKind;
	installs: MarketplacePluginInstallView[];
};

export type MarketplaceView = {
	name: string;
	description: string | null;
	sourceKind: PluginMarketplaceSourceKind;
	sourceLabel: string;
	installLocation: string;
	manifestPath: string;
	pluginCount: number;
	isLocal: boolean;
	canRefresh: boolean;
	plugins: MarketplacePluginView[];
	error: string | null;
};

/** 插件目录大小写冲突（Windows 大小写不敏感文件系统） */
export type PluginDirCaseConflictView = {
	/** 归一化比较键 */
	key: string;
	/** 冲突双方原始目录名 */
	names: string[];
	/** 解决建议 i18n key */
	suggestionKey: string;
	/** 冲突所在插件根 */
	root: string;
	/** 安装域 */
	scope: PluginInstallScope;
};

export type PluginPanelState = {
	userPluginsRoot: string;
	defaultUserPluginsRoot: string;
	userPluginsRootCustomized: boolean;
	projectPluginsRoot: string | null;
	installed: InstalledPluginView[];
	marketplaces: MarketplaceView[];
	/** 目录大小写冲突（无冲突为空数组） */
	caseConflicts: PluginDirCaseConflictView[];
};
