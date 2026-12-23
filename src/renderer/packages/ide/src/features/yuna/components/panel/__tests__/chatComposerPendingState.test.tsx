// info ChatComposer 加载态：模型保存期间胶囊禁用、停止生成请求期间按钮 loading 且防重复触发
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, createTranslate } from '../../../../../../../agent-chat/src/i18n';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';

// info 片段 store 为模块级单例：每个用例注入非空文本保证「可发送」
beforeEach(() => {
  composerSegmentsActions.setMain([{ id: 'seg-test', kind: 'text', text: '你好' }]);
});
afterEach(() => {
  composerSegmentsActions.resetAll();
});

// info 文件图标依赖 react-dom/server，与本测试无关，替换为占位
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
// info 构造输入区最小 props
function buildProps(
  overrides: Partial<Parameters<typeof ChatComposer>[0]> = {},
): Parameters<typeof ChatComposer>[0] {
  const divRef = () => createRef<HTMLDivElement>();
  return {
    slot: 'hero' as const,
    canSendReady: true,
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
    modelPillLabel: 'Model 1',
    awaitingReply: false,
    resendFromUserIndex: null,
    composerGitBranchAnchorRef: createRef<HTMLButtonElement>(),
    setPlusMenuAnchorSlot: jest.fn(),
    setModelPickerOpen: jest.fn(),
    setPlusMenuOpen: jest.fn(),
    setModelPickerAnchorSlot: jest.fn(),
    onAbort: jest.fn(),
    onSend: jest.fn(),
    onNewThread: jest.fn(),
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
    ...overrides,
  };
}

// info 渲染输入区
function renderComposer(overrides: Partial<Parameters<typeof ChatComposer>[0]> = {}) {
  return render(
    <I18nProvider>
      <ChatComposer {...buildProps(overrides)} />
    </I18nProvider>,
  );
}

describe('ChatComposer 加载态', () => {
  it('模型保存期间胶囊禁用并展示 loading，忽略重复打开', () => {
    const setModelPickerOpen = jest.fn();
    const { container } = renderComposer({ modelSaving: true, setModelPickerOpen });

    const pill = container.querySelector('.ref-model-pill') as HTMLButtonElement;
    expect(pill.disabled).toBe(true);
    expect(pill.getAttribute('aria-busy')).toBe('true');
    expect(pill.querySelector('.ref-inline-spinner')).not.toBeNull();

    fireEvent.click(pill);
    expect(setModelPickerOpen).not.toHaveBeenCalled();
  });

  it('停止生成请求期间按钮 loading 且禁用', () => {
    const onAbort = jest.fn();
    const { container } = renderComposer({
      awaitingReply: true,
      stopping: true,
      onAbort,
    });

    const button = container.querySelector('.ref-send-btn') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.querySelector('.ref-inline-spinner')).not.toBeNull();

    fireEvent.click(button);
    expect(onAbort).not.toHaveBeenCalled();
  });

  it('未在停止请求中时停止按钮可点击', () => {
    const onAbort = jest.fn();
    renderComposer({ awaitingReply: true, stopping: false, onAbort });

    fireEvent.click(screen.getByRole('button', { name: createTranslate('zh-CN')('app.stopGeneration') }));
    expect(onAbort).toHaveBeenCalledTimes(1);
  });
});
