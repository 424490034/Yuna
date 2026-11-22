import { whatsAppLoginManager, WhatsAppLoginManager } from '../whatsapp-login';

// 验证模块在 CJS 转译下可正常加载且导出单例
describe('whatsapp-login 模块加载', () => {
  it('可导入并导出 WhatsAppLoginManager 单例', () => {
    // 单例应为类实例
    expect(whatsAppLoginManager).toBeInstanceOf(WhatsAppLoginManager);
  });

  it('单例提供 start 与 stop 方法', () => {
    // 关键生命周期方法应可用
    expect(typeof whatsAppLoginManager.start).toBe('function');
    expect(typeof whatsAppLoginManager.stop).toBe('function');
  });
});

