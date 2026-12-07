/**
 * 设置页顶部全局搜索框：输入后跨设置页/分区过滤，按页面分组展示并支持跳转。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { filterSettingsSearch, type SettingsSearchTarget } from './settingsGlobalSearchCore';

/** 搜索输入防抖毫秒数 */
const SEARCH_DEBOUNCE_MS = 140;

/** 搜索图标 */
function SearchIcon() {
	return (
		<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<circle cx="10.5" cy="10.5" r="6.5" />
			<path d="M15.5 15.5 21 21" strokeLinecap="round" />
		</svg>
	);
}

/** 清除图标 */
function ClearIcon() {
	return (
		<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
			<path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
		</svg>
	);
}

/** 组件入参 */
interface SettingsGlobalSearchProps {
	/** 选择结果后的跳转回调 */
	onNavigate: (target: SettingsSearchTarget) => void;
}

/** 设置页全局搜索框 */
export function SettingsGlobalSearch(props: SettingsGlobalSearchProps) {
	const { onNavigate } = props;
	const { t } = useI18n();
	// 即时输入值与防抖后的查询值
	const [input, setInput] = useState('');
	const [query, setQuery] = useState('');
	// 是否聚焦（控制结果浮层显隐）
	const [focused, setFocused] = useState(false);
	// 输入框引用（清除后回焦）
	const inputRef = useRef<HTMLInputElement | null>(null);
	// 跳转进行中标记：阻止同一动作在状态更新前被重复触发
	const navigatingRef = useRef(false);

	// 防抖：输入停止后再更新查询值，避免每次按键都重算结果
	useEffect(() => {
		const timer = window.setTimeout(() => setQuery(input), SEARCH_DEBOUNCE_MS);
		return () => window.clearTimeout(timer);
	}, [input]);

	// 结果按页面分组
	const groups = useMemo(() => filterSettingsSearch({ query, resolve: t }), [query, t]);
	// 防抖是否仍在等待（避免空结果态闪烁）
	const pending = input !== query;
	// 输入是否非空
	const hasInput = input.trim().length > 0;
	// 结果浮层是否展示
	const showResults = focused && hasInput;

	// 清空输入并收起结果浮层
	const clearSearch = useCallback(() => {
		navigatingRef.current = false;
		setInput('');
		setQuery('');
		setFocused(false);
		inputRef.current?.blur();
	}, []);

	// 跳转并恢复搜索态，避免选中后结果浮层残留
	const navigate = useCallback(
		(target: SettingsSearchTarget) => {
			if (navigatingRef.current) {
				return;
			}
			navigatingRef.current = true;
			setInput('');
			setQuery('');
			setFocused(false);
			inputRef.current?.blur();
			onNavigate(target);
		},
		[onNavigate],
	);

	// Esc：搜索有内容时仅清空搜索，不关闭设置页
	const handleKeyDown = useCallback(
		(event: React.KeyboardEvent<HTMLInputElement>) => {
			if (event.key === 'Escape' && input.length > 0) {
				event.preventDefault();
				event.stopPropagation();
				clearSearch();
			}
		},
		[clearSearch, input.length],
	);

	// 焦点离开整个搜索区时收起结果
	const handleBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
		const next = event.relatedTarget as Node | null;
		if (!next || !event.currentTarget.contains(next)) {
			setFocused(false);
		}
	}, []);

	return (
		<div className="ref-settings-search" onBlur={handleBlur} onFocus={() => setFocused(true)}>
			<div className="ref-settings-global-search-field">
				<span className="ref-settings-search-icon" aria-hidden>
					<SearchIcon />
				</span>
				<input
					ref={inputRef}
					className="ref-settings-search-input"
					type="text"
					role="searchbox"
					value={input}
					placeholder={t('settings.globalSearch.placeholder')}
					aria-label={t('settings.globalSearch.aria')}
					onChange={(event) => {
						navigatingRef.current = false;
						setInput(event.target.value);
						setFocused(true);
					}}
					onKeyDown={handleKeyDown}
				/>
				{hasInput ? (
					<button
						type="button"
						className="ref-settings-search-clear"
						onClick={clearSearch}
						aria-label={t('settings.globalSearch.clear')}
						title={t('settings.globalSearch.clear')}
					>
						<ClearIcon />
					</button>
				) : null}
			</div>
			{showResults ? (
				<div className="ref-settings-search-results" role="listbox" aria-live="polite">
					{!pending && groups.length === 0 ? (
						<div className="ref-settings-search-empty" role="status">
							<span className="ref-settings-search-empty-title">{t('settings.globalSearch.noResults')}</span>
							<span className="ref-settings-search-empty-hint">{t('settings.globalSearch.noResultsHint')}</span>
						</div>
					) : (
						groups.map((group) => (
							<div key={group.nav} className="ref-settings-search-group" role="group" aria-label={group.pageTitle}>
								<button
									type="button"
									role="option"
									aria-selected={false}
									className="ref-settings-search-group-title"
									title={group.pageDescription}
									onMouseDown={(event) => event.preventDefault()}
									onClick={() => navigate({ nav: group.nav })}
								>
									{group.pageTitle}
									{group.results.length === 0 && group.pageDescription ? (
										<span className="ref-settings-search-group-desc">{group.pageDescription}</span>
									) : null}
								</button>
								{group.results.map((result) => (
									<button
										key={result.key}
										type="button"
										role="option"
										aria-selected={false}
										className="ref-settings-search-result"
										onMouseDown={(event) => event.preventDefault()}
										onClick={() => navigate({ nav: result.nav, tab: result.tab })}
									>
										<span className="ref-settings-search-result-title">{result.title}</span>
										{result.description ? (
											<span className="ref-settings-search-result-desc">{result.description}</span>
										) : null}
									</button>
								))}
							</div>
						))
					)}
				</div>
			) : null}
		</div>
	);
}
