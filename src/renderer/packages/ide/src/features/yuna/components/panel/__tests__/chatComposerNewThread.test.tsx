// info 输入区新建会话 pending 测试：Shift+Tab 防重入与 aria-busy 标记
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';

// info 片段 store 为模块级单例：每个用例前清空，避免跨用例串文本
beforeEach(() => {
  composerSegmentsActions.resetAll();
});

// info 文件图标模块依赖 react-dom/server，与新建会话契约无关，替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
  FileTypeIcon: () => null,
  fileTypeIconHtmlForRelPath: () => '',
  isRasterImageRelPath: () => false,
}));

// info 输入区内的 Git 分支行依赖壳上下文：本组用例只验证输入区行为，给定最小桩
jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
  useAppShellChromeCore: () => ({ shell: undefined, t: (key: string) => key }),
  useAppShellGitMeta: () => ({
    gitBranch: '',
    gitLines: [],
    gitStatusOk: false,
    gitBranchPickerOpen: false,
  }),
  useAppShellGitActions: () => ({ setGitBranchPickerOpen: () => undefined }),
  useAppShellSettings: () => ({ agentCustomization: {}, setAgentCustomization: () => undefined }),
}));
// info 构造最小输入区属性
function buildProps(newThreadPending: boolean, onNewThread: () => void) {
  const divRef = () => createRef<HTMLDivElement>();
  return {
    slot: 'hero' as const,
    canSendReady: false,
    composerRichHeroRef: divRef(),
    composerRichBottomRef: divRef(),
    composerRichInlineRef: divRef(),
    plusAnchorHeroRef: divRef(),
    plusAnchorBottomRef: divRef(),
    plusAnchorInlineRef: divRef(),
    modelPillHeroRef: divRef(),
    modelPillBottomRef: divRef(),
    modelPillInlineRef: divRef(),
    composerMode: 'ask' as const,
    hasConversation: true,
    composerPlaceholder: 'placeholder',
    followUpComposerPlaceholder: 'placeholder',
    plusMenuOpen: false,
    modelPickerOpen: false,
    modelPillLabel: 'model',
    awaitingReply: false,
    resendFromUserIndex: null,
    composerGitBranchAnchorRef: createRef<HTMLButtonElement>(),
    setPlusMenuAnchorSlot: jest.fn(),
    setModelPickerOpen: jest.fn(),
    setPlusMenuOpen: jest.fn(),
    setModelPickerAnchorSlot: jest.fn(),
    onAbort: jest.fn(),
    onSend: jest.fn(),
    onNewThread,
    onExplorerOpenFile: jest.fn(),
    onPickImages: jest.fn(),
    imageUploadSupported: false,
    pickingImages: false,
    persistComposerAttachments: async () => [],
    syncComposerOverlays: jest.fn(),
    setResendFromUserIndex: jest.fn(),
    setInlineResendSegments: jest.fn(),
    slashCommandKeyDown: () => false,
    atMentionKeyDown: () => false,
    urlCompletionKeyDown: () => false,
    newThreadPending,
  };
}

// info 渲染输入区
function renderComposer(newThreadPending: boolean, onNewThread: jest.Mock) {
  return render(
    <I18nProvider>
      <ChatComposer {...buildProps(newThreadPending, onNewThread)} />
    </I18nProvider>,
  );
}

describe('ChatComposer 新建会话 pending', () => {
  it('未处于 pending 时 Shift+Tab 触发新建会话', () => {
    const onNewThread = jest.fn();
    renderComposer(false, onNewThread);

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', shiftKey: true });

    expect(onNewThread).toHaveBeenCalledTimes(1);
  });

  it('pending 期间忽略 Shift+Tab 并标记输入区忙碌，恢复后再次可用', () => {
    const onNewThread = jest.fn();
    const { container, rerender } = renderComposer(true, onNewThread);
    const busyBody = container.querySelector('.ref-composer-stacked-body');

    expect(busyBody?.getAttribute('aria-busy')).toBe('true');

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', shiftKey: true });
    expect(onNewThread).not.toHaveBeenCalled();

    rerender(
      <I18nProvider>
        <ChatComposer {...buildProps(false, onNewThread)} />
      </I18nProvider>,
    );

    expect(container.querySelector('.ref-composer-stacked-body')?.getAttribute('aria-busy')).toBeNull();

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', shiftKey: true });
    expect(onNewThread).toHaveBeenCalledTimes(1);
  });
});
