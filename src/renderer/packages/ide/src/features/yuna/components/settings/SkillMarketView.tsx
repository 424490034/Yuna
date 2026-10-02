/**
 * SkillMarketView — 设置页 Skills 市场内联面板（一期：复用宿主三源市场服务）
 * 数据链：shell.invoke(skills:marketSearch/clawhubSearch) → 宿主 /skill-manager/search + /openclaw/skills/search
 * 安装链：shell.invoke(skills:marketInstall) → 宿主 SkillService.install（落宿主全局库，IDE 继承自动生效）
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';

/** 市场技能条目（与宿主 MarketSkill 归一形状一致） */
interface MarketSkillItem {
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
}

type Props = {
	/** 平台 shell（市场通道仅在平台环境可用） */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 宿主全局已安装技能 slug 集合（命中则禁用重复安装） */
	installedSlugs: string[];
	/** 安装成功回调（父级刷新继承列表） */
	onInstalled: () => void;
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
	}));

/** 校验安装标识有效性（claude-plugins/skills.sh 需 owner/repo[/path] 两段以上，clawhub 需非空 slug） */
const isValidIdentifier = (item: MarketSkillItem): boolean => {
	if (!item.installIdentifier.trim()) return false;
	if (item.source === 'clawhub') return true;
	return item.installIdentifier.split('/').filter(Boolean).length >= 2;
};

/** 市场面板组件 */
export function SkillMarketView({ shell, installedSlugs, onInstalled }: Props) {
	const { t } = useI18n();
	// info 搜索关键词
	const [keyword, setKeyword] = useState('');
	// info 合并去重后的结果
	const [results, setResults] = useState<MarketSkillItem[]>([]);
	// info 搜索中状态
	const [searching, setSearching] = useState(false);
	// info 搜索/安装错误
	const [error, setError] = useState<string | null>(null);
	// info 安装中的条目标识（per-item loading）
	const [installingId, setInstallingId] = useState<string | null>(null);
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
	}, [keyword]);

	// info 安装技能（走宿主 SkillService.install，成功后回调父级刷新继承列表）
	const installSkill = async (item: MarketSkillItem) => {
		if (!shell || installingId) return;
		setInstallingId(item.installIdentifier);
		setError(null);
		try {
			const result = (await shell.invoke('skills:marketInstall', {
				source: item.source,
				identifier: item.installIdentifier,
			})) as { ok?: boolean; error?: string };
			if (!result?.ok) {
				setError(result?.error || t('agentSettings.skillsMarketInstallFailed'));
				return;
			}
			onInstalled();
		} finally {
			setInstallingId(null);
		}
	};

	return (
		<div className="ref-settings-agent-import-box">
			<label className="ref-settings-field">
				<span>{t('agentSettings.skillsMarketSearchPh')}</span>
				<input
					type="text"
					value={keyword}
					onChange={(e) => setKeyword(e.target.value)}
					placeholder={t('agentSettings.skillsMarketSearchPh')}
				/>
			</label>
			<p className="ref-settings-agent-section-desc">{t('agentSettings.skillsMarketHint')}</p>
			{error ? <p className="ref-settings-agent-import-error">{error}</p> : null}
			{searching ? (
				<p className="ref-settings-agent-empty">{t('agentSettings.skillsMarketSearching')}</p>
			) : results.length > 0 ? (
				<ul className="ref-settings-agent-skill-disk-list">
					{results.map((item) => {
						const installed = installedSet.has(item.slug.toLowerCase()) || installedSet.has(item.name.toLowerCase());
						const installing = installingId === item.installIdentifier;
						return (
							<li key={`${item.source}:${item.installIdentifier}`} className="ref-settings-agent-skill-disk-card">
								<div className="ref-settings-agent-skill-disk-main">
									<div className="ref-settings-plugins-badge-row">
										<span className="ref-settings-agent-market-source">{item.source}</span>
										{item.author ? (
											<span className="ref-settings-agent-market-source">{item.author}</span>
										) : null}
									</div>
									<div className="ref-settings-agent-skill-disk-title">{item.name}</div>
									<div className="ref-settings-agent-skill-disk-desc">{item.description}</div>
								</div>
								<div className="ref-settings-agent-skill-disk-actions">
									<button
										type="button"
										className="ref-settings-agent-new-btn ref-settings-agent-new-btn--secondary"
										disabled={installed || installing}
										onClick={() => void installSkill(item)}
									>
										{installed
											? t('agentSettings.skillsMarketInstalled')
											: installing
												? t('agentSettings.skillsMarketInstalling')
												: t('agentSettings.skillsMarketInstall')}
									</button>
								</div>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="ref-settings-agent-empty">
					{keyword.trim() ? t('agentSettings.skillsMarketNoResults') : t('agentSettings.skillsMarketEmpty')}
				</p>
			)}
		</div>
	);
}
