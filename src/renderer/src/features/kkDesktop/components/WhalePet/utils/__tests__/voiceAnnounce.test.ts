/**
 * voiceAnnounce.test — 分类播报门槛
 */
import type { PetSettings } from '../../../../../../../../main/utils/petDesktop/petSettings';
import {
  announcePetVoice,
  shouldAnnounceCategory,
  type PetVoiceAnnounceDeps,
} from '../voiceAnnounce';

/** 最小设置快照 */
const makeSettings = (overrides: Partial<PetSettings> = {}): PetSettings =>
  ({
    enabled: true,
    voiceAnnounceEnabled: true,
    voiceAnnounceVolume: 80,
    voiceAnnounceSourcePriority: 'cue',
    voiceAnnounceApproval: true,
    voiceAnnounceWorkStart: true,
    voiceAnnounceWorkEnd: true,
    voiceAnnounceSubtask: true,
    voiceAnnounceLongWork: true,
    voiceAnnounceMilestone: true,
    voiceAnnounceInteraction: true,
    ...overrides,
  }) as PetSettings;

describe('shouldAnnounceCategory', () => {
  it('总开关关闭时全部静默', () => {
    expect(shouldAnnounceCategory(makeSettings({ enabled: false }), 'workStart')).toBe(false);
  });

  it('播报开关或音量关闭时静默', () => {
    expect(shouldAnnounceCategory(makeSettings({ voiceAnnounceEnabled: false }), 'workEnd')).toBe(false);
    expect(shouldAnnounceCategory(makeSettings({ voiceAnnounceVolume: 0 }), 'workEnd')).toBe(false);
  });

  it('分类开关独立生效', () => {
    expect(
      shouldAnnounceCategory(makeSettings({ voiceAnnounceWorkStart: false }), 'workStart'),
    ).toBe(false);
    expect(
      shouldAnnounceCategory(makeSettings({ voiceAnnounceWorkStart: false }), 'workEnd'),
    ).toBe(true);
  });
});

/** 构造播报依赖 */
function makeDeps(speakOk: boolean) {
  const speak = jest.fn() as jest.MockedFunction<PetVoiceAnnounceDeps['speak']>;
  speak.mockResolvedValue(speakOk);
  const playCue = jest.fn() as jest.MockedFunction<PetVoiceAnnounceDeps['playCue']>;
  const deps: PetVoiceAnnounceDeps = { speak, playCue };
  return { deps, speak, playCue };
}

describe('announcePetVoice 播报矩阵', () => {
  it('前置门禁关闭时既不播 cue 也不调 TTS', async () => {
    const { deps, speak, playCue } = makeDeps(true);

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings({ enabled: false }),
      deps,
    );
    await Promise.resolve();

    expect(playCue).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it('预录忙时丢弃且不回退 TTS', async () => {
    const { deps, speak, playCue } = makeDeps(true);
    playCue.mockReturnValue(false);

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings(),
      deps,
    );
    await Promise.resolve();

    expect(playCue).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });

  it('预录优先 + cue 成功时只播 cue', () => {
    const { deps, speak, playCue } = makeDeps(true);

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings(),
      deps,
    );

    expect(playCue).toHaveBeenCalledWith('complete', expect.any(Object));
    expect(speak).not.toHaveBeenCalled();
  });

  it('预录优先 + cue 播放失败时回退 TTS', async () => {
    const { deps, speak, playCue } = makeDeps(true);
    playCue.mockImplementation((_cue, options) => {
      options.onUnavailable();
      return false;
    });

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings(),
      deps,
    );
    await Promise.resolve();

    expect(speak).toHaveBeenCalledWith('完成啦', {
      volume: 80,
      allowSystemFallback: true,
      awaitCompletion: false,
    });
  });

  it('预录优先 + 无 cue 时调用 TTS 并允许系统回退', async () => {
    const { deps, speak, playCue } = makeDeps(true);

    announcePetVoice(
      { category: 'workStart', fallbackText: '开工啦' },
      makeSettings(),
      deps,
    );
    await Promise.resolve();

    expect(playCue).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledWith('开工啦', {
      volume: 80,
      allowSystemFallback: true,
      awaitCompletion: false,
    });
  });

  it('TTS 优先 + TTS 成功时不播 cue', async () => {
    const { deps, speak, playCue } = makeDeps(true);

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings({ voiceAnnounceSourcePriority: 'tts' }),
      deps,
    );
    await Promise.resolve();

    expect(speak).toHaveBeenCalledWith('完成啦', {
      volume: 80,
      allowSystemFallback: false,
      awaitCompletion: true,
    });
    expect(playCue).not.toHaveBeenCalled();
  });

  it('TTS 优先 + TTS 失败 + 有 cue 时回退 cue', async () => {
    const { deps, playCue } = makeDeps(false);

    announcePetVoice(
      { category: 'workEnd', cue: 'complete', fallbackText: '完成啦' },
      makeSettings({ voiceAnnounceSourcePriority: 'tts' }),
      deps,
    );
    await Promise.resolve();

    expect(playCue).toHaveBeenCalledWith('complete', expect.any(Object));
  });

  it('TTS 优先 + TTS 失败 + 无 cue 时静默', async () => {
    const { deps, playCue } = makeDeps(false);

    announcePetVoice(
      { category: 'workStart', fallbackText: '开工啦' },
      makeSettings({ voiceAnnounceSourcePriority: 'tts' }),
      deps,
    );
    await Promise.resolve();

    expect(playCue).not.toHaveBeenCalled();
  });
});
