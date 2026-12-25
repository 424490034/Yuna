/**
 * 门控状态（检查中 / 未配置 / 不可用）下的窗口外壳：保留拖动条与窗口操作菜单。
 *
 * 就绪状态由工作区自带的顶部拖动区与 RailNav 内的窗口操作菜单承载，本组件不参与。
 */
import type { ReactElement } from 'react';
import styled from 'styled-components';
import { WindowActionsMenu } from './WindowActionsMenu';

/** 顶部透明拖动条 */
const DragStrip = styled.div`
	position: fixed;
	inset: 0 0 auto 0;
	height: 28px;
	-webkit-app-region: drag;
	z-index: 40;
`;

/** 左下角窗口操作菜单锚点 */
const Corner = styled.div`
	position: fixed;
	left: 12px;
	bottom: 12px;
	z-index: 45;
`;

/** 门控状态窗口外壳 */
export function LocalLlmGateChrome(): ReactElement {
	return (
		<>
			<DragStrip data-local-llm-drag-region aria-hidden="true" />
			<Corner>
				<WindowActionsMenu />
			</Corner>
		</>
	);
}
