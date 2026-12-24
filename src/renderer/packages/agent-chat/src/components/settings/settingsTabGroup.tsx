/**
 * 设置页共享 Tab 切换组件：TabBar 渲染 + 保挂载的 Tab 内容容器。
 */

import { memo, useMemo, useState, type ReactNode } from 'react';
import {
	SettingsTabBar,
	SettingsTabBody as SettingsTabBodyStyled,
	SettingsTabButton,
} from './settingsTabBar.styles';
import { orderSettingsItems } from './settingsSectionOrder';

/** 单个 Tab 定义 */
export interface SettingsTabDefinition<T extends string> {
	/** Tab id */
	id: T;
	/** Tab 文案 */
	label: string;
}

interface SettingsTabGroupProps<T extends string> {
	/** Tab 定义列表（未提供 order 时按自身顺序展示） */
	tabs: readonly SettingsTabDefinition<T>[];
	/** 显式 tab 顺序常量：提供后优先按常量排序，缺失项安全保留在末尾 */
	order?: readonly T[];
	/** 当前激活 Tab */
	active: T;
	/** 切换回调 */
	onChange: (id: T) => void;
	/** 无障碍标签 */
	ariaLabel: string;
}

/**
 * 渲染设置面板的 Tab 栏（role=tablist）
 */
export function SettingsTabGroup<T extends string>(props: SettingsTabGroupProps<T>) {
	const { tabs, order, active, onChange, ariaLabel } = props;
	// 渲染顺序由显式常量驱动；未提供常量时沿用传入顺序
	const orderedTabs = useMemo(() => (order ? orderSettingsItems(order, tabs) : tabs), [order, tabs]);

	return (
		<SettingsTabBar role="tablist" aria-label={ariaLabel}>
			{orderedTabs.map((tab) => (
				<SettingsTabButton
					key={tab.id}
					type="button"
					role="tab"
					aria-selected={active === tab.id}
					$active={active === tab.id}
					onClick={() => onChange(tab.id)}
				>
					{tab.label}
				</SettingsTabButton>
			))}
		</SettingsTabBar>
	);
}

interface SettingsTabBodyProps {
	/** 是否隐藏（隐藏时保持挂载以保留面板内部状态） */
	hidden: boolean;
	/** Tab 内容 */
	children: ReactNode;
}

/**
 * Tab 内容容器：首次激活才挂载（惰性），激活后保持挂载仅隐藏，切换不丢表单状态。
 * memo 保证父层仅切换 tab 时，隐藏且内容引用未变的 tab 不重渲染整棵子树。
 */
export const SettingsTabBody = memo(function SettingsTabBody(props: SettingsTabBodyProps) {
	const { hidden, children } = props;
	// 首次可见前不挂载子内容：打开聚合面板只计算当前 tab 的子树
	const [mounted, setMounted] = useState(() => !hidden);
	// 变为可见时在渲染期直接抬高挂载标记，避免先提交一帧空内容
	if (!hidden && !mounted) {
		setMounted(true);
	}

	return <SettingsTabBodyStyled $hidden={hidden}>{mounted ? children : null}</SettingsTabBodyStyled>;
});
