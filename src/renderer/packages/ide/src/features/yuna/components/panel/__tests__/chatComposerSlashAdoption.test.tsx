/**
 * slash 采纳后宿主片段同步与发送可用：
 * Enter 采纳时先从 DOM 回读命令片段再回流宿主，避免用旧查询文本覆盖 chip；
 * 宿主片段就绪后发送键可用并能触发发送。
 */
import { fireEvent, render } from '@testing-library/react';
import type { KeyboardEvent } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';
import type { ComposerSegment } from '../../../../../../../agent-chat/src/utils/composerSegments';

/** 采纳后应回读到宿主的主输入命令片段 */
const adoptedSegments: ComposerSegment[] = [{ id: 'cmd-1', kind: 'command', command: 'compact' }];

/** 轻量输入框桩：转发键盘事件即可 */
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerRichInput', () => ({
	ComposerRichInput: (props: { onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void }) => (
		<div data-role="rich-input-stub" onKeyDown={props.onKeyDown} />
	),
}));
jest.mock('../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
	useAcpVisibleBound: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/utils/composerRichDom', () => ({
	placeCaretAtEndOfRichRoot: jest.fn(),
	placeCaretAtStartOfRichRoot: jest.fn(),
	readSegmentsFromRoot: jest.fn(() => [{ id: 'cmd-1', kind: 'command', command: 'compact' }]),
	writeSegmentsToRoot: jest.fn(),
}));

/** 构造可发送态基线 props */
function makeProps(overrides: Partial<Parameters<typeof ChatComposer>[0]> = {}) {
	return {
		slot: 'bottom' as const,
		canSendReady: true,
		showGitBranchRow: false,
		composerRichBottomRef: { current: document.createElement('div') },
		composerRichHeroRef: { current: null },
		composerRichInlineRef: { current: null },
		plusAnchorBottomRef: { current: null },
		plusAnchorHeroRef: { current: null },
		plusAnchorInlineRef: { current: null },
		modelPillBottomRef: { current: null },
		modelPillHeroRef: { current: null },
		modelPillInlineRef: { current: null },
		composerMode: 'ask' as const,
		hasConversation: true,
		composerPlaceholder: '问答，/ 命令，@ 上下文',
		followUpComposerPlaceholder: '问答，/ 命令，@ 上下文',
		plusMenuOpen: false,
		modelPickerOpen: false,
		modelPillLabel: '模型',
		awaitingReply: false,
		resendFromUserIndex: null,
		composerGitBranchAnchorRef: { current: null },
		setPlusMenuAnchorSlot: jest.fn(),
		setModelPickerOpen: jest.fn(),
		setPlusMenuOpen: jest.fn(),
		setModelPickerAnchorSlot: jest.fn(),
		onSend: jest.fn(),
		onAbort: jest.fn(),
		onNewThread: jest.fn(),
		onExplorerOpenFile: jest.fn(),
		onPickImages: jest.fn(),
		imageUploadSupported: true,
		pickingImages: false,
		persistComposerAttachments: jest.fn(async () => []),
		syncComposerOverlays: jest.fn(),
		setResendFromUserIndex: jest.fn(),
		setInlineResendSegments: jest.fn(),
		slashCommandKeyDown: jest.fn(() => true),
		atMentionKeyDown: jest.fn(() => false),
		urlCompletionKeyDown: jest.fn(() => false),
		...overrides,
	};
}

describe('ChatComposer slash 采纳', () => {
	it('Enter 采纳时回读 DOM 片段并回流宿主，随后发送键可用', () => {
		const props = makeProps();
		const { container, rerender } = render(
			<I18nProvider>
				<ChatComposer {...props} />
			</I18nProvider>,
		);

		// 采纳键（Enter）触发 slash 菜单消费
		fireEvent.keyDown(container.querySelector('[data-role="rich-input-stub"]')!, { key: 'Enter' });
		// 宿主收到的是命令片段而非旧查询文本
		expect(composerSegmentsActions.getMain()).toEqual(
			expect.arrayContaining([expect.objectContaining({ kind: 'command', command: 'compact' })]),
		);
		// 采纳不应直接发送
		expect(props.onSend).not.toHaveBeenCalled();

		// 宿主同步片段后发送键可用并能发送
		composerSegmentsActions.setMain(adoptedSegments);
		rerender(
			<I18nProvider>
				<ChatComposer {...props} />
			</I18nProvider>,
		);
		const sendBtn = container.querySelector<HTMLButtonElement>('[data-role="composer-send-btn"]');
		expect(sendBtn?.disabled).toBe(false);
		fireEvent.click(sendBtn!);
		expect(props.onSend).toHaveBeenCalledTimes(1);
	});
});
