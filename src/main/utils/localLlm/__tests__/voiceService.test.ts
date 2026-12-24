/**
 * 语音服务测试：参数构造、资源挑选、findFile、状态读取与输入校验。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_VOICE_SETTINGS, encodeWav } from '../../../../shared/localLlm/voice';
import { pickWhisperAsset } from '../voiceDownload';
import { findFile, ttsArgs, VoiceService, whisperArgs } from '../voiceService';

const EXE = process.platform === 'win32' ? '.exe' : '';

describe('voiceService', () => {
  it('构造 whisper-server 与 llama-tts 参数', () => {
    expect(whisperArgs('m.bin', 8080, 'auto', false)).toEqual([
      '-m',
      'm.bin',
      '--host',
      '127.0.0.1',
      '--port',
      '8080',
      '-l',
      'auto',
      '-ng',
    ]);
    expect(whisperArgs('m.bin', 8080, 'de', true)).not.toContain('-ng');
expect(ttsArgs('t.gguf', 'v.gguf', 'hello', 'out.wav', 99)).toContain('--n-gpu-layers');
expect(ttsArgs('t.gguf', 'v.gguf', 'hello', 'out.wav', 99)).toEqual([
  '-m', 't.gguf', '-mm', 'v.gguf', '-p', 'hello', '-o', 'out.wav', '--n-gpu-layers', '99', '--temp', '0',
]);
  });

  it('挑选 whisper.cpp 的 CPU / CUDA 资产', () => {
    const assets = [
      { name: 'whisper-bin-x64.zip', browser_download_url: 'u1', size: 1 },
      { name: 'whisper-cublas-12.4.0-bin-x64.zip', browser_download_url: 'u2', size: 2, digest: 'sha256:abc' },
      { name: 'whisper-cublas-11.8.0-bin-x64.zip', browser_download_url: 'u3', size: 3 },
    ];
    expect(pickWhisperAsset(assets, false)?.name).toBe('whisper-bin-x64.zip');
    expect(pickWhisperAsset(assets, true)?.name).toBe('whisper-cublas-12.4.0-bin-x64.zip');
    expect(pickWhisperAsset([], true)).toBeNull();
  });

  it('findFile 查找嵌套文件，status 与转写输入校验', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'voice-service-'));
    try {
      const nested = path.join(root, 'whisper', 'b12407-cpu');
      await fs.promises.mkdir(nested, { recursive: true });
      await fs.promises.writeFile(path.join(nested, `whisper-server${EXE}`), 'x');
      expect(await findFile(path.join(root, 'whisper'), `whisper-server${EXE}`)).toBe(
        path.join(nested, `whisper-server${EXE}`),
      );
      expect(await findFile(path.join(root, 'missing'), 'x')).toBeNull();
      const service = new VoiceService({
        dataDir: root,
        settings: () => DEFAULT_VOICE_SETTINGS,
        resolveEngineExe: async () => {
          throw new Error('no engine');
        },
        onAudio: () => undefined,
        onDownload: () => undefined,
      });
      const status = await service.status();
      expect(status.whisperServer).toContain(`whisper-server${EXE}`);
      expect(status.whisperModel).toBeNull();
      expect(status.ttsTool).toBeNull();
      expect(await service.transcribe(new Uint8Array(10))).toEqual({
        ok: false,
        error: 'The recording is not a WAV file.',
      });
      // 合法 WAV 但没有 whisper 模型 → 提示先安装
      const wav = encodeWav(new Float32Array([0, 0]), 16000);
      const result = await service.transcribe(wav);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('No speech model');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
