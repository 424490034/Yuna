/**
 * 本地模型页模式切换冒烟测试：模型库 / Adventure / Writing / Coding / Reverse engineering。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LocalLlmPage } from '../index';
import { localLlmApi } from '../apis/localLlmApi';

jest.mock('../hooks/useLocalLlmController', () => ({
  useLocalLlmController: () => {
    const { createControllerStub, READY_SNAPSHOT } = jest.requireActual(
      './helpers/localLlmTestUtils',
    ) as typeof import('./helpers/localLlmTestUtils');
    return createControllerStub({ snapshot: READY_SNAPSHOT });
  },
}));

jest.mock('../apis/localLlmApi', () => ({
  localLlmApi: {
    adventureList: jest.fn(async () => []),
    adventureStarters: jest.fn(async () => []),
    adventureModels: jest.fn(async () => []),
    adventureJobs: jest.fn(async () => []),
    writingList: jest.fn(async () => []),
    writingJobs: jest.fn(async () => []),
    getModeDefaults: jest.fn(async () => ({})),
    getLoadedPreset: jest.fn(async () => null),
    reSessions: jest.fn(async () => []),
    reTools: jest.fn(async () => []),
    datasetList: jest.fn(async () => []),
    promptsList: jest.fn(async () => []),
    wbenchList: jest.fn(async () => []),
    apiServerStatus: jest.fn(async () => ({ running: false, port: null, address: null })),
    apiServerLogs: jest.fn(async () => []),
    apiServerSettingsGet: jest.fn(async () => ({
      autoStart: false,
      port: 8765,
      bind: 'localhost' as const,
      apiKey: '',
      cors: true,
      defaultModelId: '',
      unknownModelFallback: false,
    })),
    cloudState: jest.fn(async () => ({
      rev: 1,
      keySaved: false,
      key: null,
      error: null,
      options: { dailyLimitUsd: 1, allowTraining: false },
      models: [],
      spend: { day: '2026-12-22', spent: 0, reserved: 0, models: {}, days: [] },
      spendError: null,
    })),
    cloudCatalog: jest.fn(async () => ({ models: [], at: 1 })),
    voiceStatus: jest.fn(async () => ({
      whisperServer: null,
      whisperModel: null,
      ttsTool: null,
      ttsModel: null,
      ttsVocoder: null,
      download: null,
    })),
    voiceSettingsGet: jest.fn(async () => ({
      whisperServer: '',
      whisperModel: '',
      language: 'auto',
      whisperGpu: false,
      ttsModel: '',
      ttsVocoder: '',
      ttsGpuLayers: 99,
      autoRead: false,
    })),
    ragList: jest.fn(async () => []),
    ragSettingsGet: jest.fn(async () => ({
      embeddingModelId: null,
      gpuLayers: 0,
      topK: 6,
      budgetTokens: 3000,
      allowCloud: false,
    })),
    vastStatus: jest.fn(async () => ({ keySaved: false, keySource: null, credit: null, error: null })),
    vastMachines: jest.fn(async () => ({ ignored: [], favorites: [], error: null })),
    vastRentals: jest.fn(async () => ({ app: [], attached: [] })),
    remoteProbe: jest.fn(async () => ({ ok: false as const, error: '' })),
    remoteOpsStart: jest.fn(),
    remoteTunnelOpen: jest.fn(),
    remoteTunnelClose: jest.fn(),
    remoteTunnelList: jest.fn(async () => []),
    remoteModelFiles: jest.fn(async () => ({ files: [] })),
    remoteOpsStatus: jest.fn(async () => ({
      running: false,
      kind: null,
      instanceId: null,
      lines: [],
      error: null,
      finishedAt: null,
    })),
  },
}));

describe('LocalLlmPage 模式切换', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('可在模型库与四个模式之间切换', async () => {
    render(<LocalLlmPage />);
    expect(screen.getByRole('heading', { name: '本地模型' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('Writing'));
    await waitFor(() => expect(screen.getByText('你的写作项目')).toBeInTheDocument());
    expect(localLlmApi.writingList).toHaveBeenCalled();

    fireEvent.click(screen.getByText('Coding'));
    expect(screen.getByLabelText('Coding 对话')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Reverse engineering'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /新建会话/ })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByText('Dataset'));
    await waitFor(() => expect(screen.getByText('Datasets')).toBeInTheDocument());
    expect(localLlmApi.datasetList).toHaveBeenCalled();

    fireEvent.click(screen.getByText('写作基准'));
    await waitFor(() => expect(localLlmApi.wbenchList).toHaveBeenCalled());
    expect(screen.getAllByText('写作基准').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('开发者'));
    await waitFor(() => expect(screen.getByText('本地 API 服务器')).toBeInTheDocument());
    expect(localLlmApi.apiServerStatus).toHaveBeenCalled();

    fireEvent.click(screen.getByText('OpenRouter'));
    await waitFor(() => expect(localLlmApi.cloudState).toHaveBeenCalled());

    fireEvent.click(screen.getByText('语音'));
    await waitFor(() => expect(localLlmApi.voiceStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByText('文档'));
    await waitFor(() => expect(localLlmApi.ragList).toHaveBeenCalled());

    fireEvent.click(screen.getByText('GPU 租用'));
    await waitFor(() => expect(localLlmApi.vastStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByText('Adventure'));
    await waitFor(() => expect(screen.getByRole('button', { name: /新建冒险/ })).toBeInTheDocument());

    fireEvent.click(screen.getByText('模型库'));
    expect(screen.getByRole('heading', { name: '本地模型' })).toBeInTheDocument();
  });
});
