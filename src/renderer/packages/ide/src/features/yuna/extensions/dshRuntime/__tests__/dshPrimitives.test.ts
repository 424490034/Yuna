/**
 * @jest-environment jsdom
 */
/**
 * dshPrimitives 用例：等价组件覆盖 + 未知原语的诊断占位降级（不崩溃）。
 */
import { dshPrimitivesModule } from '../dshPrimitives';

const primitives = dshPrimitivesModule as Record<string, unknown>;

describe('dshPrimitivesModule', () => {
  it('已实现的原语直取等价组件（实测消费子集）', () => {
    expect(typeof primitives.Modal).toBe('function');
    expect(typeof primitives.Button).toBe('function');
    expect(typeof primitives.ImageLightbox).toBe('function');
    // info 已实现图标不被占位组件遮蔽
    expect(String((primitives.IconQueueOutlineRegular as { displayName?: string }).displayName ?? '')).not.toContain('placeholder');
  });

  it('未知原语回落诊断占位组件（渲染 null，不抛错）', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const Unknown = primitives.DiffBlock as (props: Record<string, unknown>) => null;
    expect(typeof Unknown).toBe('function');
    // info 占位组件渲染返回 null，插件其余部分继续工作
    expect(Unknown({})).toBeNull();
    // info 同名组件的一次性警告（多次渲染不刷屏）
    Unknown({});
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain('DiffBlock');
    // info 不同原语各自警告
    (primitives.Checkbox as (props: Record<string, unknown>) => null)({});
    expect(warnSpy).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });

  it('in 存在性检查对字符串键恒真（插件条件渲染保持原语义）', () => {
    expect('Modal' in primitives).toBe(true);
    expect('DiffBlock' in primitives).toBe(true);
  });

  it('modalSelector 与官方弹层选择器同值', () => {
    expect(primitives.modalSelector).toBe(
      '[role="dialog"][aria-modal="true"], [data-menu-popup], [role="menu"]',
    );
  });

  it('observeComposition 守卫组合输入、消费刚结束标记、识别 IME 键码并在 blur 复位', () => {
    const observe = primitives.observeComposition as (
      doc?: Document,
    ) => { guards: (event: { isComposing: boolean; keyCode: number }) => boolean; dispose: () => void };
    const observation = observe(document);
    const neutral = { isComposing: false, keyCode: 13 };
    expect(observation.guards(neutral)).toBe(false);

    // info 组合期间守卫；结束后下一次守卫消费刚结束标记
    document.dispatchEvent(new Event('compositionstart'));
    expect(observation.guards(neutral)).toBe(true);
    document.dispatchEvent(new Event('compositionend'));
    expect(observation.guards(neutral)).toBe(true);
    expect(observation.guards(neutral)).toBe(false);

    // info keyup 清除刚结束标记
    document.dispatchEvent(new Event('compositionend'));
    document.dispatchEvent(new Event('keyup'));
    expect(observation.guards(neutral)).toBe(false);

    // info 事件自身标识：isComposing / IME 键码 229
    expect(observation.guards({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(observation.guards({ isComposing: false, keyCode: 229 })).toBe(true);

    // info 窗口失焦复位组合态
    document.dispatchEvent(new Event('compositionstart'));
    window.dispatchEvent(new Event('blur'));
    expect(observation.guards(neutral)).toBe(false);

    // info dispose 后移除监听：后续事件不再影响守卫（已置位的组合态保持到下一次守卫消费）
    document.dispatchEvent(new Event('compositionstart'));
    observation.dispose();
    expect(observation.guards(neutral)).toBe(true);
    // info dispose 后 blur 不再复位：组合态再次被观测为守卫
    document.dispatchEvent(new Event('compositionstart'));
    window.dispatchEvent(new Event('blur'));
    expect(observation.guards(neutral)).toBe(true);
  });

  it('无文档环境返回永不守卫的空实现', () => {
    const observe = primitives.observeComposition as (
      doc?: Document,
    ) => { guards: (event: { isComposing: boolean; keyCode: number }) => boolean; dispose: () => void };
    const observation = observe(null as unknown as Document);
    expect(observation.guards({ isComposing: true, keyCode: 229 })).toBe(false);
    expect(() => observation.dispose()).not.toThrow();
  });
});
