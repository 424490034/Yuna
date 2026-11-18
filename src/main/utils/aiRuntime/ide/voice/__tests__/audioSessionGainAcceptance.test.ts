/**
 * @jest-environment node
 */
// info Windows CoreAudio 真机验收：对真实播放进程切换会话增益（opt-in）
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { setProcessAudioGain } from '../audioSessionGain';

/** 是否启用真机验收 */
const ENABLED = process.platform === 'win32' && process.env.YUNA_AUDIO_GAIN_E2E === '1';

/** 生成 24kHz 单声道 16bit 静音 WAV */
function buildSilentWav(durationMs: number): Buffer {
  const sampleRate = 24_000;
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

/** 等待进程音频会话出现并可设置增益 */
async function waitForGainApplied(pid: number, gain: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await setProcessAudioGain(pid, gain)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

(ENABLED ? describe : describe.skip)('Windows CoreAudio 会话增益真机', () => {
  it('真实播放进程可切到避让增益再恢复满增益', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-audio-gain-'));
    const wav = path.join(root, 'silent.wav');
    await fs.writeFile(wav, buildSilentWav(1_000));
    const script = [
      `$player = New-Object System.Media.SoundPlayer '${wav.replace(/'/g, "''")}'`,
      '$player.PlayLooping()',
      'Start-Sleep -Seconds 30',
    ].join('; ');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: 'ignore',
      windowsHide: true,
    });
    try {
      const pid = child.pid ?? 0;
      expect(pid).toBeGreaterThan(0);
      expect(await waitForGainApplied(pid, 0.25, 15_000)).toBe(true);
      expect(await setProcessAudioGain(pid, 1)).toBe(true);
    } finally {
      child.kill();
      await fs.rm(root, { recursive: true, force: true });
    }
  }, 40_000);
});
