/**
 * SkillMarketView — 市场页 Skills 市场视图（一期：复用宿主三源市场服务）
 * 数据链：shell.invoke(skills:marketSearch/clawhubSearch) → 宿主 /skill-manager/search + /openclaw/skills/search
 * 安装链：shell.invoke(skills:marketInstall) → 宿主 SkillService.install（落宿主全局库，IDE 继承自动生效）
 * 展示层：通用网格卡（MarketGridCard + 三列响应式网格 + chips 筛选）
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { MarketChips, MarketEmpty, MarketGrid, MarketGridCard, MarketGridSkeleton } from './market/MarketGridCard';
import type { MarketChipOption } from './market/MarketGridCard';
import { MarketFeaturedSection } from './market/MarketFeaturedSection';
import { SkillDetailDrawer } from './market/SkillDetailDrawer';
import { useMarketTranslateContext } from './market/marketTranslate';
import { settingsOverlayConfirm } from './SettingsOverlayShells';

/** 市场技能条目（与宿主 MarketSkill 归一形状一致） */
export interface MarketSkillItem {
	/** 唯一 slug（clawhub: slug；claude-plugins: id；skills.sh: owner/repo/skill） */
	slug: string;
	/** 展示名 */
	name: string;
	/** 描述 */
	description: string;
	/** 版本（三源不一定都有） */
	version: string;
	/** 作者 */
	author?: string;
	/** 来源（安装时路由） */
	source: 'clawhub' | 'claude-plugins' | 'skills.sh';
	/** 安装标识（clawhub: slug；其余: owner/repo[/path]） */
	installIdentifier: string;
	/** 来源图标 URL（可选） */
	iconUrl?: string;
}

/** clawhub 原始结果项（宽松形状） */
interface ClawhubRaw {
	slug?: string;
	name?: string;
	displayName?: string;
	description?: string;
	summary?: string;
	version?: string;
	author?: string;
	iconUrl?: string;
	icon?: string;
	avatarUrl?: string;
}

type Props = {
	/** 平台 shell（市场通道仅在平台环境可用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 宿主全局已安装技能 slug 集合（命中则禁用重复安装） */
	installedSlugs: string[];
	/** 安装成功回调（父级刷新继承列表） */
	onInstalled: () => void;
	/** 受控搜索关键词（市场页页头搜索框唯一入口） */
	keyword: string;
};

/** 归一 clawhub 原始结果为市场条目 */
const normalizeClawhub = (items: ClawhubRaw[]): MarketSkillItem[] =>
	items.map((item) => ({
		slug: item.slug || item.name || '',
		name: item.displayName || item.name || item.slug || '',
		description: item.summary || item.description || '',
		version: item.version || '',
		author: item.author,
		source: 'clawhub' as const,
		installIdentifier: item.slug || item.name || '',
		...(item.iconUrl || item.icon || item.avatarUrl
			? { iconUrl: item.iconUrl || item.icon || item.avatarUrl }
			: {}),
	}));

/** 校验安装标识有效性（claude-plugins/skills.sh 需 owner/repo[/path] 两段以上，clawhub 需非空 slug） */
const isValidIdentifier = (item: MarketSkillItem): boolean => {
	if (!item.installIdentifier.trim()) return false;
	if (item.source === 'clawhub') return true;
	return item.installIdentifier.split('/').filter(Boolean).length >= 2;
};

