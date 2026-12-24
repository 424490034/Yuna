/** 默认语言内联、次语言动态加载与回退行为测试 */
import { createTranslate, defaultT, isMessagesEnLoaded, loadMessagesEn } from '../../../../../../agent-chat/src/i18n/createTranslate';

/** 有中英文差异的探针文案键 */
const PROBE_KEY = 'settings.language';

describe('createTranslate 语言包加载', () => {
  it('英文包未加载时回退默认语言，不产生空文案', () => {
    expect(isMessagesEnLoaded()).toBe(false);
    const zhText = createTranslate('zh-CN')(PROBE_KEY);
    const enText = createTranslate('en')(PROBE_KEY);
    expect(zhText.length).toBeGreaterThan(0);
    expect(enText).toBe(zhText);
    expect(defaultT(PROBE_KEY)).toBe(zhText);
  });

  it('动态加载英文包后返回英文，并复用同一缓存 Promise', async () => {
    const firstLoad = loadMessagesEn();
    const secondLoad = loadMessagesEn();
    expect(secondLoad).toBe(firstLoad);

    await firstLoad;

    expect(isMessagesEnLoaded()).toBe(true);
    const enText = createTranslate('en')(PROBE_KEY);
    const zhText = createTranslate('zh-CN')(PROBE_KEY);
    expect(enText.length).toBeGreaterThan(0);
    expect(enText).not.toBe(zhText);
    expect(createTranslate('en')('__missing_key__')).toBe('__missing_key__');
  });
});
