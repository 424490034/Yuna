import { memo, useState } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import type { XdevRenderDispatch } from '../../../../types/xdevDispatch';

/** 设备调用结果预览字符预算（展开前） */
const ARGS_PREVIEW_CHARS = 300;

/** 卡片容器（设备调用投影：xd:// 主题） */
const XdevCard = styled.div`
	border: 1px solid ${Color.BorderColor};
	border-radius: 6px;
	margin: 4px 0;
	overflow: hidden;
	background: ${Color.Background};
`;

/** 头部按钮（点击展开参数详情） */
const XdevHeader = styled.button`
	display: flex;
	align-items: center;
	gap: 8px;
	width: 100%;
	padding: 6px 10px;
	border: none;
	background: transparent;
	cursor: pointer;
	font-size: ${FontSize.Small};
	color: ${Color.TextPrimary};
	text-align: left;
`;

/** 设备名标签（等宽突出） */
const XdevName = styled.span`
	font-family: monospace;
	font-weight: ${FontWeight.Medium};
	color: ${Color.Primary};
	white-space: nowrap;
`;

/** tier 徽标（read 免审 / write 审批 / exec 特权） */
const TierBadge = styled.span<{ $tone: 'read' | 'write' | 'exec' }>`
	padding: 1px 6px;
	border-radius: 4px;
	font-size: ${FontSize.XXSmall};
	font-weight: ${FontWeight.Medium};
	color: var(--void-bg-0);
	background: ${({ $tone }) =>
		$tone === 'read'
			? 'var(--void-status-success)'
			: $tone === 'write'
				? 'var(--void-status-warning)'
				: 'var(--void-status-error)'};
	white-space: nowrap;
`;

/** 形态标记（execute/help） */
const ModeTag = styled.span`
	font-size: ${FontSize.XXSmall};
	color: ${Color.TextSecondary};
	white-space: nowrap;
`;

/** 折叠体（参数 JSON 详情） */
const XdevBody = styled.pre`
	margin: 0;
	padding: 8px 10px;
	border-top: 1px solid ${Color.BorderColor};
	background: ${Color.Background};
	font-size: ${FontSize.Small};
	line-height: 1.5;
	overflow: auto;
	max-height: 240px;
	white-space: pre-wrap;
	word-break: break-all;
`;

type Props = {
	/** 设备派发元数据（write 工具结果 details.xdev） */
	xdev: XdevRenderDispatch;
	/** 执行状态（pending=执行中 / ok / err） */
	status: 'pending' | 'ok' | 'err';
};

/**
 * 设备调用投影卡：标题 xd://<name> + tier 徽标 + 形态标记 + 折叠 JSON args。
 * 流式期间 content 是 JSON args 原文——本卡绝不渲染该原文（防泄漏），
 * 仅显示设备名与 args 键名骨架；help 形态展示文档结果全文。
 */
export const XdevToolCallCard = memo(function XdevToolCallCard({ xdev, status }: Props) {
	/** 展开态（args 详情可见性） */
	const [expanded, setExpanded] = useState(false);
	// info help 形态：结果是设备文档（非敏感 args），可直接展示
	const isHelp = xdev.mode === 'help';
	// info 参数骨架：仅键名列表（流式/折叠态不渲染值，防 JSON args 原文泄漏）
	const argKeys = xdev.args ? Object.keys(xdev.args) : [];
	const argsPreview = JSON.stringify(xdev.args ?? {}, null, 2);
	const truncated =
		!expanded && !isHelp && argsPreview.length > ARGS_PREVIEW_CHARS
			? `${argsPreview.slice(0, ARGS_PREVIEW_CHARS)}\n... (truncated)`
			: argsPreview;
	return (
		<XdevCard>
			<XdevHeader type="button" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded}>
				<XdevName>{`xd://${xdev.tool}`}</XdevName>
				{xdev.tier && <TierBadge $tone={xdev.tier}>{xdev.tier}</TierBadge>}
				<ModeTag>{isHelp ? 'docs' : 'execute'}</ModeTag>
				{!isHelp && argKeys.length > 0 && (
					<span title={argKeys.join(', ')}>{argKeys.length} args</span>
				)}
				{status === 'pending' && <span>⏳</span>}
				{status === 'ok' && <span>✓</span>}
				{status === 'err' && <span>✗</span>}
			</XdevHeader>
			{expanded && (
				<XdevBody>
					{isHelp ? '(device docs — see result text)' : truncated}
				</XdevBody>
			)}
		</XdevCard>
	);
});