/** 市场视图组件 */
export function SkillMarketView({ shell, installedSlugs, onInstalled, keyword }: Props) {
	const { t } = useI18n();
	// info 面板级翻译状态（列表译文映射）
	const { translateItems } = useMarketTranslateContext();
	// info 合并去重后的结果
	const [results, setResults] = useState<MarketSkillItem[]>([]);
	// info 搜索中状态
	const [searching, setSearching] = useState(false);
	// info 搜索/安装错误
	const [error, setError] = useState<string | null>(null);
	// info 安装中的条目标识（per-item loading）
	const [installingId, setInstallingId] = useState<string | null>(null);
	// info 筛选 chip 值（all / installed / 来源 id）
	const [filter, setFilter] = useState('all');
	// info 详情抽屉当前条目
	const [detailItem, setDetailItem] = useState<MarketSkillItem | null>(null);
	// info 已安装 slug 集合（小写比较）
	const installedSet = useMemo(
		() => new Set(installedSlugs.map((s) => s.toLowerCase())),
		[installedSlugs]
	);
	// info 搜索请求竞态守卫
	const requestIdRef = useRef(0);
	// info 最新搜索执行逻辑（effect 通过 ref 调用，避免依赖 useCallback 函数）
	const searchRef = useRef<(kw: string) => Promise<void>>(async () => {});

	// info 实际搜索：双通道并发（后端聚合双源 + clawhub），按 name 去重合并
	searchRef.current = async (kw: string) => {
		if (!shell) {
			setError(t('agentSettings.skillsMarketUnavailable'));
			return;
		}
		const requestId = ++requestIdRef.current;
		setSearching(true);
		setError(null);
		try {
			const [multiRes, clawhubRes] = await Promise.allSettled([
				shell.invoke('skills:marketSearch', { query: kw }) as Promise<{ ok?: boolean; results?: unknown[] }>,
				shell.invoke('skills:clawhubSearch', { query: kw }) as Promise<{ ok?: boolean; results?: unknown[] }>,
			]);
			// info 竞态守卫：过期请求丢弃
			if (requestId !== requestIdRef.current) return;
			const multiSkills: MarketSkillItem[] =
				multiRes.status === 'fulfilled' && Array.isArray(multiRes.value?.results)
					? (multiRes.value.results as MarketSkillItem[])
					: [];
			const clawhubSkills: MarketSkillItem[] =
				clawhubRes.status === 'fulfilled' && Array.isArray(clawhubRes.value?.results)
					? normalizeClawhub(clawhubRes.value.results as ClawhubRaw[])
					: [];
			if (multiRes.status === 'rejected' && clawhubRes.status === 'rejected') {
				setError(t('agentSettings.skillsMarketSearchFailed'));
			}
			// info 合并 + 按 name 去重（后端聚合结果优先）
			const seen = new Set<string>();
			const merged: MarketSkillItem[] = [];
			for (const skill of [...multiSkills, ...clawhubSkills]) {
				const key = skill.name.toLowerCase();
				// info 过滤无效条目：缺安装标识或格式不满足宿主安装端校验（如 claude-plugins 缺 repo.owner）
				if (!isValidIdentifier(skill) || seen.has(key)) continue;
				seen.add(key);
				merged.push(skill);
			}
			setResults(merged);
		} finally {
			if (requestId === requestIdRef.current) {
				setSearching(false);
			}
		}
	};

	// info 关键词变化防抖 300ms 触发搜索（清理函数取消过期定时器）
	useEffect(() => {
		const kw = keyword.trim();
		if (!kw) {
			requestIdRef.current++;
			setResults([]);
			setSearching(false);
			setError(null);
			return;
		}
		const timer = setTimeout(() => {
			void searchRef.current(kw);
		}, 300);
		return () => clearTimeout(timer);
	}, [keyword]);	// info 安装技能（走宿主 SkillService.install，成功后回调父级刷新继承列表）
	const installSkill = async (item: MarketSkillItem, approveScripts = false): Promise<void> => {
		if (!shell || installingId) return;
		setInstallingId(item.installIdentifier);
		setError(null);
		try {
			const result = (await shell.invoke('skills:marketInstall', {
				source: item.source,
				identifier: item.installIdentifier,
				approveScripts,
			})) as { ok?: boolean; error?: string };
			if (!result?.ok) {
				const errorText = result?.error || t('agentSettings.skillsMarketInstallFailed');
				// info 含脚本/命令/安装钩子时后端默认拒绝，先弹确认再带显式批准重试
				if (!approveScripts && /需用户显式批准|require-approval|脚本|安装钩子/.test(errorText)) {
					settingsOverlayConfirm({
						title: t('agentSettings.skillsMarketScriptApprovalTitle') || 'Skill contains executable content',
						content: errorText,
						okText: t('common.confirm'),
						cancelText: t('common.cancel'),
						onOk: () => installSkill(item, true),
					});
					return;
				}
				setError(errorText);
				return;
			}
			onInstalled();
		} finally {
			setInstallingId(null);
		}
	};

	// info 判定条目已装（slug 或 name 命中宿主集合）
	const isInstalled = (item: MarketSkillItem) =>
		installedSet.has(item.slug.toLowerCase()) || installedSet.has(item.name.toLowerCase());

	// info chips 选项：全部 / 已安装 + 按结果来源动态生成
	const chipOptions = useMemo<MarketChipOption[]>(() => {
		const sources = [...new Set(results.map((item) => item.source))];
		return [
			{ value: 'all', label: t('market.chip.all') },
			{ value: 'installed', label: t('market.chip.installed') },
			...sources.map((source) => ({ value: source, label: source })),
		];
	}, [results, t]);

	// info 筛选后的结果（chip 单选即时过滤）
	const filtered = useMemo(() => {
		if (filter === 'all') {
			return results;
		}
		if (filter === 'installed') {
			return results.filter(
				(item) => installedSet.has(item.slug.toLowerCase()) || installedSet.has(item.name.toLowerCase()),
			);
		}
		return results.filter((item) => item.source === filter);
	}, [results, filter, installedSet]);

	// info 列表译文映射（名称/描述；miss 回原文）
	const translatedTexts = useMemo(() => {
		const items = filtered.flatMap((item) => [
			{ key: `${item.source}:${item.installIdentifier}:name`, text: item.name },
			{ key: `${item.source}:${item.installIdentifier}:desc`, text: item.description },
		]);
		return translateItems(items);
	}, [filtered, translateItems]);

	// info 空态文案：已安装筛选 / 搜索无结果 / 初始空态 三态区分
	const emptyText = useMemo(() => {
		if (filter === 'installed') {
			return t('market.empty.installed');
		}
		return keyword.trim() ? t('agentSettings.skillsMarketNoResults') : t('agentSettings.skillsMarketEmpty');
	}, [filter, keyword, t]);

	// info 页内不再渲染搜索框（市场页页头搜索框为唯一入口，经 keyword 受控同步）
	return (
		<div className="ref-settings-agent-import-box">
			<p className="ref-settings-agent-section-desc">{t('agentSettings.skillsMarketHint')}</p>
			{error ? <p className="ref-settings-agent-import-error">{error}</p> : null}
			<MarketFeaturedSection tab="skills" shell={shell} />
			{searching ? (
				<MarketGridSkeleton />
			) : (
				<>
					{/* info chips 常驻：筛选结果为空时仅替换网格区域，避免无法切回 */}
					<MarketChips options={chipOptions} value={filter} onChange={setFilter} />
					{filtered.length > 0 ? (
						<MarketGrid>
							{filtered.map((item) => {
								const installed = isInstalled(item);
								const installing = installingId === item.installIdentifier;
								const nameKey = `${item.source}:${item.installIdentifier}:name`;
								const descKey = `${item.source}:${item.installIdentifier}:desc`;
								const displayName = translatedTexts[nameKey] ?? item.name;
								const displayDescription = translatedTexts[descKey] ?? item.description;
								return (
									<MarketGridCard
										key={`${item.source}:${item.installIdentifier}`}
										name={displayName}
										description={displayDescription}
										avatarText={item.name}
										iconUrl={item.iconUrl}
										badges={item.author ? [item.source, item.author] : [item.source]}
										onClick={() => setDetailItem(item)}
										action={
											<button
												type="button"
												className={`ref-market-install-btn ${installed ? 'is-installed' : ''}`}
												disabled={installed || installing}
												onClick={(event) => {
													// info 阻止卡片点击穿透，安装按钮独立生效
													event.stopPropagation();
													void installSkill(item);
												}}
											>
												{installed
													? t('agentSettings.skillsMarketInstalled')
													: installing
														? t('agentSettings.skillsMarketInstalling')
														: t('agentSettings.skillsMarketInstall')}
											</button>
										}
									/>
								);
							})}
						</MarketGrid>
					) : (
						<MarketEmpty text={emptyText} />
					)}
				</>
			)}
			<SkillDetailDrawer
				open={detailItem !== null}
				item={detailItem}
				shell={shell}
				installed={detailItem ? isInstalled(detailItem) : false}
				installing={detailItem ? installingId === detailItem.installIdentifier : false}
				onInstall={() => {
					if (detailItem) {
						void installSkill(detailItem);
					}
				}}
				onClose={() => setDetailItem(null)}
			/>
		</div>
	);
}
