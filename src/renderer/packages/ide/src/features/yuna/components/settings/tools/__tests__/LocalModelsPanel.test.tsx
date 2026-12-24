/**
 * LocalModelsPanel.test — 本地模型管理面板契约测试
 * 覆盖：四卡渲染与状态徽标 / 档位与模型切换 / 下载取消删除 / 下载源保存 / 下载轮询 / 主题守卫
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Modal, message } from 'antd';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

// info 放宽单测超时（定向运行时避免资源竞争超时）
jest.setTimeout(120000);

// info 状态查询替身
const mockStatus = jest.fn();
// info 下载替身
const mockDownload = jest.fn();
// info 取消替身
const mockCancel = jest.fn();
// info 删除替身
const mockRemove = jest.fn();
// info 重置替身
const mockReset = jest.fn();
// info 设置读取替身
const mockSettingsGet = jest.fn();
// info 设置保存替身
const mockSettingsSave = jest.fn();
// info 整合包状态替身
const mockPackStatus = jest.fn();
// info 整合包导入替身
const mockPackImport = jest.fn();
// info 整合包清除替身
const mockPackClear = jest.fn();
// info GPT-SoVITS 安装状态替身
let mockGptSovitsInstalled = true;

// info mock 本地模型 API hooks
jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/localModelsApi', () => ({
  useLocalModelStatus: () => [{}, mockStatus],
  useLocalModelDownload: () => [{}, mockDownload],
  useLocalModelCancel: () => [{}, mockCancel],
  useLocalModelRemove: () => [{}, mockRemove],
  useLocalModelReset: () => [{}, mockReset],
  useLocalModelSettingsGet: () => [{}, mockSettingsGet],
  useLocalModelSettingsSave: () => [{}, mockSettingsSave],
  useLocalModelImport: () => [{}, jest.fn()],
  useLocalModelClearExternal: () => [{}, jest.fn()],
  useLocalModelPackStatus: () => [{}, mockPackStatus],
  useLocalModelPackImport: () => [{}, mockPackImport],
  useLocalModelPackClear: () => [{}, mockPackClear],
}));

// info 目录选择替身（外部登记入口不触发原生对话框）
jest.mock('../../../../../../../../agent-chat/src/apis/filee', () => ({
  useYunaWindowPick: () => [{}, jest.fn()],
}));

// info GPT-SoVITS 安装状态替身（避免测试访问后端）
jest.mock('../../../../../../../../agent-chat/src/components/settings/tools/gptsovits/useGptSovitsInstalled', () => ({
  useGptSovitsInstalled: () => ({
    installed: mockGptSovitsInstalled,
    refresh: jest.fn(),
  }),
}));

/** 状态查询请求体 */
interface StatusRequest {
  /** 请求数据 */
  data: { kind: string; tier?: string; modelId?: string };
}

/** 状态替身表 */
type StatusTable = Record<string, { status: string; progress?: number }>;

/** 按 kind 返回状态替身 */
function useStatusTable(table: StatusTable): void {
  mockStatus.mockImplementation((request: StatusRequest) => {
    const item = table[request.data.kind] ?? { status: 'ready', progress: 100 };
    return Promise.resolve({ data: item });
  });
}

/** 渲染面板 */
function renderPanel() {
  return render(
    <I18nProvider>
      <LocalModelsPanel />
    </I18nProvider>,
  );
}

/** 定位模型卡片 */
function cardFor(title: string): HTMLElement {
  const card = screen.getByText(title).closest('.ref-local-model-card');
  if (!card) throw new Error(`未找到模型卡片：${title}`);
  return card as HTMLElement;
}

