/**
 * 终端运行时共享能力（粘贴行为、备用屏判定、响铃）。
 *
 * 终端窗口与编辑器 PTY 共用本实现，原两处同名模块仅做兼容转发。
 */

// 粘贴行为相关设置（结构兼容 TerminalAppSettings 子集）
type PasteBehaviorSettings = {
	trimWhitespaceOnPaste: boolean;
	warnOnMultilinePaste: boolean;
};

// 终端实例的最小结构约束（仅读取备用屏状态）
type TerminalLike = {
	buffer: {
		active: {
			type: string;
		};
	};
};

// 响铃复用的音频上下文（惰性创建）
let bellAudioContext: AudioContext | null = null;

// 归一化粘贴文本并按设置处理换行/空白与多行确认
export async function prepareTerminalPasteText(
	text: string,
	settings: PasteBehaviorSettings,
	alternateScreenActive: boolean,
	confirmPaste: (preview: string) => Promise<boolean> | boolean
): Promise<string | null> {
	let next = normalizeTerminalLineEndings(text);

	if (settings.trimWhitespaceOnPaste && hasSingleTrailingLineBreak(next)) {
		next = next.slice(0, -1);
	}

	const hasMultipleLines = next.includes('\r') || next.includes('\n');
	if (!alternateScreenActive) {
		if (hasMultipleLines && settings.warnOnMultilinePaste) {
			const confirmed = await confirmPaste(toPastePreview(next));
			if (!confirmed) {
				return null;
			}
		} else if (settings.trimWhitespaceOnPaste) {
			next = next.trimEnd();
			if (!next.includes('\r') && !next.includes('\n')) {
				next = next.trimStart();
			}
		}
	}

	return next;
}

// 判断终端是否处于备用屏（全屏程序）
export function isTerminalAlternateScreen(term: TerminalLike): boolean {
	return term.buffer.active.type === 'alternate';
}

// 播放短促响铃；无音频能力时静默跳过
export function playAudibleTerminalBell(): void {
	if (typeof window === 'undefined') {
		return;
	}
	const AudioCtor =
		window.AudioContext ||
		(window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!AudioCtor) {
		return;
	}
	try {
		if (!bellAudioContext) {
			bellAudioContext = new AudioCtor();
		}
		const ctx = bellAudioContext;
		if (ctx.state === 'suspended') {
			void ctx.resume().catch(() => {
				/* ignore */
			});
		}
		const oscillator = ctx.createOscillator();
		const gain = ctx.createGain();
		const now = ctx.currentTime;

		oscillator.type = 'sine';
		oscillator.frequency.setValueAtTime(880, now);
		gain.gain.setValueAtTime(0.0001, now);
		gain.gain.exponentialRampToValueAtTime(0.035, now + 0.01);
		gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

		oscillator.connect(gain);
		gain.connect(ctx.destination);
		oscillator.start(now);
		oscillator.stop(now + 0.14);
	} catch {
		/* ignore */
	}
}

// 统一换行为终端可识别的 CR
function normalizeTerminalLineEndings(text: string): string {
	return text.replace(/\r\n/g, '\n').replace(/\n/g, '\r');
}

// 判断文本是否仅末尾带一个换行
function hasSingleTrailingLineBreak(text: string): boolean {
	const lastChar = text.at(-1);
	if (lastChar !== '\r' && lastChar !== '\n') {
		return false;
	}
	const body = text.slice(0, -1);
	return !body.includes('\r') && !body.includes('\n');
}

// 生成用于确认弹窗的可读预览（CR 转 LF）
function toPastePreview(text: string): string {
	return text.replace(/\r/g, '\n');
}
