/**
 * Harness 对话视图事件卡：引擎事件 → 时间线窄条卡片
 * 决策卡（开工单/未开工单 + 理由）、工单进度卡（阶段徽标 + 执行会话展开）、
 * 澄清互动卡（human_action 提问 → 对话流回答）、结果卡、健康/错误行
 */
import type { EngineEventDto } from '../../../../../../../../shared/ide/superagent/dto';
import {
	renderSaReasonText,
	type SaReason,
} from '../../../../../../../../shared/ide/superagent/codes';
import type { YunaShellAPI } from '../../../yuna/types/yunaShell';
import { HarnessClarifyCard } from './HarnessClarifyCard';
import { HarnessWorkerSessionPanel } from './HarnessWorkerSessionPanel';

/** 事件卡属性 */
export interface HarnessEventCardProps {
	/** 引擎事件 */
	event: EngineEventDto;
	/** 打开控制台执行页（工单卡跳转） */
	onOpenExecution?: () => void;
	/** shell 通道（worker 会话面板订阅用） */
	shell?: YunaShellAPI | undefined;
	/** 工单 → worker 线程 id 映射（GET sessions 提供） */
	workerThreadById?: Map<string, string>;
	/** 执行会话是否展开（折叠态持久化在外层） */
	expanded?: boolean;
	/** 切换执行会话展开 */
	onToggle?: () => void;
}

/** 读取载荷字符串字段 */
const asString = (payload: Record<string, unknown>, key: string): string => {
	const value = payload[key];
	return typeof value === 'string' ? value : '';
};

/** 报告状态 → 中文徽标（人不看内部状态码） */
const REPORT_STATE_LABELS: Record<string, string> = {
	progress: '进行中',
	waiting: '等待回答',
	ready: '已完成待确认',
	blocked: '受阻',
	failed: '失败',
	dropped: '已放弃',
};

/** 渲染理由数组为人话文本（空返回空串） */
function reasonTextOf(payload: Record<string, unknown>): string {
	const raw = payload.reason;
	if (!Array.isArray(raw)) {
		return '';
	}
	return renderSaReasonText(raw as SaReason[]);
}

/** 工单卡（可展开执行会话）属性 */
interface TicketCardProps {
	/** 徽标文本 */
	badge: string;
	/** 摘要正文 */
	body: string;
	/** 附加说明行 */
	sub?: string;
	/** 工单 id（worker 会话展开用） */
	ticketId: string;
	/** worker 线程 id */
	workerThreadId?: string;
	/** shell 通道 */
	shell?: YunaShellAPI | undefined;
	/** 打开控制台执行页 */
	onOpenExecution?: () => void;
	/** 语义色类（is-accept / is-progress / is-result） */
	tone: string;
	/** 执行会话是否展开 */
	expanded: boolean;
	/** 切换展开 */
	onToggle: () => void;
}

/** 工单卡：默认一行（徽标 + 摘要），可展开只读执行会话 */
function TicketCard({
	badge,
	body,
	sub,
	ticketId,
	workerThreadId,
	shell,
	onOpenExecution,
	tone,
	expanded,
	onToggle,
}: TicketCardProps) {
	return (
		<div className={`harness-evcard ${tone}`}>
			<div className="harness-evcard-line">
				<span className="harness-evcard-kind">{badge}</span>
				<span className="harness-evcard-body">{body || '（无摘要）'}</span>
				<button
					type="button"
					className="harness-evcard-link"
					aria-expanded={expanded}
					onClick={onToggle}
				>
					{expanded ? '收起执行会话' : '执行会话'}
				</button>
				{onOpenExecution ? (
					<button type="button" className="harness-evcard-link" onClick={onOpenExecution}>
						去执行页
					</button>
				) : null}
			</div>
			{sub ? <span className="harness-evcard-sub">{sub}</span> : null}
			{expanded ? (
				<HarnessWorkerSessionPanel
					shell={shell}
					threadId={workerThreadId}
					ticketTitle={body || ticketId}
				/>
			) : null}
		</div>
	);
}

