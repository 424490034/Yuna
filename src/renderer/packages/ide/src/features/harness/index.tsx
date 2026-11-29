/**
 * Harness 根组件：只做组装（路由状态 + 渲染 Content），不含业务逻辑
 */
import React from 'react';
import { HarnessContent } from './HarnessContent';
import { useHarnessRoute } from './hooks/useHarnessRoute';

/** Harness 应用根组件 */
export const HarnessApp: React.FC = () => {
	/** 路由状态与切换动作 */
	const route = useHarnessRoute();

	return <HarnessContent route={route} />;
};

export default HarnessApp;
