/**
 * Harness 根组件：只做组装（路由状态 + 渲染 Content），不含业务逻辑
 */
import React from 'react';
import { I18nProvider } from '../yuna/i18n';
import { HarnessContent } from './HarnessContent';
import { useHarnessRoute } from './hooks/useHarnessRoute';

/** Harness 应用根组件（I18nProvider 供 composer 浮层/语音讨论文案使用） */
export const HarnessApp: React.FC = () => {
	/** 路由状态与切换动作 */
	const route = useHarnessRoute();

	return (
		<I18nProvider>
			<HarnessContent route={route} />
		</I18nProvider>
	);
};

export default HarnessApp;
