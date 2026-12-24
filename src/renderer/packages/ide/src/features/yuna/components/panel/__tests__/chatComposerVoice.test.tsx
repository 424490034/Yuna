/**
 * ChatComposer 语音入口测试：开关门控、录音态点击停止、转写后直接发送。
 * 录音与网络链路由 hook 替身接管，仅验证输入区接线与视觉状态。
 */
import { act, fireEvent, render } from '@testing-library/react';
import type { ReactElement } from 'react';

import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import {
  isVoiceTurnPending,
  resetVoiceTurnSignalForTests,
} from '../../../../../../../agent-chat/src/utils/voiceTurnSignal';
import { useSttSettings } from '../../../../../../../agent-chat/src/hooks/useSttSettings';
import {
  useVoiceConversation,
  type UseVoiceConversationParams,
  type VoiceConversationController,
} from '../../../../../../../agent-chat/src/hooks/useVoiceConversation';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';
import { composerSegmentsActions } from '../../../../../../../agent-chat/src/utils/composerStore';

/** 切断重编译链与 ACP 订阅（与本测试无关） */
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
jest.mock('../../../../../../../agent-chat/src/hooks/useSttSettings', () => ({
  useSttSettings: jest.fn(),
}));
jest.mock('../../../../../../../agent-chat/src/hooks/useVoiceConversation', () => ({
  useVoiceConversation: jest.fn(),
}));

/** 设置 hook 替身 */
const mockedSttSettings = jest.mocked(useSttSettings);
/** 语音状态机替身 */
const mockedVoiceConversation = jest.mocked(useVoiceConversation);

/** 最近一次传入状态机的参数（用于触发转写回调） */
let lastVoiceParams: UseVoiceConversationParams | null = null;

/** 构造状态机返回 */
function makeController(
  overrides: Partial<VoiceConversationController> = {},
): VoiceConversationController {
  return {
    status: 'idle',
    error: null,
    preview: '',
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    cancel: jest.fn(),
    clearError: jest.fn(),
    ...overrides,
  };
}

/** 输入区最小 props */
function buildProps(
  overrides: Partial<Parameters<typeof ChatComposer>[0]> = {},
): Parameters<typeof ChatComposer>[0] {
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
    composerPlaceholder: 'placeholder',
    followUpComposerPlaceholder: 'placeholder',
    plusMenuOpen: false,
    modelPickerOpen: false,
    modelPillLabel: 'Model',
    awaitingReply: false,
    resendFromUserIndex: null,
    composerGitBranchAnchorRef: { current: null },
    setPlusMenuAnchorSlot: jest.fn(),
    setModelPickerOpen: jest.fn(),
    setPlusMenuOpen: jest.fn(),
    setModelPickerAnchorSlot: jest.fn(),
    onSend: jest.fn(),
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
    ...overrides,
  };
}

/** 渲染输入区 */
function renderComposer(element: ReactElement) {
  return render(<I18nProvider>{element}</I18nProvider>);
}

