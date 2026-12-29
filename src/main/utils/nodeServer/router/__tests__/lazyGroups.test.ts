/**
 * @jest-environment node
 */

import { NodeIPCServerUrl } from '../../consts/router';
import { lazyRouterGroups } from '../lazyGroups';
import { createLazyStrategyPattern } from '../lazyStrategy';

/** 获取枚举键命中的懒加载组名 */
const matchGroupNames = (key: string): string[] =>
  lazyRouterGroups
    .filter((group) => group.matchKey(key))
    .map((group) => group.name);

describe('重路由组归属', () => {
  it('代表键归入预期分组', () => {
    expect(matchGroupNames('OpenClawGatewayStart')).toEqual(['openclaw']);
    expect(matchGroupNames('ACPSendPrompt')).toEqual(['openclaw']);
    expect(matchGroupNames('WallpaperRecordingConfigQuery')).toEqual([
      'wallpaper',
    ]);
    expect(matchGroupNames('DesktopWallpaperPlayVideo')).toEqual(['wallpaper']);
    expect(matchGroupNames('MacOSQuickDockAdd')).toEqual(['wallpaper']);
    expect(matchGroupNames('VideoFormatStart')).toEqual(['video']);
    expect(matchGroupNames('EdgeBookmarksQuery')).toEqual(['edge']);
    expect(matchGroupNames('YunaBrowserSession')).toEqual(['asyncBrowser']);
    expect(matchGroupNames('YunaWindowOpen')).toEqual(['asyncWindow']);
    expect(matchGroupNames('LocalLlmLoadInstance')).toEqual(['localLlm']);
    expect(matchGroupNames('LocalLlmCodingChat')).toEqual(['localLlm']);
  });

  it('任意枚举键最多归属一个懒加载组', () => {
    Object.keys(NodeIPCServerUrl).forEach((key) => {
      expect(matchGroupNames(key).length).toBeLessThanOrEqual(1);
    });
  });

  it('启动期处理器优先于懒加载组', () => {
    const eagerHandler = () => 'eager';
    const pattern = createLazyStrategyPattern({
      eager: {
        [NodeIPCServerUrl.OpenClawControlQuery]: eagerHandler,
        [NodeIPCServerUrl.DesktopWallpaperAdd]: eagerHandler,
        [NodeIPCServerUrl.VideoScreenshot]: eagerHandler,
      },
      groups: lazyRouterGroups,
      urlEntries: Object.entries(NodeIPCServerUrl),
    });

    expect(pattern[NodeIPCServerUrl.OpenClawControlQuery]).toBe(eagerHandler);
    expect(pattern[NodeIPCServerUrl.DesktopWallpaperAdd]).toBe(eagerHandler);
    expect(pattern[NodeIPCServerUrl.VideoScreenshot]).toBe(eagerHandler);
    expect(typeof pattern[NodeIPCServerUrl.OpenClawGatewayStart]).toBe(
      'function',
    );
    expect(typeof pattern[NodeIPCServerUrl.VideoFormatStart]).toBe('function');
    expect(pattern['/not-registered-route']).toBeUndefined();
  });
});
