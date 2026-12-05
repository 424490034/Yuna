/**
 * 工具结果诊断区：头部徽标展示数量与最高严重度，首屏最多 5 行 + `+N more`。
 *
 * 数据来自 read/write/edit 结果 details.diagnostics（存在才渲染）；空诊断不占位。
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ToolDiagnostic } from '../../../../../../../../shared/ide/toolDiagnostics';
import { defaultT, useI18nOptional } from '../../i18n';
import {
	buildDiagnosticsView,
	formatDiagnosticLocation,
	formatDiagnosticsMore,
} from '../../utils/diagnosticsFormat';

interface Props {
	/** 诊断列表（内核 details 归一化产物，缺失或为空时不渲染） */
	diagnostics?: readonly ToolDiagnostic[];
	/** 打开诊断所在文件（复用结果卡跳转能力） */
	onOpenFile?: (relPath: string, revealLine?: number) => void;
}

/** 诊断位置唯一键（去重后同一键仅一条） */
function diagnosticKey(diagnostic: ToolDiagnostic): string {
	return [
		diagnostic.severity,
		diagnostic.file ?? '',
		diagnostic.line ?? '',
		diagnostic.column ?? '',
		diagnostic.message,
	].join('\u0000');
}

/** 工具结果诊断区 */
export function DiagnosticsSection({ diagnostics, onOpenFile }: Props) {
	const t = useI18nOptional()?.t ?? defaultT;
	/** 诊断展示数据（去重排序 + 首屏截断） */
	const view = useMemo(() => buildDiagnosticsView(diagnostics ?? []), [diagnostics]);
	/** 是否展开全部诊断 */
	const [expanded, setExpanded] = useState(false);
	/** 展开/折叠节流时间戳：防止同一次点击被重复触发 */
	const toggleGuardRef = useRef(0);
	/** 打开文件节流：同一文件行短时间内重复触发只执行一次 */
	const openGuardRef = useRef<{ key: string; at: number } | null>(null);

	/** 展开/折叠切换（250ms 节流） */
	const onToggle = useCallback(() => {
		const now = Date.now();
		if (now - toggleGuardRef.current < 250) {
			return;
		}
		toggleGuardRef.current = now;
		setExpanded((value) => !value);
	}, []);

	/** 打开诊断文件（400ms 内同一位置只触发一次） */
	const onOpen = useCallback(
		(diagnostic: ToolDiagnostic) => {
			if (!onOpenFile || !diagnostic.file) {
				return;
			}
			const key = `${diagnostic.file}:${diagnostic.line ?? ''}`;
			const now = Date.now();
			const previous = openGuardRef.current;
			if (previous && previous.key === key && now - previous.at < 400) {
				return;
			}
			openGuardRef.current = { key, at: now };
			onOpenFile(diagnostic.file, diagnostic.line);
		},
		[onOpenFile],
	);

	// info 无诊断不占位（hooks 之后早退，避免条件调用）
	if (view.total === 0) {
		return null;
	}

	/** 最高严重度（用于徽标配色与文案） */
	const highest = view.highestSeverity ?? 'info';
	/** 最高严重度本地化文案 */
	const highestLabel = t(`agent.diagnostics.severity.${highest}`);
	/** 当前渲染行：折叠态首屏 5 行，展开态全量 */
	const rows = expanded ? view.items : view.visible;

	return (
		<div className="ref-diagnostics" role="region" aria-label={t('agent.diagnostics.title')}>
			<div className="ref-diagnostics-header">
				<span className="ref-diagnostics-title">{t('agent.diagnostics.title')}</span>
				<span
					className={`ref-diagnostics-badge ref-diagnostics-badge--${highest}`}
					title={highestLabel}
				>
					{t('agent.diagnostics.count', { count: view.total })}
				</span>
				<span className="ref-diagnostics-highest">
					{t('agent.diagnostics.highest', { severity: highestLabel })}
				</span>
			</div>
			<ul className="ref-diagnostics-list" role="list">
				{rows.map((diagnostic) => {
					const location = formatDiagnosticLocation(diagnostic);
					const canOpen = Boolean(onOpenFile && diagnostic.file);
					const openTitle = t('agent.diagnostics.openFile', {
						file: location || diagnostic.file || '',
					});
					return (
						<li
							key={diagnosticKey(diagnostic)}
							className={`ref-diagnostics-row ref-diagnostics-row--${diagnostic.severity}`}
						>
							<span className="ref-diagnostics-dot" aria-hidden />
							{canOpen ? (
								<button
									type="button"
									className="ref-diagnostics-open"
									title={openTitle}
									aria-label={openTitle}
									onClick={() => onOpen(diagnostic)}
								>
									<OpenIcon />
								</button>
							) : null}
							{location ? (
								<span className="ref-diagnostics-location" title={location}>
									{location}
								</span>
							) : null}
							<span className="ref-diagnostics-message" title={diagnostic.message}>
								{diagnostic.message}
							</span>
						</li>
					);
				})}
			</ul>
			{!expanded && view.hiddenCount > 0 ? (
				<button type="button" className="ref-diagnostics-more" onClick={onToggle}>
					{formatDiagnosticsMore(view.hiddenCount, t)}
				</button>
			) : null}
			{expanded && view.hiddenCount > 0 ? (
				<button type="button" className="ref-diagnostics-less" onClick={onToggle}>
					{t('agent.diagnostics.less')}
				</button>
			) : null}
		</div>
	);
}

/** 打开文件图标 */
function OpenIcon() {
	return (
		<svg
			width="12"
			height="12"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M14 3h7v7" />
			<path d="M21 3l-9 9" />
			<path d="M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6" />
		</svg>
	);
}
