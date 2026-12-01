/**
 * 控制台视图：返回首页 + 当前诊断页（把跨页跳转与互跳下传）
 */
import React, { useCallback } from 'react';
import type { HarnessPage } from '../pages/route';
import { HARNESS_PAGE_META } from '../pages/route';
import { HarnessPageSwitch } from '../components/HarnessPageSwitch';

/** 控制台视图 Props */
export interface ConsoleViewProps {
	/** 当前诊断页 */
	page: HarnessPage;
	/** 返回首页 */
	onBack: () => void;
	/** 控制台内切换页面 */
	onNavigate: (page: HarnessPage) => void;
	/** 打开工单所属会话（Harness → IDE 互跳） */
	onOpenThread?: (threadId: string) => void;
	/** 首帧预选工单（IDE → Harness 携带 taskId 时直接展开详情） */
	initialTicketId?: string;
	/** 首帧预展开 Thread（IDE → Harness 只携带 threadId 时展开该 Thread） */
	initialThreadId?: string;
}

/** 控制台视图 */
export const ConsoleView: React.FC<ConsoleViewProps> = ({
	page,
	onBack,
	onNavigate,
	onOpenThread,
	initialTicketId,
	initialThreadId,
}) => {
	/** 副标题：诊断视图 / 配置视图 */
	const subtitle = page === 'settings' ? '配置视图' : '诊断视图';

	/** 点击返回：回首页 */
	const handleBack = useCallback(() => {
		onBack();
	}, [onBack]);

	return (
		<div className="harness-content">
			<div className="harness-pagehead">
				<button type="button" className="harness-iconbtn" title="返回首页" aria-label="返回首页" onClick={handleBack}>
					‹
				</button>
				<h1>{HARNESS_PAGE_META[page].title}</h1>
				<span className="hint">{subtitle} · {HARNESS_PAGE_META[page].hint}</span>
			</div>
			<HarnessPageSwitch
				page={page}
				onNavigate={onNavigate}
				onOpenThread={onOpenThread}
				initialTicketId={initialTicketId}
				initialThreadId={initialThreadId}
			/>
		</div>
	);
};
