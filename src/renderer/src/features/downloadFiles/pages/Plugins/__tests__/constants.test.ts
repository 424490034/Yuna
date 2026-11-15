import { CAPABILITY_RISK, CAPABILITY_TEXT } from '../constants';

describe('插件能力文案', () => {
  it('FFmpeg 能力具备风险等级与说明', () => {
    expect(CAPABILITY_RISK.ffmpeg).toBe('high');
    expect(typeof CAPABILITY_TEXT.ffmpeg).toBe('string');
    expect(CAPABILITY_TEXT.ffmpeg.length).toBeGreaterThan(0);
  });
});
