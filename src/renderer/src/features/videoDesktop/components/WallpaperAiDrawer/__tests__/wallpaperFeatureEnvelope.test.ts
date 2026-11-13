// info 壁纸特性信封测试：featureType/featureContext 组装与 chat 通道路由
import { WALLPAPER_QUICK_ACTIONS } from '../consts';
import {
  buildWallpaperFeatureEnvelope,
  createWallpaperEnvelopeShell,
  readWallpaperQuickActions,
} from '../wallpaperFeatureEnvelope';
import type { YunaShellApi } from '../wallpaperFeatureEnvelope';

// info 静态快捷动作文案（面板欢迎区发送文本）
const STATIC_QUICK_ACTIONS = WALLPAPER_QUICK_ACTIONS.children.map((item) => item.description);

// info 构造仅记录调用的平台壳
function createBaseShell(): YunaShellApi & { invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]> } {
  return {
    invoke: jest.fn(async () => ({ ok: true })),
  } as unknown as YunaShellApi & {
    invoke: jest.Mock<Promise<unknown>, [string, ...unknown[]]>;
  };
}

describe('buildWallpaperFeatureEnvelope', () => {
  it('携带 wallpaper 类型与归一化后的快捷动作文案', () => {
    expect(buildWallpaperFeatureEnvelope({ quickActions: ['  调整音量  ', '', '   '] })).toEqual({
      featureType: 'wallpaper',
      featureContext: { quickActions: ['调整音量'] },
    });
  });

  it('无可用快捷动作时省略 featureContext（不伪造上下文）', () => {
    expect(buildWallpaperFeatureEnvelope({})).toEqual({ featureType: 'wallpaper' });
    expect(buildWallpaperFeatureEnvelope({ quickActions: [] })).toEqual({
      featureType: 'wallpaper',
    });
  });

  it('丢弃超长项并按主进程白名单上限截断数量', () => {
    // info 超过单项上限的文案不进入信封，避免整包被主进程拒绝
    const overlong = 'x'.repeat(201);
    expect(
      buildWallpaperFeatureEnvelope({ quickActions: [overlong, '保留项'] }).featureContext
        ?.quickActions,
    ).toEqual(['保留项']);

    // info 超过 20 项时只保留前 20 项
    const many = Array.from({ length: 25 }, (_, index) => `动作-${String(index)}`);
    expect(
      buildWallpaperFeatureEnvelope({ quickActions: many }).featureContext?.quickActions,
    ).toHaveLength(20);
  });

  it('静态快捷动作读取与面板定义同源', () => {
    expect(readWallpaperQuickActions()).toEqual(STATIC_QUICK_ACTIONS);
  });
});

describe('createWallpaperEnvelopeShell', () => {
  it.each(['chat:send', 'queue:enqueue', 'chat:editResend', 'chat:continue'])(
    '%s 注入壁纸信封并覆盖调用方同名字段',
    async (channel) => {
      const baseShell = createBaseShell();
      const shell = createWallpaperEnvelopeShell(baseShell);

      await shell.invoke(channel, {
        threadId: 't1',
        featureType: 'app',
        featureContext: { mode: 'resident' },
      });

      expect(baseShell.invoke).toHaveBeenCalledWith(channel, {
        threadId: 't1',
        featureType: 'wallpaper',
        featureContext: { quickActions: STATIC_QUICK_ACTIONS },
      });
    },
  );

  it('非信封通道与位置参数通道原样透传', async () => {
    const baseShell = createBaseShell();
    const shell = createWallpaperEnvelopeShell(baseShell);

    await shell.invoke('threads:listLight', { featureType: 'wallpaper' });
    expect(baseShell.invoke).toHaveBeenCalledWith('threads:listLight', {
      featureType: 'wallpaper',
    });

    // info chat:steer 为位置参数通道，不参与信封合并
    await shell.invoke('chat:steer', 't1', '继续');
    expect(baseShell.invoke).toHaveBeenCalledWith('chat:steer', 't1', '继续');
  });
});
