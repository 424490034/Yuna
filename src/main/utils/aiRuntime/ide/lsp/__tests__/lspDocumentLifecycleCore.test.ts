/**
 * @jest-environment node
 */
import {
	decideDiskReconcile,
	documentTextSignature,
	shouldCloseIdleDocument,
} from '../lspDocumentLifecycleCore';

describe('shouldCloseIdleDocument', () => {
	it('超过空闲阈值且无在途写入时关闭', () => {
		expect(
			shouldCloseIdleDocument({ lastUsedAt: 1000, now: 1000 + 60000, idleMs: 60000, pendingDiskWrite: false })
		).toBe(true);
	});

	it('未达阈值或存在在途写入时保持打开', () => {
		expect(
			shouldCloseIdleDocument({ lastUsedAt: 1000, now: 1000 + 59999, idleMs: 60000, pendingDiskWrite: false })
		).toBe(false);
		expect(
			shouldCloseIdleDocument({ lastUsedAt: 1000, now: 1000 + 600000, idleMs: 60000, pendingDiskWrite: true })
		).toBe(false);
	});
});

describe('decideDiskReconcile', () => {
	it('磁盘缺失时按开关决定关闭', () => {
		expect(
			decideDiskReconcile({
				pendingDiskWrite: false,
				disk: { kind: 'missing' },
				overlayText: 'a',
				closeOnMissing: true,
			})
		).toBe('didClose');
		expect(
			decideDiskReconcile({
				pendingDiskWrite: false,
				disk: { kind: 'missing' },
				overlayText: 'a',
				closeOnMissing: false,
			})
		).toBe('none');
	});

	it('在途写入或不可读时不改动服务器副本', () => {
		expect(
			decideDiskReconcile({
				pendingDiskWrite: true,
				disk: { kind: 'text', text: 'b' },
				overlayText: 'a',
				closeOnMissing: true,
			})
		).toBe('none');
		expect(
			decideDiskReconcile({
				pendingDiskWrite: false,
				disk: { kind: 'unreadable', error: 'EACCES' },
				overlayText: 'a',
				closeOnMissing: true,
			})
		).toBe('none');
	});

	it('文本一致时不投递，差异时投递 didChange', () => {
		expect(
			decideDiskReconcile({
				pendingDiskWrite: false,
				disk: { kind: 'text', text: 'a' },
				overlayText: 'a',
				closeOnMissing: true,
			})
		).toBe('none');
		expect(
			decideDiskReconcile({
				pendingDiskWrite: false,
				disk: { kind: 'text', text: 'b' },
				overlayText: 'a',
				closeOnMissing: true,
			})
		).toBe('didChange');
	});
});

describe('documentTextSignature', () => {
	it('相同文本签名一致，差异文本签名不同', () => {
		expect(documentTextSignature('hello')).toBe(documentTextSignature('hello'));
		expect(documentTextSignature('hello')).not.toBe(documentTextSignature('hello!'));
	});
});
