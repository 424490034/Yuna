/**
 * P10 中文输入法验收：真实 ChatComposer 组合输入期间不提交，组合结束后 Enter 正常提交。
 */
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';

// info 文件图标与设置卡片无关，替换为空实现避免服务端渲染依赖
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
  FileTypeIcon: () => null,
  fileTypeIconHtmlForRelPath: () => '',
  isRasterImageRelPath: () => false,
}));
// info Git 行使用外壳上下文，这里只验证输入区按键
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
jest.mock('../../../../../../../agent-chat/src/utils/acpStreamStore', () => ({
  useAcpVisibleBound: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/hooks/useSttSettings', () => ({
  useSttSettings: () => ({ enabled: false, language: 'auto', submitTrigger: 'release' }),
}));
jest.mock('../../../../../../../agent-chat/src/hooks/useVoiceConversation', () => ({
  useVoiceConversation: () => ({
    status: 'idle',
    error: null,
    preview: '',
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    cancel: jest.fn(),
    clearError: jest.fn(),
  }),
}));

/** 构造输入区最小属性 */
function buildProps(onSend: jest.Mock): Parameters<typeof ChatComposer>[0] {
  const divRef = () => createRef<HTMLDivElement>();
  return {
    slot: 'bottom' as const,
    canSendReady: true,
    showGitBranchRow: false,
    composerRichBottomRef: divRef(),
    composerRichHeroRef: divRef(),
    composerRichInlineRef: divRef(),
    plusAnchorBottomRef: divRef(),
    plusAnchorHeroRef: divRef(),
    plusAnchorInlineRef: divRef(),
    modelPillBottomRef: divRef(),
    modelPillHeroRef: divRef(),
    modelPillInlineRef: divRef(),
    composerMode: 'ask' as const,
    hasConversation: true,
    composerPlaceholder: 'placeholder',
    followUpComposerPlaceholder: 'placeholder',
    plusMenuOpen: false,
    modelPickerOpen: false,
    modelPillLabel: 'Model',
    awaitingReply: false,
    resendFromUserIndex: null,
    composerGitBranchAnchorRef: createRef<HTMLButtonElement>(),
    setPlusMenuAnchorSlot: jest.fn(),
    setModelPickerOpen: jest.fn(),
    setPlusMenuOpen: jest.fn(),
    setModelPickerAnchorSlot: jest.fn(),
    onSend,
    onSendText: jest.fn(),
    onAbort: jest.fn(),
    onNewThread: jest.fn(),
    onExplorerOpenFile: jest.fn(),
    onPickImages: jest.fn(),
    imageUploadSupported: false,
    pickingImages: false,
    persistComposerAttachments: jest.fn(async () => []),
    syncComposerOverlays: jest.fn(),
    setResendFromUserIndex: jest.fn(),
    setInlineResendSegments: jest.fn(),
    slashCommandKeyDown: jest.fn(() => false),
    atMentionKeyDown: jest.fn(() => false),
    urlCompletionKeyDown: jest.fn(() => false),
  };
}

// info 片段 store 为模块级单例：每个用例前清空，避免跨用例串文本
beforeEach(() => {
  composerSegmentsActions.resetAll();
});

describe('P10 真实 ChatComposer 中文输入法', () => {
  it('组合中的 Enter 不提交，组合结束后的 Enter 正常提交', () => {
    const onSend = jest.fn();
    render(
      <I18nProvider>
        <ChatComposer {...buildProps(onSend)} />
      </I18nProvider>,
    );
    const input = screen.getByRole('textbox');

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onSend).not.toHaveBeenCalled();

    const legacyComposing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
    Object.defineProperty(legacyComposing, 'keyCode', { value: 229 });
    input.dispatchEvent(legacyComposing);
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
