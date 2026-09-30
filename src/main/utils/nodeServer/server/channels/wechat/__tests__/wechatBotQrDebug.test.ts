/**
 * 微信机器人测试套件自检
 *
 * 确认微信机器人各测试文件与源文件均已就位，避免新增能力时遗漏测试。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('微信机器人测试套件完整性', () => {
  const dir = __dirname;

  it.each([
    'wechatBotCore.test.ts',
    'wechatBotQr.test.ts',
    'wechatBotQrPng.test.ts',
    'wechatBotQrLayout.test.ts',
    'wechatBotQrCrossCheck.test.ts',
    'wechatBotQrDecode.test.ts',
  ])('存在测试文件 %s', (name) => {
    expect(fs.existsSync(path.join(dir, name))).toBe(true);
  });

  it('微信机器人源文件均存在', () => {
    const parent = path.resolve(dir, '..');
    for (const name of [
      'wechatBotCore.ts',
      'wechatBotQr.ts',
      'WechatBotAdapter.ts',
      'wechatBotStore.ts',
    ]) {
      expect({ file: name, exists: fs.existsSync(path.join(parent, name)) }).toEqual({
        file: name,
        exists: true,
      });
    }
  });
});
