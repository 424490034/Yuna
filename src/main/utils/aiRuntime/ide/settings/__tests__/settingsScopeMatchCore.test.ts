// info 路径作用域匹配：前缀命中、跨平台归一与就近排序
import { pathMatchesPrefix, selectMatchingPathScopes, normalizeScopePath } from '../settingsScopeMatchCore';
import type { SettingsPathScope } from '../settingsScopeTypes';

describe('settingsScopeMatchCore', () => {
  it('相等路径与子目录命中，同级兄弟目录不命中', () => {
    expect(pathMatchesPrefix({ cwd: '/ws/pkg', prefix: '/ws', platform: 'linux' })).toBe(true);
    expect(pathMatchesPrefix({ cwd: '/ws', prefix: '/ws', platform: 'linux' })).toBe(true);
    expect(pathMatchesPrefix({ cwd: '/ws-other', prefix: '/ws', platform: 'linux' })).toBe(false);
  });

  it('Windows 路径大小写与分隔符归一后命中', () => {
    expect(pathMatchesPrefix({ cwd: 'C:\\Work\\App\\src', prefix: 'c:/work/app', platform: 'win32' })).toBe(true);
  });

  it('命中作用域按前缀长度从宽到窄排序，未命中项被过滤', () => {
    const scopes: SettingsPathScope[] = [
      { paths: ['/ws/pkg'], values: { 'a.flag': 2 } },
      { paths: ['/ws'], values: { 'a.flag': 1 } },
      { paths: ['/other'], values: { 'a.flag': 9 } },
    ];
    const matched = selectMatchingPathScopes({ scopes, cwd: '/ws/pkg/src', platform: 'linux' });
    expect(matched.map((entry) => entry.scope.values['a.flag'])).toEqual([1, 2]);
  });

  it('normalizeScopePath 去除尾分隔符并统一分隔符', () => {
    expect(normalizeScopePath('C:\\Work\\App\\', 'win32')).toBe('c:/work/app');
    expect(normalizeScopePath('/ws/app/', 'linux')).toBe('/ws/app');
  });
});
