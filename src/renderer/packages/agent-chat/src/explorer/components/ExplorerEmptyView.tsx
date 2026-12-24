/**
 * ExplorerEmptyView — 资源管理器空态视图：空目录提示与失联 folder 灰态提示。
 */

import styled from 'styled-components';
import { Color } from '../../vendor/renderer/packages/ide/src/styles/Color';

/** 空态容器（占满树区域，文本起始位置与行首一致） */
const EmptyWrap = styled.div<{ missing: boolean }>`
	padding: 4px 16px;
	font-size: 13px;
	color: ${(p) => (p.missing ? Color.TextSecondary : Color.TextDesc)};
	user-select: none;
`;

/** 组件 props：text=提示文案、missing=失联降级态（灰暗区分） */
export type ExplorerEmptyViewProps = {
	text: string;
	missing: boolean;
};

/**
 * 空态视图。
 * @param p text/missing
 */
export function ExplorerEmptyView({ text, missing }: ExplorerEmptyViewProps) {
	return (
		<EmptyWrap missing={missing} role="status">
			{text}
		</EmptyWrap>
	);
}
