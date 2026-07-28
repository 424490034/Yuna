// info ExtensionRegistry 单元测试

import { ExtensionRegistry } from '../ExtensionRegistry';
import type { ProviderExtensionConfig } from '../types';

// info 创建测试用扩展配置
function createMockExtension(name: string, aliases?: readonly string[]): ProviderExtensionConfig {
  return {
    name,
    aliases,
    create: (settings: Record<string, unknown>) => ({ name, ...settings }),
  };
}

describe('ExtensionRegistry', () => {
  let registry: ExtensionRegistry;

  beforeEach(() => {
    registry = new ExtensionRegistry();
  });

  afterEach(() => {
    registry.clear();
  });

  // info 注册后应能通过名称获取
  it('should register and retrieve an extension', () => {
    const ext = createMockExtension('test-provider');
    registry.register(ext);

    expect(registry.has('test-provider')).toBe(true);
    expect(registry.get('test-provider')).toBe(ext);
  });

  // info 重复注册应忽略
  it('should ignore duplicate registration', () => {
    const ext1 = createMockExtension('test-provider');
    const ext2 = createMockExtension('test-provider');

    registry.register(ext1);
    registry.register(ext2);

    const all = registry.getAll();
    expect(all.length).toBe(1);
    expect(all[0]).toBe(ext1);
  });

  // info 注册别名后应能通过别名获取
  it('should register aliases', () => {
    const ext = createMockExtension('primary', ['alias-1', 'alias-2']);
    registry.register(ext);

    expect(registry.get('primary')).toBe(ext);
    expect(registry.get('alias-1')).toBe(ext);
    expect(registry.get('alias-2')).toBe(ext);
  });

  // info 获取未注册的扩展应返回 undefined
  it('should return undefined for unregistered extension', () => {
    expect(registry.get('non-existent')).toBeUndefined();
    expect(registry.has('non-existent')).toBe(false);
  });

  // info getAll 应返回去重后的扩展列表
  it('should return deduplicated extensions from getAll', () => {
    const ext = createMockExtension('multi-alias', ['alias-a', 'alias-b']);
    registry.register(ext);

    const all = registry.getAll();
    expect(all.length).toBe(1);
    expect(all[0].name).toBe('multi-alias');
  });

  // info getAllNames 应返回所有名称（包括别名）
  it('should return all names including aliases', () => {
    const ext = createMockExtension('primary', ['alias-1']);
    registry.register(ext);

    const names = registry.getAllNames();
    expect(names).toContain('primary');
    expect(names).toContain('alias-1');
    expect(names.length).toBe(2);
  });

  // info getAllPrimaryNames 应仅返回主名称
  it('should return only primary names', () => {
    const ext1 = createMockExtension('provider-a', ['alias-a']);
    const ext2 = createMockExtension('provider-b');
    registry.register(ext1);
    registry.register(ext2);

    const names = registry.getAllPrimaryNames();
    expect(names).toContain('provider-a');
    expect(names).toContain('provider-b');
    expect(names.length).toBe(2);
  });

  // info 注册多个扩展应全部可用
  it('should handle multiple extensions', () => {
    const ext1 = createMockExtension('provider-a');
    const ext2 = createMockExtension('provider-b');
    const ext3 = createMockExtension('provider-c', ['alias-c']);

    registry.register(ext1);
    registry.register(ext2);
    registry.register(ext3);

    expect(registry.getAll().length).toBe(3);
    expect(registry.getAllNames().length).toBe(4); // 3 names + 1 alias
  });

  // info clear 应清空所有注册
  it('should clear all registrations', () => {
    const ext = createMockExtension('test-provider');
    registry.register(ext);
    registry.clear();

    expect(registry.has('test-provider')).toBe(false);
    expect(registry.getAll().length).toBe(0);
  });

  // info 别名与主名称冲突时应忽略别名
  it('should not override existing name with alias', () => {
    const ext1 = createMockExtension('existing-name');
    const ext2 = createMockExtension('other-name', ['existing-name']);

    registry.register(ext1);
    registry.register(ext2);

    // existing-name 仍然指向 ext1
    expect(registry.get('existing-name')).toBe(ext1);
  });

  // info 扩展的 create 工厂函数应正常工作
  it('should execute create factory function', () => {
    const ext = createMockExtension('factory-test');
    registry.register(ext);

    const instance = registry.get('factory-test')?.create({ key: 'value' });
    expect(instance).toBeDefined();
    expect(instance).toHaveProperty('name', 'factory-test');
    expect(instance).toHaveProperty('key', 'value');
  });
});