/** 组合器附件流式上传：分段写入、发布、取消清理。 */
// info electron app.getPath 使用测试临时 userData
let mockUserData = '';
jest.mock('electron', () => ({
	app: { getPath: jest.fn(() => mockUserData) },
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	appendComposerAttachmentUpload,
	beginComposerAttachmentUpload,
	cancelComposerAttachmentUpload,
	finishComposerAttachmentUpload,
	resetComposerAttachmentUploadsForTest,
} from '../composerAttachmentUpload';
import { resolveYunaAttachmentAbsPath } from '../yunaImageAttachmentCore';

let root = '';

beforeAll(async () => {
	root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-stream-upload-'));
	mockUserData = root;
});

afterEach(async () => {
	await resetComposerAttachmentUploadsForTest();
});

afterAll(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

interface UploadSuccess {
	ok: true;
	relPath: string;
	attachmentId: string;
	imageMeta?: unknown;
}

describe('composerAttachmentUpload', () => {
	it('分块写入临时文件并在完成后原子发布与签发身份', async () => {
		const begun = await beginComposerAttachmentUpload('notes.txt');
		expect((await appendComposerAttachmentUpload(begun.uploadId, Buffer.from('hello '))).ok).toBe(true);
		const appended = await appendComposerAttachmentUpload(begun.uploadId, new Uint8Array(Buffer.from('world')));
		expect(appended).toEqual({ ok: true, receivedBytes: 11 });
		const finished = await finishComposerAttachmentUpload(begun.uploadId);
		expect(finished.ok).toBe(true);
		const success = finished as UploadSuccess;
		const abs = resolveYunaAttachmentAbsPath(path.join(root, 'yuna-ide-attachments'), success.relPath);
		expect(abs).not.toBeNull();
		expect(await fs.readFile(abs as string, 'utf8')).toBe('hello world');
		expect(success.attachmentId).toMatch(/^[0-9a-f-]{36}$/);
	});

	it('取消上传会关闭句柄并清理临时文件', async () => {
		const begun = await beginComposerAttachmentUpload('cancel.bin');
		await appendComposerAttachmentUpload(begun.uploadId, Buffer.from('part'));
		await cancelComposerAttachmentUpload(begun.uploadId);
		const incoming = path.join(root, 'yuna-ide-attachments', '.incoming');
		expect(await fs.readdir(incoming)).toEqual([]);
	});
});
