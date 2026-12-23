/** 组合器附件 Hook：重复提交同名 File 对象只发起一次流式上传。 */
// @jest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { useComposerAttachments } from '../../../../../../agent-chat/src/hooks/useComposerAttachments';
import { uploadComposerAttachmentFile } from '../../../../../../agent-chat/src/utils/dshComposerFileUpload';

jest.mock('../../../../../../agent-chat/src/utils/dshComposerFileUpload', () => ({
	uploadComposerAttachmentFile: jest.fn(),
}));

const uploadMock = uploadComposerAttachmentFile as jest.MockedFunction<typeof uploadComposerAttachmentFile>;

function makeParams() {
	return {
		shell: { getPathForFile: () => null } as unknown as NonNullable<Window['yunaShell']>,
		workspace: '/tmp/workspace',
		allowWithoutWorkspace: false,
		t: ((key: string) => key) as unknown as TFunction,
		flashComposerAttachErr: jest.fn(),
		composerRichBottomRef: { current: null },
		composerRichHeroRef: { current: null },
		setComposerSegments: jest.fn(),
		mcpServers: [],
		setMcpServers: jest.fn(),
		setMcpStatuses: jest.fn(),
		plusMenuOpen: false,
	};
}

describe('useComposerAttachments', () => {
	afterEach(() => uploadMock.mockReset());

	it('同一 File 并发提交复用同一上传任务', async () => {
		uploadMock.mockResolvedValue({
			ok: true,
			relPath: '.yuna/ide-attachments/a.txt',
			attachmentId: 'id-1',
			source: 'uploaded-attachment',
			name: 'a.txt',
		});
		const { result } = renderHook(() => useComposerAttachments(makeParams()));
		const file = new File(['content'], 'a.txt', { type: 'text/plain' });
		let first: unknown;
		let second: unknown;
		await act(async () => {
			[first, second] = await Promise.all([
				result.current.persistComposerAttachments([file]),
				result.current.persistComposerAttachments([file]),
			]);
		});
		expect(uploadMock).toHaveBeenCalledTimes(1);
		expect(first).toEqual(second);
		expect((first as Array<{ attachmentId?: string }>)[0]?.attachmentId).toBe('id-1');
	});
});