describe('LocalModelsPanel 本地模型管理面板', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGptSovitsInstalled = true;
    useStatusTable({});
    mockDownload.mockResolvedValue({ data: { status: 'downloading', progress: 0 } });
    mockCancel.mockResolvedValue({ data: { status: 'not_downloaded', progress: 0 } });
    mockRemove.mockResolvedValue({ data: { removed: true } });
    mockSettingsGet.mockResolvedValue({ data: { hfMirror: '' } });
    mockPackStatus.mockResolvedValue({
      data: { imported: false, rootDir: '', valid: false, manifest: null, covered: [], warnings: [] },
    });
    mockPackImport.mockResolvedValue({ data: { ok: false, status: { imported: false, rootDir: '', valid: false, manifest: null, covered: [], warnings: [] } } });
    mockPackClear.mockResolvedValue({ data: { ok: true, rootDir: '' } });
    mockSettingsSave.mockImplementation((request: { data: { hfMirror: string } }) =>
      Promise.resolve({ data: { hfMirror: request.data.hfMirror } }),
    );
    // info 拦截 antd 全局提示，避免跨用例残留 DOM 与定时器
    jest.spyOn(message, 'success').mockImplementation(() => ({} as never));
    jest.spyOn(message, 'warning').mockImplementation(() => ({} as never));
    jest.spyOn(message, 'error').mockImplementation(() => ({} as never));
  });

  afterEach(() => {
    // info 卸载组件清理轮询定时器，避免测试进程残留句柄
    cleanup();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('渲染通用模型、转换内核与 GPT-SoVITS 三个 tab', async () => {
    renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));

    expect(screen.getByRole('tab', { name: '通用模型' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '转换内核' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'GPT-SoVITS' })).toBeInTheDocument();
  });

  it('渲染整合包卡片并展示已接入路径', async () => {
    mockPackStatus.mockResolvedValue({
      data: {
        imported: true,
        rootDir: 'D:\\localModels',
        valid: true,
        packVersion: '1.0.0',
        manifest: {
          schemaVersion: 1,
          packVersion: '1.0.0',
          resources: { stt: ['base'], tts: ['mms-en'] },
        },
        covered: ['stt:base', 'tts:mms-en'],
        warnings: [],
      },
    });
    renderPanel();
    await waitFor(() => expect(screen.getByText('已接入')).toBeInTheDocument());
    expect(screen.getByText('本地模型整合包')).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
    expect(screen.getByText('D:\\localModels')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /简版下载/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /清\s*除/ })).toBeInTheDocument();
  });

  it('GPT-SoVITS 未安装时 TTS 选项禁用', async () => {
    mockGptSovitsInstalled = false;
    renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));

    fireEvent.mouseDown(screen.getAllByRole('combobox')[1]);
    const option = await screen.findByTitle(/GPT-SoVITS/);
    expect(option).toHaveAttribute('aria-disabled', 'true');
  });

  it('渲染五张模型卡并映射状态徽标', async () => {
    useStatusTable({
      embedding: { status: 'ready', progress: 100 },
      ocr: { status: 'not_downloaded', progress: 0 },
      stt: { status: 'error', progress: 0 },
      tts: { status: 'unsupported', progress: 0 },
      ffmpeg: { status: 'not_downloaded', progress: 0 },
    });
    renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));

    expect(screen.getByText('本地 Embedding 模型')).toBeInTheDocument();
    expect(screen.getByText('本地 OCR 模型')).toBeInTheDocument();
    expect(screen.getByText('语音识别（本地 Whisper）')).toBeInTheDocument();
    expect(screen.getByText('语音合成（本地模型）')).toBeInTheDocument();
    expect(screen.getByText('FFmpeg 运行时')).toBeInTheDocument();
    expect(screen.getByText('已就绪')).toBeInTheDocument();
    expect(screen.getAllByText('未下载').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('下载失败')).toBeInTheDocument();
    expect(screen.getByText('不支持')).toBeInTheDocument();
  });

  it('切换 STT 档位后以新参数查询状态', async () => {
    renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));
    mockStatus.mockClear();

    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByTitle(/Whisper Small/));

    await waitFor(() =>
      expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'stt', tier: 'small' } }),
    );
  });

  it('切换 TTS 模型后以新参数查询状态', async () => {
    renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));
    mockStatus.mockClear();

    fireEvent.mouseDown(screen.getAllByRole('combobox')[1]);
    fireEvent.click(await screen.findByTitle(/GPT-SoVITS/));

    await waitFor(() =>
      expect(mockStatus).toHaveBeenCalledWith({ data: { kind: 'tts', modelId: 'gptsovits' } }),
    );
  });

  it('下载、取消与删除按钮调用对应接口并携带模型参数', async () => {
    useStatusTable({
      embedding: { status: 'error', progress: 0 },
      ocr: { status: 'not_downloaded', progress: 0 },
      stt: { status: 'downloading', progress: 20 },
      tts: { status: 'ready', progress: 100 },
    });
    const confirmSpy = jest.spyOn(Modal, 'confirm').mockImplementation((config) => {
      const onOk = (config as { onOk?: () => unknown }).onOk;
      void onOk?.();
      return { destroy: jest.fn(), update: jest.fn() } as never;
    });
    const view = renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));

    const ocrDownload = within(cardFor('本地 OCR 模型')).getByText('下载').closest('button');
    if (!ocrDownload) throw new Error('未找到下载按钮');
    fireEvent.click(ocrDownload);
    await waitFor(() => expect(mockDownload).toHaveBeenCalledWith({ data: { kind: 'ocr' } }));

    fireEvent.click(within(cardFor('语音识别（本地 Whisper）')).getByRole('button', { name: /取消/ }));
    await waitFor(() =>
      expect(mockCancel).toHaveBeenCalledWith({ data: { kind: 'stt', tier: 'base' } }),
    );

    fireEvent.click(within(cardFor('本地 Embedding 模型')).getByRole('button', { name: /重试/ }));
    await waitFor(() =>
      expect(mockDownload).toHaveBeenCalledWith({ data: { kind: 'embedding' } }),
    );

    fireEvent.click(within(cardFor('语音合成（本地模型）')).getByRole('button', { name: /删除/ }));
    await waitFor(() => expect(mockRemove).toHaveBeenCalledWith({ data: { kind: 'tts', modelId: 'mms-en' } }));
    expect(confirmSpy).toHaveBeenCalled();
    // info 显式卸载，确保下载轮询定时器立即停止
    view.unmount();
  });

  it('手动重置按钮确认后调用 reset 接口并携带模型参数', async () => {
    useStatusTable({
      embedding: { status: 'error', progress: 0 },
      ocr: { status: 'not_downloaded', progress: 0 },
      stt: { status: 'not_downloaded', progress: 0 },
      tts: { status: 'not_downloaded', progress: 0 },
    });
    mockReset.mockResolvedValue({ data: { status: 'not_downloaded', progress: 0 } });
    const confirmSpy = jest.spyOn(Modal, 'confirm').mockImplementation((config) => {
      const onOk = (config as { onOk?: () => unknown }).onOk;
      void onOk?.();
      return { destroy: jest.fn(), update: jest.fn() } as never;
    });
    const view = renderPanel();
    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(5));

    fireEvent.click(within(cardFor('本地 Embedding 模型')).getByRole('button', { name: /重置/ }));
    await waitFor(() => expect(mockReset).toHaveBeenCalledWith({ data: { kind: 'embedding' } }));
    expect(confirmSpy).toHaveBeenCalled();
    view.unmount();
  });

  it('保存下载源调用 settingsSave 并回读返回值', async () => {
    mockSettingsGet.mockResolvedValue({ data: { hfMirror: 'https://hf-mirror.com' } });
    renderPanel();

    const input = screen.getByLabelText('模型下载源') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('https://hf-mirror.com'));

    fireEvent.change(input, { target: { value: 'https://mirror.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(mockSettingsSave).toHaveBeenCalledWith({
        data: { hfMirror: 'https://mirror.example.com' },
      }),
    );
    await waitFor(() => expect(input.value).toBe('https://mirror.example.com'));
    expect(message.success).toHaveBeenCalledWith('下载源已保存');
  });

  it('下载中每 800ms 轮询状态，完成后停止', async () => {
    jest.useFakeTimers();
    let sttCalls = 0;
    mockStatus.mockImplementation((request: StatusRequest) => {
      if (request.data.kind === 'stt') {
        sttCalls += 1;
        return Promise.resolve({
          data:
            sttCalls === 1
              ? { status: 'downloading', progress: 10 }
              : { status: 'ready', progress: 100 },
        });
      }
      return Promise.resolve({ data: { status: 'ready', progress: 100 } });
    });
    renderPanel();

    // info 刷新初始四个状态
    await act(async () => {
      for (let index = 0; index < 8; index += 1) await Promise.resolve();
    });
    expect(sttCalls).toBe(1);
    expect(screen.getByText('下载中 10%')).toBeInTheDocument();

    // info 推进 800ms 触发第二次状态查询，返回已就绪后停止轮询
    await act(async () => {
      await jest.advanceTimersByTimeAsync(800);
    });
    expect(sttCalls).toBe(2);
    expect(
      within(cardFor('语音识别（本地 Whisper）')).getByText('已就绪'),
    ).toBeInTheDocument();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(800);
    });
    expect(sttCalls).toBe(2);
  });
});

