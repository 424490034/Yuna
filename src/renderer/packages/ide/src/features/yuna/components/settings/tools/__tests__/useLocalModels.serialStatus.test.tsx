/**
 * useLocalModels 状态查询串行化回归测试
 * 覆盖：并发状态查询互相取消时，已下载模型不会被误判为未下载
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { LocalModelsPanel } from '../../../../../../../../agent-chat/src/components/settings/tools/LocalModelsPanel';

// info 记录 React 调度创建的 MessageChannel，用例结束后关闭端口，避免 jest worker 常驻
const BaseMessageChannel = globalThis.MessageChannel;
const openedMessageChannels: MessageChannel[] = [];
class TrackedMessageChannel extends (BaseMessageChannel as typeof MessageChannel) {
  constructor() {
    super();
    openedMessageChannels.push(this);
  }
}
globalThis.MessageChannel = TrackedMessageChannel as unknown as typeof MessageChannel;

jest.setTimeout(120000);

/** 状态查询替身 */
const mockStatus = jest.fn();
/** 当前在途查询数（模拟共享 useRequest 实例的并发取消） */
let inFlight = 0;
/** 被并发取消的次数 */
let cancelled = 0;

jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/localModelsApi', () => ({
  useLocalModelStatus: () => [{}, mockStatus],
  useLocalModelDownload: () => [{}, jest.fn()],
  useLocalModelCancel: () => [{}, jest.fn()],
  useLocalModelRemove: () => [{}, jest.fn()],
  useLocalModelReset: () => [{}, jest.fn()],
  useLocalModelImport: () => [{}, jest.fn()],
  useLocalModelClearExternal: () => [{}, jest.fn()],
  useLocalModelSettingsGet: () => [{}, jest.fn().mockResolvedValue({ data: { hfMirror: '' } })],
  useLocalModelSettingsSave: () => [{}, jest.fn()],
  // info 整合包状态查询/导入/清除替身（避免测试访问后端）
  useLocalModelPackStatus: () => [{}, jest.fn().mockResolvedValue({ data: null })],
  useLocalModelPackImport: () => [{}, jest.fn()],
  useLocalModelPackClear: () => [{}, jest.fn()],
}));

// info 目录选择替身（外部登记入口不触发原生对话框）
jest.mock('../../../../../../../../agent-chat/src/apis/filee', () => ({
  useYunaWindowPick: () => [{}, jest.fn()],
}));

// info GPT-SoVITS 安装状态替身（避免测试访问后端）
jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/gptsovits/useGptSovitsInstalled', () => ({
  useGptSovitsInstalled: () => ({
    installed: true,
    refresh: jest.fn(),
  }),
}));

describe('useLocalModels 状态查询串行化', () => {
  beforeEach(() => {
    inFlight = 0;
    cancelled = 0;
    mockStatus.mockReset();
    mockStatus.mockImplementation(async () => {
      // info 共享 useRequest 实例在并发时会取消前一个请求
      if (inFlight > 0) {
        cancelled += 1;
        throw new Error('canceled');
      }
      inFlight += 1;
      try {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { data: { status: 'ready', progress: 100 } };
      } finally {
        inFlight -= 1;
      }
    });
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(() => {
    for (const channel of openedMessageChannels) {
      channel.port1.close();
      channel.port2.close();
    }
    globalThis.MessageChannel = BaseMessageChannel;
  });

  it('并发查询不会互相取消，四类模型均回显已就绪', async () => {
    render(
      <I18nProvider>
        <LocalModelsPanel />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getAllByText('已就绪')).toHaveLength(5);
    });
    expect(cancelled).toBe(0);
    expect(mockStatus).toHaveBeenCalledTimes(5);
    // info 当前模型类别契约为 embedding/ocr/stt/tts 四类，Kokoro 归属 tts 的模型标识
    expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'embedding' } });
    expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'ocr' } });
    expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'stt', tier: 'base' } });
    expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'tts', modelId: 'mms-en' } });
    expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'ffmpeg' } });
  });
});
