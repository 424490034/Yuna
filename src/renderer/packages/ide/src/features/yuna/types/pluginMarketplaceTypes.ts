export type PluginInstallScope = 'user' | 'project';

export type PluginMarketplaceSourceKind = 'github' | 'git' | 'url' | 'directory' | 'file';

export type PluginSourceKind =
	| 'relative'
	| 'github'
	| 'git'
	| 'git-subdir'
	| 'url'
	| 'npm'
	| 'pip'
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
	/** dsh 插件贡献信任状态（代码级贡献须显式信任后进入 DSH 运行态） */
	dshPluginsTrusted: boolean;
	/** 清单是否声明 dsh 插件贡献（据此展示信任开关） */
	dshPluginsDeclared: boolean;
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

export type PluginPanelState = {
	userPluginsRoot: string;
	defaultUserPluginsRoot: string;
	userPluginsRootCustomized: boolean;
	projectPluginsRoot: string | null;
	installed: InstalledPluginView[];
	marketplaces: MarketplaceView[];
};
