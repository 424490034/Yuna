/** 渲染层大附件流式上传适配器测试。 */
// @jest-environment jsdom
import { uploadComposerAttachmentFile } from '../../../../../../agent-chat/src/utils/dshComposerFileUpload';

interface UploadCall {
	channel: string;
	payload: Record<string, unknown>;
}

describe('dshComposerFileUpload', () => {
	it('按块发送 File 并返回主进程附件身份', async () => {
		const calls: UploadCall[] = [];
		const invoke = jest.fn(async (channel: string, payload: Record<string, unknown>) => {
			calls.push({ channel, payload });
			if (channel === 'workspace:beginAttachmentUpload') return { ok: true, uploadId: 'upload-1' };
			if (channel === 'workspace:appendAttachmentUpload') {
				const chunkLength = atob(String(payload.chunkBase64 ?? '')).length;
				const previous = calls
					.filter((call) => call.channel === 'workspace:appendAttachmentUpload')
					.slice(0, -1)
					.reduce((sum, call) => sum + atob(String(call.payload.chunkBase64 ?? '')).length, 0);
				return { ok: true, receivedBytes: previous + chunkLength };
			}
			if (channel === 'workspace:finishAttachmentUpload') {
				return { ok: true, relPath: '.yuna/ide-attachments/a.txt', attachmentId: 'id-1', source: 'uploaded-attachment', name: 'a.txt' };
			}
			return { ok: true };
		});
		Object.defineProperty(window, 'yunaShell', { value: { invoke }, configurable: true });
		const file = new File([new Uint8Array(20_000)], 'a.txt', { type: 'text/plain' });
		const result = await uploadComposerAttachmentFile(file);
		expect(result.ok).toBe(true);
		expect(result.attachmentId).toBe('id-1');
		expect(invoke.mock.calls.some(([channel]) => channel === 'workspace:appendAttachmentUpload')).toBe(true);
		expect(invoke.mock.calls.some(([channel]) => channel === 'workspace:saveAttachment')).toBe(false);
		Object.defineProperty(window, 'yunaShell', { value: undefined, configurable: true });
	});
});