describe('ChatComposer 语音输入', () => {
  beforeEach(() => {
    // info 片段 store 为模块级单例：每个用例前清空，避免跨用例串文本
    composerSegmentsActions.resetAll();
    resetVoiceTurnSignalForTests();
    lastVoiceParams = null;
    mockedSttSettings.mockReturnValue({ enabled: false, language: 'auto', submitTrigger: 'release' });
    mockedVoiceConversation.mockImplementation((params) => {
      lastVoiceParams = params;
      return makeController();
    });
  });

  it('语音输入关闭时麦克风禁用并提示去设置', () => {
    const { container } = renderComposer(<ChatComposer {...buildProps()} />);
    const mic = container.querySelector<HTMLButtonElement>('[data-role="composer-voice-btn"]');
    expect(mic).not.toBeNull();
    expect(mic?.disabled).toBe(true);
    expect(mic?.getAttribute('title')).toContain('未开启');
  });

  it('语音输入开启时麦克风可点击并开始录音', () => {
    const controller = makeController();
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'zh', submitTrigger: 'release' });
    mockedVoiceConversation.mockImplementation((params) => {
      lastVoiceParams = params;
      return controller;
    });
    const { container } = renderComposer(<ChatComposer {...buildProps()} />);
    const mic = container.querySelector<HTMLButtonElement>('[data-role="composer-voice-btn"]');
    expect(mic?.disabled).toBe(false);
    fireEvent.click(mic as HTMLButtonElement);
    expect(controller.start).toHaveBeenCalledTimes(1);
    expect(lastVoiceParams?.language).toBe('zh');
  });

  it('录音中点击麦克风结束录音并展示高亮态', () => {
    const controller = makeController({ status: 'recording' });
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'auto', submitTrigger: 'release' });
    mockedVoiceConversation.mockReturnValue(controller);
    const { container } = renderComposer(<ChatComposer {...buildProps()} />);
    const mic = container.querySelector<HTMLButtonElement>('[data-role="composer-voice-btn"]');
    expect(mic?.classList.contains('is-recording')).toBe(true);
    fireEvent.click(mic as HTMLButtonElement);
    expect(controller.stop).toHaveBeenCalledTimes(1);
  });

  it('转写完成直接发送并标记语音轮次', async () => {
    const onSendText = jest.fn();
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'auto', submitTrigger: 'release' });
    renderComposer(<ChatComposer {...buildProps({ onSendText })} />);

    await act(async () => {
      await lastVoiceParams?.onTranscript('  你好  ');
    });

    expect(onSendText).toHaveBeenCalledWith('你好');
    expect(isVoiceTurnPending()).toBe(true);
  });

  it('发送失败时抛回状态机且不标记语音轮次', async () => {
    const onSendText = jest.fn().mockRejectedValue(new Error('send failed'));
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'auto', submitTrigger: 'release' });
    renderComposer(<ChatComposer {...buildProps({ onSendText })} />);

    await expect(lastVoiceParams?.onTranscript('继续')).rejects.toThrow('send failed');
    expect(isVoiceTurnPending()).toBe(false);
  });


  it('转写命中填入策略时写入草稿且不标记语音轮次', async () => {
    const onSendText = jest.fn();
    mockedSttSettings.mockReturnValue({
      enabled: true,
      language: 'auto',
      submitTrigger: 'never',
    });
    // info 预置已有文本：验证语音插入与已有行内文本衔接时补空格
    composerSegmentsActions.setMain([{ id: 'seg-1', kind: 'text', text: '你好' }]);
    renderComposer(<ChatComposer {...buildProps({ onSendText })} />);


      expect(lastVoiceParams?.submitTrigger).toBe('never');
      act(() => {
        lastVoiceParams?.onInsert(' 继续 ');
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
      });


    expect(onSendText).not.toHaveBeenCalled();
    expect(composerSegmentsActions.getMain()).toEqual([
      { id: 'seg-1', kind: 'text', text: '你好 继续' },
    ]);
    expect(isVoiceTurnPending()).toBe(false);

  });

  it('录音期间展示本地预览文本', () => {
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'auto', submitTrigger: 'release' });
    mockedVoiceConversation.mockReturnValue(
      makeController({ status: 'recording', preview: '正在说的话' }),
    );
    const { container } = renderComposer(<ChatComposer {...buildProps()} />);
    const preview = container.querySelector('[data-role="composer-voice-preview"]');
    expect(preview?.textContent).toContain('正在说的话');
  });

  it('错误信息以可读文本展示', () => {
    mockedSttSettings.mockReturnValue({ enabled: true, language: 'auto', submitTrigger: 'release' });
    mockedVoiceConversation.mockReturnValue(
      makeController({ error: { key: 'app.voiceErrPermission' } }),
    );
    const { getByRole } = renderComposer(<ChatComposer {...buildProps()} />);
    expect(getByRole('alert').textContent).toContain('未授权麦克风');
  });

  it('语音讨论入口按钮：onOpenVoiceDiscussion 传入时渲染且点击回调', () => {
    const onOpenVoiceDiscussion = jest.fn();
    const { container } = renderComposer(
      <ChatComposer {...buildProps({ onOpenVoiceDiscussion })} />,
    );
    const entry = container.querySelector<HTMLButtonElement>(
      '[data-role="composer-voice-discussion-btn"]',
    );
    expect(entry).not.toBeNull();
    fireEvent.click(entry as HTMLButtonElement);
    expect(onOpenVoiceDiscussion).toHaveBeenCalledTimes(1);
  });

  it('语音讨论入口按钮：回调缺省时不渲染', () => {
    const { container } = renderComposer(<ChatComposer {...buildProps()} />);
    expect(
      container.querySelector('[data-role="composer-voice-discussion-btn"]'),
    ).toBeNull();
  });
});
