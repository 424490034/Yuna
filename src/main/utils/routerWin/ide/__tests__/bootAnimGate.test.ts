// info 开机动画闸门测试：本次应用运行仅首个 IDE 窗口获得放行资格

import { claimBootAnimPlayback, resetBootAnimGate } from '../bootAnimGate';

describe('claimBootAnimPlayback', () => {
  beforeEach(() => {
    resetBootAnimGate();
  });

  it('首个窗口领取到放行资格', () => {
    expect(claimBootAnimPlayback()).toBe(true);
  });

  it('同一次应用运行内后续窗口均不再放行', () => {
    claimBootAnimPlayback();
    expect(claimBootAnimPlayback()).toBe(false);
    expect(claimBootAnimPlayback()).toBe(false);
  });
});