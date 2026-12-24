/**
 * 语音设置存储测试：默认值、规范化与往返。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_VOICE_SETTINGS } from '../../../../shared/localLlm/voice';
import { readVoiceSettings, writeVoiceSettings } from '../voiceSettingsStore';

describe('voiceSettingsStore', () => {
  it('读取默认值并规范化写入', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'voice-settings-'));
    try {
      expect(await readVoiceSettings(root)).toEqual(DEFAULT_VOICE_SETTINGS);
      const saved = await writeVoiceSettings(root, {
        ...DEFAULT_VOICE_SETTINGS,
        whisperServer: '  C:\\whisper\\server.exe ',
        ttsGpuLayers: -5,
        language: '',
      });
      expect(saved.whisperServer).toBe('C:\\whisper\\server.exe');
      expect(saved.ttsGpuLayers).toBe(0);
      expect(saved.language).toBe('auto');
      expect(await readVoiceSettings(root)).toEqual(saved);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
