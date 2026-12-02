/**
 * 首页：对话流（左）+ 态势栏（右）
 * 对话流待阶段 3 接 Trigger 通道；态势栏已接概览查询
 */
import React from 'react';
import { HarnessThreadPanel } from '../components/HarnessThreadPanel';
import { HarnessSidePanel } from '../components/HarnessSidePanel';

/** 首页视图 Props */
export interface HomeViewProps {
	/** 打开控制台概览 */
	onOpenOverview?: () => void;
	/** 打开控制台执行页 */
	onOpenExecution?: () => void;
}

/** 首页视图 */
export const HomeView: React.FC<HomeViewProps> = ({ onOpenOverview, onOpenExecution }) => (
	<div className="harness-home">
		<HarnessThreadPanel onOpenExecution={onOpenExecution} />
		<HarnessSidePanel onOpenOverview={onOpenOverview} onOpenExecution={onOpenExecution} />
	</div>
);
