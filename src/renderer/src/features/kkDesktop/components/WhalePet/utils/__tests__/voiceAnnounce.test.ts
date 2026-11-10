/**
 * voiceAnnounce.test — 分类播报门槛
 */
import type { PetSettings } from '../../../../../../../../main/utils/petDesktop/petSettings';
import { shouldAnnounceCategory } from '../voiceAnnounce';

/** 最小设置快照 */
const makeSettings = (overrides: Partial<PetSettings> = {}): PetSettings =>
  ({
    enabled: true,
    voiceAnnounceEnabled: true,
    voiceAnnounceVolume: 80,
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
