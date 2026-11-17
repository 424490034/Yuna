/**
 * @jest-environment node
 */
// info 元素引用用例：ref 有效期、同窗口重新快照失效、跨窗口误用与未知引用提示

import { AxRefRegistry } from '../axRefs';
import { DesktopError } from '../errors';

/** 构造节点登记数据 */
function node(overrides: Partial<{ windowId: string; name: string }> = {}) {
  return {
    windowId: overrides.windowId ?? '100',
    path: [0, 1],
    runtimeId: [42, 7],
    role: 'button',
    name: overrides.name ?? '确定',
  };
}

describe('AxRefRegistry', () => {
  it('登记后可解析出窗口、路径与运行时标识', () => {
    const registry = new AxRefRegistry(() => 1000);
    registry.beginSnapshot('100');
    const record = registry.register('100', node());

    expect(record.ref).toMatch(/^ax-/);
    expect(registry.resolve(record.ref)).toMatchObject({
      windowId: '100',
      path: [0, 1],
      runtimeId: [42, 7],
      role: 'button',
      name: '确定',
      createdAt: 1000,
    });
  });

  it('同窗口重新快照使旧 ref 失效', () => {
    const registry = new AxRefRegistry();
    registry.beginSnapshot('100');
    const oldRef = registry.register('100', node()).ref;
    registry.beginSnapshot('100');

    expect(() => registry.resolve(oldRef)).toThrow(DesktopError);
    try {
      registry.resolve(oldRef);
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('AX_REF_EXPIRED');
      expect(desktopError.hint).toContain('重新');
    }
  });

  it('其他窗口的快照不影响本窗口 ref', () => {
    const registry = new AxRefRegistry();
    registry.beginSnapshot('100');
    const ref = registry.register('100', node()).ref;
    registry.beginSnapshot('200');

    expect(registry.resolve(ref).windowId).toBe('100');
  });

  it('跨窗口使用 ref 时明确拒绝', () => {
    const registry = new AxRefRegistry();
    registry.beginSnapshot('100');
    const ref = registry.register('100', node()).ref;

    try {
      registry.resolve(ref, '200');
      throw new Error('未按预期拒绝跨窗口引用');
    } catch (error) {
      const desktopError = error as DesktopError;
      expect(desktopError.code).toBe('AX_REF_WINDOW_MISMATCH');
      expect(desktopError.message).toContain('100');
      expect(desktopError.hint).toContain('200');
    }
  });

  it('未知 ref 提示重新获取元素列表', () => {
    const registry = new AxRefRegistry();
    try {
      registry.resolve('ax-missing');
      throw new Error('未按预期拒绝未知引用');
    } catch (error) {
      expect((error as DesktopError).code).toBe('AX_REF_EXPIRED');
    }
  });
});
