/**
 * ExtWorkbenchDock — 扩展宿主 workbench 容器的停靠占位 + 会话开关。
 *
 * 仅编辑器主面板渲染：进入编辑器布局时引导（或复用）扩展宿主会话，并显示官方工作台部件
 * （状态栏，工作台级底部通栏）；卸载即收回容器并停止会话——agent 布局与无扩展场景
 * 不加载扩展宿主、不呈现其部件（符合「进入 editor 才加载、退出即停止」的页面归属语义）。
 * 占位本身 display:contents 不占盒子，未停靠时编辑器布局零高度占用。
 */
import { memo, useEffect } from 'react';
import {
	dockExtWorkbench,
	undockExtWorkbench,
} from '../../../../../../agent-chat/src/extensions/extWorkbenchDockRuntime';
import {
	startExtHostSession,
	stopExtHostSession,
} from '../../../../../../agent-chat/src/extensions/extHostRuntime';

/** 扩展宿主 workbench 停靠占位 */
export const ExtWorkbenchDock = memo(function ExtWorkbenchDock() {
	useEffect(() => {
		// info 进入编辑器布局：先停靠占位，再引导（或复用）宿主会话；失败仅降级扩展能力
		dockExtWorkbench();
		void startExtHostSession().catch((error: unknown) => {
			console.warn('[ext-host] 扩展宿主会话启动失败，降级:', error);
		});
		// info 离开编辑器布局：收回容器并停止会话（注销扩展、停激活订阅），下次进入重新引导
		return () => {
			undockExtWorkbench();
			void stopExtHostSession().catch(() => undefined);
		};
	}, []);
	return <div id="yuna-ext-workbench-dock" aria-hidden="true" />;
});