afterAll(() => {
  // info 关闭调度通道端口，确保测试进程正常退出
  for (const channel of openedMessageChannels) {
    channel.port1.close();
    channel.port2.close();
  }
});

describe('本地模型面板主题守卫', () => {
  /** 本任务源码文件 */
  const TASK_FILES = [
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelsPanel.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelPackCard.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/useLocalModelPack.ts',
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelsGeneralTab.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelCard.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelMirrorSource.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/LocalModelVoiceSelectors.tsx',
    'src/renderer/packages/agent-chat/src/components/settings/tools/useLocalModels.ts',
    'src/renderer/packages/agent-chat/src/components/settings/tools/useLocalModelActions.ts',
    'src/renderer/packages/agent-chat/src/components/settings/tools/localModelsApi.ts',
    'src/renderer/packages/agent-chat/src/components/settings/tools/localModelsModel.ts',
    'src/renderer/packages/agent-chat/src/components/settings/tools/localModels.types.ts',
  ];

  /** 硬编码颜色匹配 */
  const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

  it('源码不含硬编码颜色、私有主题与未登记内联样式', () => {
    const problems: string[] = [];
    for (const file of TASK_FILES) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      for (const match of source.matchAll(RAW_COLOR_PATTERN)) {
        problems.push(`${file}: 硬编码颜色 ${match[0]}`);
      }
      if (source.includes('codeCliTheme')) {
        problems.push(`${file}: 引用了 codeCli 私有主题`);
      }
      if (source.includes('style={{')) {
        problems.push(`${file}: 出现未登记内联样式`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('新增样式分区只使用 --void-* 令牌', () => {
    const css = readFileSync(
      join(
        process.cwd(),
        'src/renderer/packages/agent-chat/src/styles/index.css',
      ),
      'utf8',
    );
    const start = css.indexOf('/* info 本地模型管理');
    expect(start).toBeGreaterThanOrEqual(0);
    // info 仅校验本地模型分区：截断到下一个顶层注释段，避免命中后续无关分区的注释文本
    const nextSection = css.indexOf('\n/* ', start + 1);
    const partition = nextSection > start ? css.slice(start, nextSection) : css.slice(start);
    expect(partition).not.toMatch(RAW_COLOR_PATTERN);
  });
});
