/**
 * pluginSourceCore — 插件 source 字符串归一（纯逻辑，便于单测）。
 *
 * 约定：
 *   - `git:` 前缀表示 Git 源，去掉前缀后补齐 GitHub 简写协议；
 *   - 支持 `#ref` 与 `@ref` 两种引用写法；
 *   - 非 `git:` 输入不做任何改写。
 */

/** 归一后的 Git 源 */
export interface NormalizedGitSource {
	/** 克隆地址 */
	url: string;
	/** 分支 / 标签 */
	ref?: string;
}

/** 稳定的插件来源类型（面板徽标与安装元数据共用） */
export type NormalizedPluginSourceKind =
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

/** 已知插件来源类型集合（i18n key 白名单，未知类型统一回落 unknown） */
const KNOWN_PLUGIN_SOURCE_KINDS = new Set<string>([
	'relative',
	'github',
	'git',
	'git-subdir',
	'url',
	'npm',
	'pip',
	'file',
	'directory',
	'unknown',
]);

/** 已知市场来源类型集合（i18n key 白名单，未知类型统一回落 unknown） */
const KNOWN_MARKETPLACE_SOURCE_KINDS = new Set<string>(['github', 'git', 'url', 'directory', 'file']);

/**
 * 把任意插件 source 声明归一为稳定来源类型。
 * @param source 市场条目 source（字符串或对象）
 * @returns 稳定来源类型（无法识别返回 unknown）
 */
export function normalizePluginSourceKindValue(source: unknown): NormalizedPluginSourceKind {
	if (typeof source === 'string') {
		const trimmed = source.trim();
		if (/^https?:\/\//i.test(trimmed)) {
			return 'url';
		}
		if (/^git:(?!\/\/)/i.test(trimmed)) {
			return 'git';
		}
		if (/\.json$/i.test(trimmed)) {
			return 'file';
		}
		return 'relative';
	}
	if (!source || typeof source !== 'object' || Array.isArray(source)) {
		return 'unknown';
	}
	const kind = String((source as { source?: unknown }).source ?? '').trim();
	switch (kind) {
		case 'github':
		case 'git':
		case 'git-subdir':
		case 'url':
		case 'npm':
		case 'pip':
		case 'file':
		case 'directory':
			return kind;
		default:
			return 'unknown';
	}
}

/**
 * 插件来源类型 → i18n key（未知类型回落 unknown，避免渲染缺失文案）。
 * @param kind 来源类型
 * @returns 稳定的 i18n key
 */
export function pluginSourceKindI18nKey(kind: unknown): string {
	const normalized = typeof kind === 'string' && KNOWN_PLUGIN_SOURCE_KINDS.has(kind) ? kind : 'unknown';
	return `settings.plugins.pluginSourceKind.${normalized}`;
}

/**
 * 市场来源类型 → i18n key（未知类型回落 unknown，避免渲染缺失文案）。
 * @param kind 来源类型
 * @returns 稳定的 i18n key
 */
export function marketplaceSourceKindI18nKey(kind: unknown): string {
	const normalized = typeof kind === 'string' && KNOWN_MARKETPLACE_SOURCE_KINDS.has(kind) ? kind : 'unknown';
	return `settings.plugins.sourceKind.${normalized}`;
}

/** 判断字符串是否为 git: 前缀源 */
export function isGitPrefixedSource(source: string): boolean {
	// info `git://` 是协议本身，不需要按简写归一
	return /^git:(?!\/\/)/i.test(source.trim());
}

/** 拆分 #ref 或 @ref（@ref 只在最后一个路径段之后出现时视为引用） */
function splitSourceRef(spec: string): { spec: string; ref?: string } {
	const hashIndex = spec.indexOf('#');
	if (hashIndex >= 0) {
		// 引用片段
		const ref = spec.slice(hashIndex + 1).trim();
		return { spec: spec.slice(0, hashIndex), ...(ref ? { ref } : {}) };
	}
	// 最后一个 @ 的位置
	const atIndex = spec.lastIndexOf('@');
	// 最后一个路径分隔符的位置
	const separatorIndex = Math.max(spec.lastIndexOf('/'), spec.lastIndexOf(':'));
	if (atIndex > separatorIndex && atIndex < spec.length - 1) {
		// 引用片段
		const ref = spec.slice(atIndex + 1).trim();
		return { spec: spec.slice(0, atIndex), ...(ref ? { ref } : {}) };
	}
	return { spec };
}

/** 把主机简写补齐为 HTTPS 地址（github.com/owner/repo → https://github.com/owner/repo） */
function normalizeHostShorthand(spec: string): string {
	if (/^git@/i.test(spec) || /^[a-z][a-z0-9+.-]*:\/\//i.test(spec)) {
		return spec;
	}
	if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(spec)) {
		return `https://${spec}`;
	}
	return spec;
}

/**
 * 归一 `git:` 前缀源。
 * @param source 原始 source 字符串
 * @returns 归一结果；非 git: 前缀返回 null
 */
export function normalizeGitPrefixedSource(source: string): NormalizedGitSource | null {
	const trimmed = source.trim();
	if (!isGitPrefixedSource(trimmed)) {
		return null;
	}
	// 去掉 `git:` 后的地址部分
	const address = trimmed.slice(4).trim();
	if (!address) {
		return null;
	}
	const split = splitSourceRef(address);
	return {
		url: normalizeHostShorthand(split.spec),
		...(split.ref ? { ref: split.ref } : {}),
	};
}
