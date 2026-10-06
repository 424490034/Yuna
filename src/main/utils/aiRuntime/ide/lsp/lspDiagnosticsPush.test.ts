/**
 * @jest-environment node
 */
/**
 * lspDiagnosticsPush 单测：诊断事件 → 全窗口 IPC 广播的纯逻辑验证。
 * 不触碰真实 electron：窗口集合以 fake window 注入，服务以 stub onDiagnostics 注入。
 */
import { pushDiagnosticsToWindows } from './lspDiagnosticsPush';
import type { MonacoDiagnosticDto } from './lspResultMapping';

/** 构造 fake 窗口：记录 send 调用，可指定存活/抛错行为 */
function fakeWindow(behavior: { destroyed?: boolean; throwOnSend?: Error } = {}) {
	const sent: unknown[] = [];
	return {
		sent,
		isDestroyed: () => behavior.destroyed ?? false,
		webContents: {
			isDestroyed: () => false,
			send: (channel: string, payload: unknown) => {
				if (behavior.throwOnSend) {
					throw behavior.throwOnSend;
				}
				sent.push({ channel, payload });
			},
		},
	};
}

/** 诊断样例（Monaco 形状，1 起始） */
const DIAG: MonacoDiagnosticDto[] = [
	{ line: 1, character: 5, endLine: 1, endCharacter: 9, message: 'boom', severity: 'error' },
];

/** 广播通道名（与生产常量一致） */
const CHANNEL = 'yuna-shell:lspDiagnostics';

describe('lspDiagnosticsPush', () => {
	it('把诊断广播到全部存活窗口（载荷含 uri 与诊断数组）', () => {
		const winA = fakeWindow();
		const winB = fakeWindow();
		const error = pushDiagnosticsToWindows('file:///d/ws/a.py', DIAG, [winA, winB] as never);
		expect(error).toBeNull();
		expect(winA.sent).toHaveLength(1);
		expect(winB.sent).toHaveLength(1);
		expect(winA.sent[0]).toMatchObject({
			channel: CHANNEL,
			payload: { uri: 'file:///d/ws/a.py', diagnostics: DIAG },
		});
	});

	it('已销毁窗口被跳过且不报错', () => {
		const alive = fakeWindow();
		const dead = fakeWindow({ destroyed: true });
		const error = pushDiagnosticsToWindows('file:///d/ws/a.py', DIAG, [dead, alive] as never);
		expect(error).toBeNull();
		expect(dead.sent).toHaveLength(0);
		expect(alive.sent).toHaveLength(1);
	});

	it('单窗口发送异常不阻断其余窗口，并返回首个错误', () => {
		const boom = new Error('send failed');
		const bad = fakeWindow({ throwOnSend: boom });
		const good = fakeWindow();
		const error = pushDiagnosticsToWindows('file:///d/ws/a.py', DIAG, [bad, good] as never);
		expect(error).toBe(boom);
		expect(good.sent).toHaveLength(1);
	});
});
