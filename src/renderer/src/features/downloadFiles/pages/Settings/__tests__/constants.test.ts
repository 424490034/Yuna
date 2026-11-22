import { SETTING_CARDS } from '../constants';

/** 收集卡片内全部字段键 */
const collectKeys = (cardId: string): string[] => {
  const card = SETTING_CARDS.find((item) => item.id === cardId);
  if (!card) {
    return [];
  }
  return card.groups.flatMap((group) =>
    group.fields.map((field) => field.key),
  );
};

describe('Settings constants', () => {
  it('General 与 Appearance 字段键不重复', () => {
    const generalKeys = collectKeys('general');
    const appearanceKeys = collectKeys('appearance');
    expect(new Set(generalKeys).size).toBe(generalKeys.length);
    expect(new Set(appearanceKeys).size).toBe(appearanceKeys.length);
  });

  it('外观字段仅包含下载中心自身显示选项', () => {
    const appearanceKeys = collectKeys('appearance');
    expect(appearanceKeys).toEqual(
      expect.arrayContaining([
        'locale',
        'reduce-motion',
        'speed-effect',
        'date-display',
        'byte-units',
        'accent-color',
      ]),
    );
    expect(appearanceKeys).not.toEqual(
      expect.arrayContaining([
        'hardware-acceleration',
        'tray-theme',
        'tray-speedometer',
        'show-progress-bar',
      ]),
    );
  });

  it('不包含宿主应用生命周期字段', () => {
    const allKeys = SETTING_CARDS.flatMap((card) => collectKeys(card.id));
    expect(allKeys).not.toEqual(
      expect.arrayContaining([
        'open-at-login',
        'start-minimized',
        'close-action',
        'confirm-before-exit',
      ]),
    );
  });
});
