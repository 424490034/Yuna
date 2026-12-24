import { memo, useState } from 'react';
import type { XdevRenderDispatch } from '../../vendor/renderer/packages/ide/src/types/xdevDispatch';

/** 设备调用结果预览字符预算（展开前） */
const ARGS_PREVIEW_CHARS = 300;

type Props = {
	/** 设备派发元数据（write 工具结果 details.xdev） */
	xdev: XdevRenderDispatch;
	/** 执行状态（pending=执行中 / ok / err） */
	status: 'pending' | 'ok' | 'err';
};

/** 状态符号展示字符（与工具卡状态语义一致） */
const STATUS_GLYPH: Record<Props['status'], string> = {
	pending: '⏳',
	ok: '✓',
	err: '✗',
};

/**
 * 设备调用投影卡：标题 xd://<name> + tier 徽标 + 形态标记 + 折叠 JSON args。
 * 流式期间 content 是 JSON args 原文——本卡绝不渲染该原文（防泄漏），
 * 仅显示设备名与 args 键名骨架；help 形态展示文档结果全文。
 * 视觉与 ref-tool-card 一致，全部类名见 styles/index.css 的 ref-xdev-card*。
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
		<div className="ref-xdev-card">
			<button
				type="button"
				className="ref-xdev-card-header"
				onClick={() => setExpanded((e) => !e)}
				aria-expanded={expanded}
			>
				<span className="ref-xdev-card-name">{`xd://${xdev.tool}`}</span>
				{xdev.tier && (
					<span className={`ref-xdev-card-tier ref-xdev-card-tier--${xdev.tier}`}>{xdev.tier}</span>
				)}
				<span className="ref-xdev-card-meta">{isHelp ? 'docs' : 'execute'}</span>
				{!isHelp && argKeys.length > 0 && (
					<span className="ref-xdev-card-meta" title={argKeys.join(', ')}>
						{argKeys.length} args
					</span>
				)}
				<span className={`ref-xdev-card-status ref-xdev-card-status--${status}`}>
					{STATUS_GLYPH[status]}
				</span>
			</button>
			{expanded && (
				<pre className="ref-xdev-card-body">
					{isHelp ? '(device docs — see result text)' : truncated}
				</pre>
			)}
		</div>
	);
});
