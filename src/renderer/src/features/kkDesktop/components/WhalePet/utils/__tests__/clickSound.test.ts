/**
 * clickSound — 点击音效单元测试：开关/单例/音量/100ms 节流。
 */
import {
  __resetClickSoundForTest,
  playClickSound,
  setClickSoundEnabled,
} from '../clickSound';

/** 假音源（记录实例与播放次数） */
class FakeAudio {
  /** 构造实例集合 */
  static instances: FakeAudio[] = [];
  /** 音量 */
  volume = 1;
  /** 播放进度 */
  currentTime = 0;
  /** 预加载策略 */
  preload = '';
  /** play 调用次数 */
  playCalls = 0;

  constructor(public src: string) {
    FakeAudio.instances.push(this);
  }

  /** 播放（立即成功） */
  play(): Promise<void> {
    this.playCalls += 1;
    return Promise.resolve();
  }
}

describe('clickSound', () => {
  /** 可控时间戳 */
  let now = 1000;

  beforeEach(() => {
    FakeAudio.instances = [];
    __resetClickSoundForTest();
    (globalThis as unknown as { Audio: typeof FakeAudio }).Audio = FakeAudio;
    now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('关闭时不创建音源、不播放', () => {
    setClickSoundEnabled(false);
    playClickSound();
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it('开启后点击播放内置鸭子音，固定音量 0.5', () => {
    setClickSoundEnabled(true);
    playClickSound();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].src).toContain('click-duck.wav');
    expect(FakeAudio.instances[0].volume).toBe(0.5);
    expect(FakeAudio.instances[0].playCalls).toBe(1);
  });

  it('100ms 内连点只响一次', () => {
    setClickSoundEnabled(true);
    playClickSound();
    now += 50;
    playClickSound();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].playCalls).toBe(1);
  });

  it('超过 100ms 再次点击复用单例重播', () => {
    setClickSoundEnabled(true);
    playClickSound();
    now += 150;
    playClickSound();
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].playCalls).toBe(2);
  });
});
