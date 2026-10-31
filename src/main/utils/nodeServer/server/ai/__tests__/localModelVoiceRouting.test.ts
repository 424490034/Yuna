// info 本地模型端点 kind 分发测试
jest.mock('electron', () => ({
  app: {
    getPath: () => `${process.env.TEMP ?? process.env.TMPDIR ?? '/tmp'}/yuan-platform-routing-test`,
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

jest.mock('@huggingface/transformers', () => ({
  env: { allowRemoteModels: true, cacheDir: '', remoteHost: 'https://huggingface.co' },
  pipeline: jest.fn(),
  AutoModel: { from_pretrained: jest.fn() },
  ModelRegistry: { clear_cache: jest.fn() },
}));

import * as localModel from '../localModel';

// info 构造端点请求
function request(body: { kind: string; tier?: string; modelId?: string }) {
  return { requestBody: { body } };
}

describe('localModel 端点 kind 分发', () => {
  it('未知 kind 依旧拒绝', async () => {
    await expect(localModel.status(request({ kind: 'llm' }))).rejects.toThrow(
      'Unknown model kind: llm',
    );
    await expect(localModel.download(request({ kind: 'llm' }))).rejects.toThrow(
      'Unknown model kind: llm',
    );
  });

  it('STT 与 TTS 支持新 kind 并校验选择参数', async () => {
    await expect(localModel.status(request({ kind: 'stt', tier: 'base' }))).resolves.toEqual(
      expect.objectContaining({ status: expect.any(String) }),
    );
    await expect(localModel.status(request({ kind: 'tts', modelId: 'kokoro' }))).resolves.toEqual(
      expect.objectContaining({ status: expect.any(String) }),
    );
    await expect(localModel.status(request({ kind: 'stt', tier: 'large' }))).rejects.toThrow(
      'Unknown STT tier',
    );
    await expect(localModel.status(request({ kind: 'tts', modelId: 'unknown' }))).rejects.toThrow(
      'Unknown TTS model',
    );
  });

  it('下载源设置可读写', async () => {
    const saved = await localModel.settingsSave({
      requestBody: { body: { hfMirror: 'https://hf-mirror.com' } },
    });
    expect(saved.hfMirror).toBe('https://hf-mirror.com');
    const loaded = await localModel.settingsGet();
    expect(loaded.hfMirror).toBe('https://hf-mirror.com');
  });

  it('重置端点支持各 kind 并返回未下载态（含语音参数）', async () => {
    await expect(localModel.reset(request({ kind: 'embedding' }))).resolves.toEqual(
      expect.objectContaining({ status: 'not_downloaded', progress: 0 }),
    );
    await expect(localModel.reset(request({ kind: 'stt', tier: 'tiny' }))).resolves.toEqual(
      expect.objectContaining({ status: 'not_downloaded' }),
    );
    await expect(localModel.reset(request({ kind: 'tts', modelId: 'speecht5' }))).resolves.toEqual(
      expect.objectContaining({ status: 'not_downloaded' }),
    );
    await expect(localModel.reset(request({ kind: 'llm' }))).rejects.toThrow('Unknown model kind: llm');
  });
});
