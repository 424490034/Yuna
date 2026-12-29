/**
 * appCast 语言包 Windows 文案覆盖用例。
 */
import { applyDshAppCastLocaleOverrides } from '../dshAppCastCopyOverrides';

describe('applyDshAppCastLocaleOverrides', () => {
  const dicts = {
    zh: {
      failureScreenRecordingRequired: '需要允许「DSH Computer Use」录制屏幕才能显示预览',
      openPermissions: '打开权限设置',
      retry: '重试',
    },
    en: {
      failureScreenRecordingRequired: 'Allow Screen Recording for DSH Computer Use to preview windows',
      openPermissions: 'Open permissions',
      retry: 'Retry',
    },
    ja: {
      failureScreenRecordingRequired: '画面収録を許可してください',
      openPermissions: '権限を開く',
      retry: '再試行',
    },
  };

  it('Windows 覆盖中英文失败说明与权限入口，未覆盖语言保持原样', () => {
    const out = applyDshAppCastLocaleOverrides('appCast', dicts, 'win32');
    expect(out).not.toBe(dicts);
    expect(out.zh.failureScreenRecordingRequired).toContain('Windows 拒绝捕获此窗口');
    expect(out.zh.openPermissions).toBe('查看电脑操作设置');
    expect(out.zh.retry).toBe('重试');
    expect(out.en.failureScreenRecordingRequired).toContain('Windows blocked capture');
    expect(out.en.openPermissions).toBe('Computer Use settings');
    expect(out.ja).toBe(dicts.ja);
    // 入参不被原地修改
    expect(dicts.zh.openPermissions).toBe('打开权限设置');
  });

  it('非 Windows 平台或其它命名空间原样返回入参', () => {
    expect(applyDshAppCastLocaleOverrides('appCast', dicts, 'darwin')).toBe(dicts);
    expect(applyDshAppCastLocaleOverrides('cuaPermissions', dicts, 'win32')).toBe(dicts);
    expect(applyDshAppCastLocaleOverrides('appCast', {}, 'win32')).toEqual({});
  });
});