/** Harness 对话视图事件卡 */
export function HarnessEventCard({
	event,
	onOpenExecution,
	shell,
	workerThreadById,
	expanded = false,
	onToggle,
}: HarnessEventCardProps) {
	const { payload } = event;
	// info 决策卡：开工单（含目标范围与理由）/ 未开工单（灰条 + 理由，不静默）
	if (event.kind === 'decision-recorded') {
		const kind = asString(payload, 'kind');
		const reason = reasonTextOf(payload);
		if (kind === 'accept') {
			return (
				<div className="harness-evcard is-accept">
					<span className="harness-evcard-kind">已开工单</span>
					<span className="harness-evcard-body">{asString(payload, 'title') || '（未命名工单）'}</span>
					{asString(payload, 'scope') ? (
						<span className="harness-evcard-sub">范围：{asString(payload, 'scope')}</span>
					) : null}
					{reason ? <span className="harness-evcard-sub">理由：{reason}</span> : null}
					{onOpenExecution ? (
						<button type="button" className="harness-evcard-link" onClick={onOpenExecution}>
							去执行页
						</button>
					) : null}
				</div>
			);
		}
		return (
			<div className="harness-evcard is-muted">
				<span className="harness-evcard-kind">已评估，未开工单</span>
				{reason ? <span className="harness-evcard-body">{reason}</span> : null}
				<span className="harness-evcard-sub">如需处理请在对话中补充说明或去控制台查看候选</span>
			</div>
		);
	}
	// info 工单进度卡：报告状态徽标 + 摘要 + 提问（澄清互动卡）+ 执行会话展开
	if (event.kind === 'ticket-updated') {
		const state = asString(payload, 'state');
		const question = asString(payload, 'question');
		return (
			<div className="harness-evcard is-progress">
				<TicketCard
					tone="is-inner"
					badge={`工单进展 · ${REPORT_STATE_LABELS[state] ?? state}`}
					body={asString(payload, 'summary')}
					ticketId={event.subject}
					workerThreadId={workerThreadById?.get(event.subject)}
					shell={shell}
					onOpenExecution={onOpenExecution}
					expanded={expanded}
					onToggle={onToggle ?? (() => undefined)}
				/>
				{question ? <HarnessClarifyCard ticketId={event.subject} question={question} /> : null}
			</div>
		);
	}
	// info 结果卡：终态 + 结果摘要 + 执行会话展开
	if (event.kind === 'ticket-ended') {
		const byHuman = asString(payload, 'by') === 'human';
		return (
			<TicketCard
				tone="is-result"
				badge={`工单结束 · ${asString(payload, 'outcome')}`}
				body={asString(payload, 'summary')}
				sub={byHuman ? '由你停止' : '执行器完成'}
				ticketId={event.subject}
				workerThreadId={workerThreadById?.get(event.subject)}
				shell={shell}
				onOpenExecution={onOpenExecution}
				expanded={expanded}
				onToggle={onToggle ?? (() => undefined)}
			/>
		);
	}
	// info 开工单事件（decision accept 同帧到达；此卡只兜底）
	if (event.kind === 'ticket-created') {
		return (
			<TicketCard
				tone="is-accept"
				badge="开工单"
				body={asString(payload, 'title') || event.subject}
				ticketId={event.subject}
				workerThreadId={workerThreadById?.get(event.subject)}
				shell={shell}
				onOpenExecution={onOpenExecution}
				expanded={expanded}
				onToggle={onToggle ?? (() => undefined)}
			/>
		);
	}
	// info 健康异常 / 运行错误：muted 错误行
	return (
		<div className="harness-evcard is-error">
			<span className="harness-evcard-kind">{event.kind}</span>
			<span className="harness-evcard-body">{asString(payload, 'detail') || event.subject}</span>
		</div>
	);
}
