// info Notification Settings 通知设置同步端点处理器单元测试
// info 测试通知设置的保存、加载、重置操作

import {
  notificationSettingsSaveHandler,
  notificationSettingsLoadHandler,
  notificationSettingsResetHandler,
  clearNotificationSettings,
} from '../notificationSettings';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('notificationSettings', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearNotificationSettings();
  });

  describe('notificationSettingsLoadHandler', () => {
    // info 首次加载应返回默认设置
    it('首次加载应该返回默认设置', async () => {
      const result = await notificationSettingsLoadHandler();

      expect(result.settings).toBeDefined();
      expect(result.settings.id).toBe('default');
      expect(result.settings.desktopNotificationsEnabled).toBe(true);
      expect(result.settings.soundEnabled).toBe(true);
      expect(result.settings.taskCompletedNotify).toBe(true);
      expect(result.settings.messageArrivedNotify).toBe(true);
      expect(result.settings.errorNotify).toBe(true);
      expect(result.settings.updateNotify).toBe(true);
      expect(result.settings.doNotDisturbEnabled).toBe(false);
      expect(result.settings.notificationVolume).toBe(80);
    });

    // info 多次加载应返回相同设置
    it('多次加载应该返回相同设置', async () => {
      const result1 = await notificationSettingsLoadHandler();
      const result2 = await notificationSettingsLoadHandler();

      expect(result2.settings.id).toBe(result1.settings.id);
      expect(result2.settings.notificationVolume).toBe(result1.settings.notificationVolume);
    });
  });

  describe('notificationSettingsSaveHandler', () => {
    // info 保存部分设置
    it('应该保存部分设置更新', async () => {
      const result = await notificationSettingsSaveHandler(
        makeRequest({
          soundEnabled: false,
          notificationVolume: 50,
        }),
      );

      expect(result.settings.soundEnabled).toBe(false);
      expect(result.settings.notificationVolume).toBe(50);
      // info 未修改的设置应保持默认值
      expect(result.settings.desktopNotificationsEnabled).toBe(true);
      expect(result.settings.taskCompletedNotify).toBe(true);
    });

    // info 保存免打扰设置
    it('应该保存免打扰设置', async () => {
      const result = await notificationSettingsSaveHandler(
        makeRequest({
          doNotDisturbEnabled: true,
          doNotDisturbStart: 1380, // info 23:00
          doNotDisturbEnd: 480, // info 08:00
        }),
      );

      expect(result.settings.doNotDisturbEnabled).toBe(true);
      expect(result.settings.doNotDisturbStart).toBe(1380);
      expect(result.settings.doNotDisturbEnd).toBe(480);
    });

    // info 保存后加载应返回更新后的设置
    it('保存后加载应该返回更新后的设置', async () => {
      await notificationSettingsSaveHandler(
        makeRequest({
          errorNotify: false,
          updateNotify: false,
        }),
      );

      const result = await notificationSettingsLoadHandler();

      expect(result.settings.errorNotify).toBe(false);
      expect(result.settings.updateNotify).toBe(false);
    });

    // info 多次保存应累积更新
    it('多次保存应该累积更新', async () => {
      await notificationSettingsSaveHandler(
        makeRequest({ soundEnabled: false }),
      );

      await notificationSettingsSaveHandler(
        makeRequest({ notificationVolume: 30 }),
      );

      const result = await notificationSettingsLoadHandler();

      expect(result.settings.soundEnabled).toBe(false);
      expect(result.settings.notificationVolume).toBe(30);
    });

    // info 保存不合法音量应抛出验证错误
    it('保存不合法音量应该抛出验证错误', async () => {
      await expect(
        notificationSettingsSaveHandler(
          makeRequest({
            notificationVolume: 150,
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });

    // info 保存不合法的免打扰时间应抛出验证错误
    it('保存不合法的免打扰时间应该抛出验证错误', async () => {
      await expect(
        notificationSettingsSaveHandler(
          makeRequest({
            doNotDisturbStart: 1500, // info 超过 1439
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('notificationSettingsResetHandler', () => {
    // info 重置应恢复默认设置
    it('重置应该恢复默认设置', async () => {
      // info 先修改设置
      await notificationSettingsSaveHandler(
        makeRequest({
          soundEnabled: false,
          notificationVolume: 20,
          errorNotify: false,
        }),
      );

      // info 重置
      const result = await notificationSettingsResetHandler();

      expect(result.settings.soundEnabled).toBe(true);
      expect(result.settings.notificationVolume).toBe(80);
      expect(result.settings.errorNotify).toBe(true);
    });

    // info 重置后加载应返回默认设置
    it('重置后加载应该返回默认设置', async () => {
      await notificationSettingsSaveHandler(
        makeRequest({
          desktopNotificationsEnabled: false,
          taskCompletedNotify: false,
        }),
      );

      await notificationSettingsResetHandler();

      const result = await notificationSettingsLoadHandler();

      expect(result.settings.desktopNotificationsEnabled).toBe(true);
      expect(result.settings.taskCompletedNotify).toBe(true);
    });
  });
});