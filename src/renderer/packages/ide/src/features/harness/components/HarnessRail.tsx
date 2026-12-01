/**
 * Harness 左侧诊断栏：仅控制台视图显示，含六页诊断与设置入口
 */
import React, { useCallback } from 'react';
import {
	CONSOLE_PAGES,
	HARNESS_PAGE_META,
	SETTINGS_PAGE,
	type HarnessPage,
} from '../pages/route';

/** 诊断页图标（与页面键一一对应） */
const PAGE_ICONS: Record<HarnessPage, string> = {
	overview: '◎',
	source: '◫',
	trigger: '≡',
	eval: '◇',
	execution: '▤',
	watchdog: '◈',
	settings: '⚙',
};

/** 诊断栏 Props */
export interface HarnessRailProps {
	/** 当前控制台页 */
	activePage: HarnessPage;
	/** 选择页面 */
	onSelect: (page: HarnessPage) => void;
}

/** Harness 左侧诊断栏 */
export const HarnessRail: React.FC<HarnessRailProps> = ({ activePage, onSelect }) => {
	/** 点击诊断项 */
	const handleSelect = useCallback(
		(page: HarnessPage) => () => {
			onSelect(page);
		},
		[onSelect],
	);

	return (
		// info rail 是 IDE 共享侧栏类（半透明填充 + 毛玻璃 + 内阴影）；harness-rail 仅保留宽度与布局定位
		<nav className="rail harness-rail" aria-label="控制台导航">
			<div className="rail-title harness-rail-section">诊断</div>
			{CONSOLE_PAGES.map((page) => (
				<button
					key={page}
					type="button"
					className={activePage === page ? 'harness-navitem is-active' : 'harness-navitem'}
					aria-current={activePage === page ? 'page' : undefined}
					onClick={handleSelect(page)}
				>
					<span className="ic" aria-hidden="true">{PAGE_ICONS[page]}</span>
					<span className="lb">{HARNESS_PAGE_META[page].title}</span>
				</button>
			))}
			<div className="rail-title harness-rail-section">配置</div>
			<button
				type="button"
				className={activePage === SETTINGS_PAGE ? 'harness-navitem is-active' : 'harness-navitem'}
				aria-current={activePage === SETTINGS_PAGE ? 'page' : undefined}
				onClick={handleSelect(SETTINGS_PAGE)}
			>
				<span className="ic" aria-hidden="true">{PAGE_ICONS[SETTINGS_PAGE]}</span>
				<span className="lb">{HARNESS_PAGE_META[SETTINGS_PAGE].title}</span>
			</button>
			<div className="harness-rail-foot">
				控制台回答「为什么」；<br />首页负责「推进」。
			</div>
		</nav>
	);
};

