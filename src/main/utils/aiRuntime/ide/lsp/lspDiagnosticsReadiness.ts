/**
 * lspDiagnosticsReadiness — 诊断可信度判定纯核心。
 *
 * 主进程 TS 语言服务在缺少工程上下文时（未打开工作区 / tsconfig 未加载成功 / 文档未进入
 * 同步快照）产出的语义诊断不可信，常见为模块解析类误报（找不到模块、找不到名字等）。
 * 本模块给出「诊断是否可下发」的判定与抑制原因，供编辑后回注与 agent 工具在未就绪时静默，
 * 从机制上避免把不可信诊断当作真实错误反馈给模型或用户。
 */

/** 诊断链路的工程上下文快照（由语言服务 worker 上报） */
export interface LspDiagnosticsContext {
	/** 是否已打开工作区（worker 侧已锁定 workspace root） */
	workspaceOpen: boolean;
	/** 是否成功加载项目 tsconfig；回落宽松默认选项时为 false */
	configLoaded: boolean;
	/** 被查询文档是否已进入同步快照（或磁盘可读） */
	documentSynced: boolean;
}

/** 可信度判定结果 */
export type LspDiagnosticsTrust =
	| 'trusted'
	| 'no-workspace'
	| 'no-project-config'
	| 'document-not-synced';

/** 各抑制原因的可读文案（供工具输出与日志） */
const SUPPRESSION_REASON: Record<Exclude<LspDiagnosticsTrust, 'trusted'>, string> = {
	'no-workspace': 'no workspace open',
	'no-project-config': 'project tsconfig not loaded',
	'document-not-synced': 'document not synced',
};

/** 上下文缺失时的兜底（worker 未上报 context 时按「工程未就绪」处理，宁可静默不可误报） */
export const UNREADY_DIAGNOSTICS_CONTEXT: LspDiagnosticsContext = {
	workspaceOpen: false,
	configLoaded: false,
	documentSynced: false,
};

/** 预热窗口内的弱提示（agent 诊断快速路径：不阻塞等待预热完成，引导稍后重试） */
export const LSP_WARMING_HINT =
	'lsp diagnostics warming up: language service is initializing (takes a few seconds); retry this call shortly — it will be fast once warm.';

/** 判定诊断可信度（顺序：工作区 → 工程配置 → 文档同步，返回首个不满足项） */
export function evaluateDiagnosticsTrust(ctx: LspDiagnosticsContext): LspDiagnosticsTrust {
	if (!ctx.workspaceOpen) {
		return 'no-workspace';
	}
	if (!ctx.configLoaded) {
		return 'no-project-config';
	}
	if (!ctx.documentSynced) {
		return 'document-not-synced';
	}
	return 'trusted';
}

/** 是否允许下发/回注诊断（仅 trusted 允许） */
export function shouldEmitLspDiagnostics(trust: LspDiagnosticsTrust): boolean {
	return trust === 'trusted';
}

/** 抑制原因文案（可信时返回 null） */
export function describeDiagnosticsSuppression(trust: LspDiagnosticsTrust): string | null {
	return trust === 'trusted' ? null : SUPPRESSION_REASON[trust];
}
