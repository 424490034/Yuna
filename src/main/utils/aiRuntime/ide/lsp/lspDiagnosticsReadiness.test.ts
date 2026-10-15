/**
 * lspDiagnosticsReadiness 测试 — 可信度判定、抑制原因与下发门禁
 */
import {
	describeDiagnosticsSuppression,
	evaluateDiagnosticsTrust,
	shouldEmitLspDiagnostics,
	UNREADY_DIAGNOSTICS_CONTEXT,
} from './lspDiagnosticsReadiness';

describe('evaluateDiagnosticsTrust', () => {
	it('三项齐备 → trusted', () => {
		expect(
			evaluateDiagnosticsTrust({ workspaceOpen: true, configLoaded: true, documentSynced: true }),
		).toBe('trusted');
	});

	it('未打开工作区 → no-workspace（优先级最高）', () => {
		expect(
			evaluateDiagnosticsTrust({ workspaceOpen: false, configLoaded: false, documentSynced: false }),
		).toBe('no-workspace');
	});

	it('tsconfig 未加载 → no-project-config', () => {
		expect(
			evaluateDiagnosticsTrust({ workspaceOpen: true, configLoaded: false, documentSynced: true }),
		).toBe('no-project-config');
	});

	it('文档未同步 → document-not-synced', () => {
		expect(
			evaluateDiagnosticsTrust({ workspaceOpen: true, configLoaded: true, documentSynced: false }),
		).toBe('document-not-synced');
	});

	it('兜底上下文（worker 未上报）按未就绪处理', () => {
		expect(evaluateDiagnosticsTrust(UNREADY_DIAGNOSTICS_CONTEXT)).toBe('no-workspace');
	});
});

describe('shouldEmitLspDiagnostics', () => {
	it('仅 trusted 允许下发', () => {
		expect(shouldEmitLspDiagnostics('trusted')).toBe(true);
		expect(shouldEmitLspDiagnostics('no-workspace')).toBe(false);
		expect(shouldEmitLspDiagnostics('no-project-config')).toBe(false);
		expect(shouldEmitLspDiagnostics('document-not-synced')).toBe(false);
	});
});

describe('describeDiagnosticsSuppression', () => {
	it('可信时无抑制原因', () => {
		expect(describeDiagnosticsSuppression('trusted')).toBeNull();
	});

	it('各未就绪原因为可读文案', () => {
		expect(describeDiagnosticsSuppression('no-workspace')).toBe('no workspace open');
		expect(describeDiagnosticsSuppression('no-project-config')).toBe('project tsconfig not loaded');
		expect(describeDiagnosticsSuppression('document-not-synced')).toBe('document not synced');
	});
});
