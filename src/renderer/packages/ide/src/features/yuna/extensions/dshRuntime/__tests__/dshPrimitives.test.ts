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
});
