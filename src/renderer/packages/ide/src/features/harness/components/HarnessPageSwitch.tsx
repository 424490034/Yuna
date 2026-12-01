/**
 * 页面切换：按当前页键渲染对应页面组件，并向页面提供跨页跳转
 */
import React from 'react';
import type { HarnessPage } from '../pages/route';
import { OverviewPage } from '../pages/OverviewPage';
import { SourcePage } from '../pages/SourcePage';
import { TriggerPage } from '../pages/TriggerPage';
import { EvalPage } from '../pages/EvalPage';
import { ExecutionPage } from '../pages/ExecutionPage';
import { WatchdogPage } from '../pages/WatchdogPage';
import { SettingsPage } from '../pages/SettingsPage';

/** 页面切换 Props */
export interface HarnessPageSwitchProps {
	/** 当前页键 */
	page: HarnessPage;
	/** 跨页跳转 */
	onNavigate: (page: HarnessPage) => void;
	/** 打开工单所属会话（Harness → IDE 互跳） */
	onOpenThread?: (threadId: string) => void;
	/** 首帧预选工单（IDE → Harness 携带 taskId 时直接展开详情） */
	initialTicketId?: string;
	/** 首帧预展开 Thread（IDE → Harness 只携带 threadId 时展开该 Thread） */
	initialThreadId?: string;
}

/** 按页键渲染页面（页面内跳转经 onNavigate 统一收口） */
export const HarnessPageSwitch: React.FC<HarnessPageSwitchProps> = ({
	page,
	onNavigate,
	onOpenThread,
	initialTicketId,
	initialThreadId,
}) => {
	switch (page) {
		case 'overview':
			return (
				<OverviewPage
					onGoExecution={() => onNavigate('execution')}
					onGoTrigger={() => onNavigate('trigger')}
					onGoSource={() => onNavigate('source')}
					onGoSettings={() => onNavigate('settings')}
				/>
			);
		case 'source':
			return (
				<SourcePage
					onGoTrigger={() => onNavigate('trigger')}
					onGoSettings={() => onNavigate('settings')}
				/>
			);
		case 'trigger':
			return <TriggerPage initialThreadKey={initialThreadId} />;
		case 'eval':
			return <EvalPage />;
		case 'execution':
			return <ExecutionPage onOpenThread={onOpenThread} initialTicketId={initialTicketId} />;
		case 'watchdog':
			return <WatchdogPage />;
		case 'settings':
			return <SettingsPage />;
	}
};
