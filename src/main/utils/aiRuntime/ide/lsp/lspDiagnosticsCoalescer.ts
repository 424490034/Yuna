/**
 * lspDiagnosticsCoalescer — 诊断推送的按 uri 窗口合并。
 *
 * 语言服务器短时间内可能对同一文件连续多次 publishDiagnostics；这里按 uri 收口，
 * 固定窗口内只保留最后一次诊断并在窗口结束时统一投递，定时器数量受已推送 uri 数约束。
 */
import type { MonacoDiagnosticDto } from './lspResultMapping';

/** 待投递诊断项 */
interface PendingDiagnostics {
	/** 窗口内最后一次诊断 */
	diagnostics: MonacoDiagnosticDto[];
	/** 窗口计时器 */
	timer: ReturnType<typeof setTimeout>;
}

/** 诊断合并器构造参数 */
export interface DiagnosticsCoalescerOptions {
	/** 合并窗口（ms） */
	windowMs: number;
	/** 窗口到期投递回调 */
	flush: (uri: string, diagnostics: MonacoDiagnosticDto[]) => void;
}

/** 诊断合并器 */
export class DiagnosticsCoalescer {
	/** 待投递诊断（uri → 项） */
	private readonly pending = new Map<string, PendingDiagnostics>();

	/** 构造参数 */
	private readonly options: DiagnosticsCoalescerOptions;

	constructor(options: DiagnosticsCoalescerOptions) {
		this.options = options;
	}

	/** 收录一次诊断推送；同 uri 窗口内仅更新内容，不新增计时器 */
	push(uri: string, diagnostics: MonacoDiagnosticDto[]): void {
		const existing = this.pending.get(uri);
		if (existing) {
			existing.diagnostics = diagnostics;
			return;
		}
		const timer = setTimeout(() => {
			this.flush(uri);
		}, this.options.windowMs);
		// info 定时器不阻止进程退出
		(timer as { unref?: () => void }).unref?.();
		this.pending.set(uri, { diagnostics, timer });
	}

	/** 立即投递指定 uri 的待处理诊断（窗口到期或强制刷新） */
	flush(uri: string): void {
		const entry = this.pending.get(uri);
		if (!entry) {
			return;
		}
		clearTimeout(entry.timer);
		this.pending.delete(uri);
		this.options.flush(uri, entry.diagnostics);
	}

	/** 丢弃全部待处理诊断并清理计时器（退出 / 重建时使用） */
	dispose(): void {
		for (const entry of this.pending.values()) {
			clearTimeout(entry.timer);
		}
		this.pending.clear();
	}
}
