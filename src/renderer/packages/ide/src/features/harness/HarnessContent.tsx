/**
 * Harness 内容容器：承载全部业务逻辑（页面切换、返回首页、顶栏动作）
 */
import React, { useCallback } from 'react';
import { HarnessTitleBar } from './components/HarnessTitleBar';
import { HarnessRail } from './components/HarnessRail';
import { HarnessLinkBanner } from './components/HarnessLinkBanner';
import { ConsoleView } from './pages/ConsoleView';
import { HomeView } from './pages/HomeView';
import { SETTINGS_PAGE, type HarnessPage } from './pages/route';
import type { HarnessRouteController } from './hooks/useHarnessRoute';
import { isConsolePage } from './hooks/useHarnessRoute';
import { useHarnessRestartWatch } from './hooks/useHarnessRestartWatch';

/** 内容容器 Props */
export interface HarnessContentProps {
	/** 路由控制器 */
	route: HarnessRouteController;
}

/** Harness 内容容器 */
export const HarnessContent: React.FC<HarnessContentProps> = ({ route }) => {
	const { route: current, jumpIntent, goHome, goConsole, selectPage } = route;

	/** 宿主重启与连接状态（masterId 变化触发全局重拉） */
	const { link } = useHarnessRestartWatch();

	/** 顶栏控制台按钮：已在控制台诊断区则保持，否则回落到概览 */
	const handleGoConsole = useCallback(() => {
		goConsole(isConsolePage(current.page) ? current.page : 'overview');
	}, [current.page, goConsole]);

	/** 顶栏设置按钮：进入设置页 */
	const handleGoSettings = useCallback(() => {
		goConsole(SETTINGS_PAGE);
	}, [goConsole]);

	/** 诊断栏选中页面 */
	const handleSelect = useCallback(
		(page: HarnessPage) => {
			selectPage(page);
		},
		[selectPage],
	);

	/** 控制台返回首页 */
	const handleBack = useCallback(() => {
		goHome();
	}, [goHome]);

	/** 首页态势栏 → 概览页 */
	const handleOpenOverview = useCallback(() => {
		goConsole('overview');
	}, [goConsole]);

	/** 首页态势栏 → 执行页 */
	const handleOpenExecution = useCallback(() => {
		goConsole('execution');
	}, [goConsole]);

	/** 打开工单所属会话：Harness → IDE 互跳（复用现有打开参数通道） */
	const handleOpenThread = useCallback((threadId: string) => {
		void window.electron?.ide.openWindow?.({ jump: { target: 'ide', threadId } });
	}, []);

	/** 控制台视图：诊断栏 + 内容区 */
	const consoleActive = current.view === 'console';

	return (
		<div className="harness-shell">
			<HarnessTitleBar
				route={current}
				onGoHome={goHome}
				onGoConsole={handleGoConsole}
				onGoSettings={handleGoSettings}
			/>
			<HarnessLinkBanner link={link} />
			<div className="harness-body">
				{consoleActive ? <HarnessRail activePage={current.page} onSelect={handleSelect} /> : null}
				{consoleActive ? (
					<ConsoleView
						page={current.page}
						onBack={handleBack}
						onNavigate={handleSelect}
						onOpenThread={handleOpenThread}
						initialTicketId={jumpIntent?.taskId}
						initialThreadId={jumpIntent?.threadId}
					/>
				) : (
					<HomeView onOpenOverview={handleOpenOverview} onOpenExecution={handleOpenExecution} />
				)}
			</div>
		</div>
	);
};
