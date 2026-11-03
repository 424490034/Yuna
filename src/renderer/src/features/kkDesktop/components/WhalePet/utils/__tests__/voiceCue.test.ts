import fs from 'fs';
import path from 'path';
import {
  PET_VOICE_CUES,
  playVoiceCue,
  resolveVoiceCueUrl,
  shouldAnnounce,
  stopVoiceCue,
} from '../voiceCue';

/** 播放状态桩（记录 play/pause 调用，手动触发结束事件） */
class FakeAudio {
  /** 音色音量 */
  volume = 1;
  /** 结束回调 */
  onended: (() => void) | null = null;
  /** 错误回调 */
  onerror: (() => void) | null = null;
  /** 是否已被播放 */
  played = false;
  /** 播放结果（测试可改为 reject） */
  playResult: Promise<void> = Promise.resolve();

  /** 播放 */
  play(): Promise<void> {
    this.played = true;
    return this.playResult;
  }

  /** 暂停 */
  pause(): void {
    this.played = false;
  }
}

describe('voiceCue', () => {
  const originalAudio = global.Audio;

  beforeEach(() => {
    stopVoiceCue();
    global.Audio = FakeAudio as unknown as typeof Audio;
  });

  afterAll(() => {
    global.Audio = originalAudio;
    stopVoiceCue();
  });

  test('提示配置覆盖全部事件且文件均存在', () => {
    expect(Object.keys(PET_VOICE_CUES).sort()).toEqual([
      'approval',
      'commit',
      'complete',
      'failed',
      'input',
      'longWork',
      'subtask',
      'tests',
    ]);
    for (const cue of Object.values(PET_VOICE_CUES)) {
      expect(cue.text.trim().length).toBeGreaterThan(0);
      const file = path.join(process.cwd(), 'public/voice', cue.file);
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.statSync(file).size).toBeGreaterThan(0);
    }
  });

  test('资源 URL 指向 public/voice 下的音频', () => {
    expect(resolveVoiceCueUrl('approval')).toContain('/voice/approval.mp3');
  });

  test('语音播报门槛：总开关/播报开关/音量均需通过', () => {
    expect(shouldAnnounce(null)).toBe(false);
    expect(shouldAnnounce({ enabled: false, voiceAnnounceEnabled: true, voiceAnnounceVolume: 80 })).toBe(false);
    expect(shouldAnnounce({ enabled: true, voiceAnnounceEnabled: false, voiceAnnounceVolume: 80 })).toBe(false);
    expect(shouldAnnounce({ enabled: true, voiceAnnounceEnabled: true, voiceAnnounceVolume: 0 })).toBe(false);
    expect(shouldAnnounce({ enabled: true, voiceAnnounceEnabled: true, voiceAnnounceVolume: 80 })).toBe(true);
  });

  test('忙时丢弃新播报，停止后可再次播报', () => {
    const onUnavailable = jest.fn();
    expect(playVoiceCue('complete', { volume: 80, onUnavailable })).toBe(true);
    expect(playVoiceCue('failed', { volume: 80, onUnavailable })).toBe(false);
    expect(onUnavailable).not.toHaveBeenCalled();
    stopVoiceCue();
    expect(playVoiceCue('failed', { volume: 80, onUnavailable })).toBe(true);
  });

  test('音频播放失败时回调动态 TTS 兜底', async () => {
    const onUnavailable = jest.fn();
    const audio = new FakeAudio();
    audio.playResult = Promise.reject(new Error('decode-failed'));
    global.Audio = jest.fn(() => audio) as unknown as typeof Audio;
    expect(playVoiceCue('approval', { volume: 50, onUnavailable })).toBe(true);
    await Promise.resolve();
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    stopVoiceCue();
  });
});
