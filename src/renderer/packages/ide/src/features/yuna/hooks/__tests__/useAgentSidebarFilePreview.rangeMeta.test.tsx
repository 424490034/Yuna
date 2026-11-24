/**
 * useAgentSidebarFilePreview 测试 — 首窗口截断元数据透传（续读游标/总字节/根键/会话序号）。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { useAgentSidebarFilePreview } from '../useAgentSidebarFilePreview';
import type { AgentFilePreviewState } from '../useAgentFileReview';

/** 构造只响应 fs:readTextPreview 的 shell 桩 */
function makeShell(result: Record<string, unknown>): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'fs:readTextPreview') {
			return result;
		}
		return { ok: false, error: `unexpected:${channel}` };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染预览打开 hook 并暴露状态 */
function renderOpener(shell: NonNullable<Window['yunaShell']>) {
	return renderHook(() => {
		const [preview, setPreview] = useState<AgentFilePreviewState | null>(null);
		const requestRef = useRef(0);
		const gitPackRef = useRef({
			gitStatusOk: true,
			gitChangedPaths: [] as string[],
			diffPreviews: {},
		});
		const open = useAgentSidebarFilePreview({
			shell,
			layoutMode: 'agent',
			currentId: null,
			openFileInTab: jest.fn(),
			agentGitPackRef: gitPackRef,
			setAgentRightSidebarView: jest.fn(),
			setAgentRightSidebarOpen: jest.fn(),
			setAgentFilePreview: setPreview,
			agentFilePreviewRequestRef: requestRef,
		});
		return { open, preview };
	});
}

describe('useAgentSidebarFilePreview 大文本元数据', () => {
	it('首窗口截断时透传 truncated/nextOffset/totalBytes/rootKey/previewToken', async () => {
		const shell = makeShell({
			ok: true,
			canReadText: true,
			content: 'AAAA',
			fileSize: 10,
			totalBytes: 10,
			bytesRead: 4,
			truncated: true,
			previewKind: 'large',
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('big.txt', undefined, undefined, { rootKey: 'ref' });
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(preview.truncated).toBe(true);
		expect(preview.nextOffset).toBe(4);
		expect(preview.totalBytes).toBe(10);
		expect(preview.rootKey).toBe('ref');
		expect(typeof preview.previewToken).toBe('number');
		expect(preview.content).toBe('AAAA');
	});

	it('小文件未被截断时不进入续读分支', async () => {
		const shell = makeShell({
			ok: true,
			canReadText: true,
			content: 'hello',
			fileSize: 5,
			totalBytes: 5,
			bytesRead: 5,
			truncated: false,
			previewKind: 'text',
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('small.txt');
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(preview.truncated).toBe(false);
		expect(preview.content).toBe('hello');
	});
});
