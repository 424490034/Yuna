/**
 * marketSourceBadge — 市场卡片来源徽标解析（纯函数，无副作用）。
 *
 * 仅依据市场条目真实字段推导安装来源：优先读取显式 source/sourceKind/installSource，
 * 缺省时从 npmLink/repository/path/url 等既有字段保守识别；未知来源一律返回 null，
 * 不猜测、不伪造，交由调用方隐藏徽标。
 */
import type { TFunction } from '../../../i18n';

/** 卡片可展示的来源类别 */
export type MarketSourceKind = 'npm' | 'git' | 'local' | 'url';

/** 来源徽标展示数据 */
export interface MarketSourceBadgeView {
	/** 来源类别 */
	kind: MarketSourceKind;
	/** 徽标文字 */
	label: string;
	/** 悬浮提示（原生 title） */
	title: string;
	/** 无障碍标签 */
	ariaLabel: string;
}

/** 来源解析输入（市场条目真实字段子集，未知字段忽略） */
export interface MarketSourceInput {
	/** 显式来源类型 */
	source?: unknown;
	/** 显式来源分类 */
	sourceKind?: unknown;
	/** 兼容宿主安装来源字段 */
	installSource?: unknown;
	/** npm 包链接 */
	npmLink?: unknown;
	/** 代码仓库地址 */
	repository?: unknown;
	/** 通用 URL */
	url?: unknown;
	/** 本地路径 */
	path?: unknown;
	/** 兼容本地路径字段 */
	localPath?: unknown;
}

/** 来源别名字典：仅收录可确定归类的真实取值 */
const SOURCE_KIND_ALIASES: Readonly<Record<string, MarketSourceKind>> = {
	npm: 'npm',
	npx: 'npm',
	registry: 'npm',
	npmjs: 'npm',
	git: 'git',
	github: 'git',
	gitlab: 'git',
	'git-subdir': 'git',
	repository: 'git',
	repo: 'git',
	local: 'local',
	directory: 'local',
	dir: 'local',
	file: 'local',
	path: 'local',
	relative: 'local',
	url: 'url',
	http: 'url',
	https: 'url',
	link: 'url',
	remote: 'url',
};

/** 读取非空字符串（去首尾空白） */
function readText(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

/** 解析来源类别：显式字段未知时返回 null，不退回推断，避免硬猜 */
export function resolveMarketSourceKind(input: MarketSourceInput): MarketSourceKind | null {
	// info 显式来源字段优先，未知取值不降级猜测
	const explicit = readText(input.sourceKind) || readText(input.source) || readText(input.installSource);
	if (explicit) {
		return SOURCE_KIND_ALIASES[explicit.toLowerCase()] ?? null;
	}
	// info 缺省显式字段时按真实链接/路径字段保守识别
	if (readText(input.npmLink)) {
		return 'npm';
	}
	if (readText(input.repository)) {
		return 'git';
	}
	if (readText(input.path) || readText(input.localPath)) {
		return 'local';
	}
	if (readText(input.url)) {
		return 'url';
	}
	return null;
}

/** 构造来源徽标展示数据；来源缺失或未知时返回 null（调用方隐藏） */
export function createMarketSourceBadge(
	input: MarketSourceInput,
	t: TFunction,
): MarketSourceBadgeView | null {
	// info 先解析来源，缺失/未知直接返回空
	const kind = resolveMarketSourceKind(input);
	if (!kind) {
		return null;
	}
	// info 文案与无障碍描述统一走 i18n，避免组件内硬编码
	const label = t(`market.source.label.${kind}`);
	return {
		kind,
		label,
		title: t(`market.source.title.${kind}`),
		ariaLabel: t('market.source.aria', { source: label }),
	};
}
