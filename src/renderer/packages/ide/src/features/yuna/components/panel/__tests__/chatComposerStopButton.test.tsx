/**
 * ChatComposer 停止按钮 loading 态测试：
 * 等待回复态渲染停止入口（title/aria=停止生成）；点击停止进入停止请求中：
 * 图标替换为「停止中…」轻量文案 + aria/title 同步切换 + disabled 防重复提交；
 * 回复等待态结束后自动复位回发送态。
 *
 * 测试环境注记：ComposerRichInput → composerRichDom → fileTypeIcons → react-dom/server
 * 编译链在 ts-jest 下不可达（既有套件同样未覆盖该链），以轻量 stub 切断；
 * ACP 绑定订阅与主流程无关，同样 stub。
 */
import { fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';

// info 片段 store 为模块级单例：每个用例注入非空文本保证「可发送」，结束后清空
beforeEach(() => {
	composerSegmentsActions.setMain([{ id: 'seg-test', kind: 'text', text: '你好' }]);
});
afterEach(() => {
	composerSegmentsActions.resetAll();
});

/** 切断重编译链与订阅链（仅本测试文件生效） */
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerRichInput', () => ({
	ComposerRichInput: () => <div data-role="rich-input-stub" />,
}));
jest.mock('../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
	useAcpVisibleBound: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/utils/composerRichDom', () => ({
	placeCaretAtEndOfRichRoot: jest.fn(),
	placeCaretAtStartOfRichRoot: jest.fn(),
	readSegmentsFromRoot: jest.fn(() => []),
	writeSegmentsToRoot: jest.fn(),
}));

/** 基线 props（可发态：canSend=true；回调全部 jest.fn 便于断言调用次数） */
function makeProps(overrides: Partial<Parameters<typeof ChatComposer>[0]> = {}) {
	return {
		slot: 'bottom' as const,
		canSendReady: true,
		showGitBranchRow: false,
		composerRichBottomRef: { current: null },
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
		slashCommandKeyDown: jest.fn(() => false),
		atMentionKeyDown: jest.fn(() => false),
		urlCompletionKeyDown: jest.fn(() => false),
		...overrides,
	};
}

/** 包 i18n 上下文（按钮文案走 useI18n） */
function renderComposer(props: Parameters<typeof ChatComposer>[0]) {
	return render(
		<I18nProvider>
			<ChatComposer {...props} />
		</I18nProvider>,
	);
}

/** 查询发送/停止按钮（data-role 锚点） */
function querySendButton(container: HTMLElement): HTMLButtonElement {
	const btn = container.querySelector<HTMLButtonElement>('[data-role="composer-send-btn"]');
	if (!btn) {
		throw new Error('composer send button not found');
	}
	return btn;
}

/** 待发态：发送图标 + 「发送」语义 */
it('待发态渲染发送按钮与发送语义', () => {
	const props = makeProps();
	const { container } = renderComposer(props);
	const btn = querySendButton(container);
	expect(btn.disabled).toBe(false);
	expect(btn.getAttribute('aria-label')).toBe('发送');
	expect(btn.getAttribute('title')).toBe('发送');
	expect(btn.textContent).not.toContain('停止');
});

/** 等待回复态：停止图标 + 「停止生成」语义，可点击停止 */
it('等待回复态渲染停止按钮与停止语义', () => {
	const props = makeProps({ awaitingReply: true });
	const { container } = renderComposer(props);
	const btn = querySendButton(container);
	expect(btn.disabled).toBe(false);
	expect(btn.getAttribute('aria-label')).toBe('停止生成');
	expect(btn.textContent).not.toContain('停止中');
	fireEvent.click(btn);
	expect(props.onAbort).toHaveBeenCalledTimes(1);
});

/** 停止请求中：图标替换为「停止中…」文案 + aria/title 同步 + disabled 防重复提交 */
it('点击停止后进入停止中文案且防重复提交', () => {
	const props = makeProps({ awaitingReply: true });
	const { container } = renderComposer(props);
	const btn = querySendButton(container);
	fireEvent.click(btn);
	expect(props.onAbort).toHaveBeenCalledTimes(1);
	expect(btn.disabled).toBe(true);
	expect(btn.getAttribute('aria-label')).toBe('停止中…');
	expect(btn.getAttribute('title')).toBe('停止中…');
	expect(btn.textContent).toContain('停止中…');
	fireEvent.click(btn);
	expect(props.onAbort).toHaveBeenCalledTimes(1);
});

/** 回复等待态结束：自动复位为发送态（停止中标记清空） */
it('等待态结束后复位为发送态', () => {
	const props = makeProps({ awaitingReply: true });
	const { container, rerender } = renderComposer(props);
	fireEvent.click(querySendButton(container));
	expect(querySendButton(container).disabled).toBe(true);
	rerender(
		<I18nProvider>
			<ChatComposer {...props} awaitingReply={false} />
		</I18nProvider>,
	);
	const btn = querySendButton(container);
	expect(btn.disabled).toBe(false);
	expect(btn.getAttribute('aria-label')).toBe('发送');
	expect(btn.textContent).not.toContain('停止中');
	fireEvent.click(btn);
	expect(props.onSend).toHaveBeenCalledTimes(1);
});

/** useRef 引用形态兼容：refs 经 useRef 传入时渲染正常 */
it('useRef 形态的 refs 渲染正常', () => {
	function Harness() {
		const richRef = useRef<HTMLDivElement | null>(null);
		const anchorRef = useRef<HTMLButtonElement | null>(null);
		return (
			<I18nProvider>
				<ChatComposer
					{...makeProps({ awaitingReply: true })}
					composerRichBottomRef={richRef}
					composerGitBranchAnchorRef={anchorRef}
				/>
			</I18nProvider>
		);
	}
	const { container } = render(<Harness />);
	expect(querySendButton(container).getAttribute('aria-label')).toBe('停止生成');
});
