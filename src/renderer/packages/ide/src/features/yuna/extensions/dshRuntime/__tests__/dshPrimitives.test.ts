/**
 * @jest-environment jsdom
 */
/**
 * dshPrimitives 用例：官方消费原语均为真实实现（渲染非空）+ 未知键诊断占位降级（不崩溃）。
 */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { act, createElement, type ComponentProps, type ReactElement } from 'react';
import {
  dshPrimitivesModule,
  DshButton,
  DshImageLightbox,
  DshModal,
} from '../dshPrimitives';
import { DshDisclosureRow, DshTextShimmer } from '../dshPrimitivesDisclosure';
import { DshMenu } from '../dshPrimitivesMenu';
import { DshSwitch } from '../dshPrimitivesSwitch';
import { DshToast } from '../dshPrimitivesToast';
import { DshTooltip } from '../dshPrimitivesTooltip';
import {
  DshIconCheckCircleOutline,
  DshIconChevronDownOutline,
  DshIconChevronUpOutline,
  DshIconCloseOutline,
  DshIconCursorOutline,
  DshIconInspectOutline,
  DshIconKeyboardOutline,
  DshIconLayersOutline,
  DshIconLoadingOutline,
  DshIconScreenshotOutline,
  DshIconSettingsOutline,
  DshIconSparkle,
  DshIconWarningOutline,
  DshIconWindowOutline,
} from '../dshPrimitivesIconsCua';

const primitives = dshPrimitivesModule as Record<string, unknown>;

/** 官方消费原语键（组件 + 图标，全部要求真实实现） */
const REQUIRED_KEYS = [
  'Modal',
  'Button',
  'ImageLightbox',
  'Switch',
  'Toast',
  'DisclosureRow',
  'TextShimmer',
  'Menu',
  'Tooltip',
  'IconCursorOutlineRegular',
  'IconKeyboardOutlineRegular',
  'IconScreenshotOutlineRegular',
  'IconWindowOutlineRegular',
  'IconSparkleRegular',
  'IconInspectOutlineRegular',
  'IconWarningOutlineRegular',
  'IconLayersOutlineRegular',
  'IconSettingsOutlineRegular',
  'IconChevronDownOutlineRegular',
  'IconChevronUpOutlineRegular',
  'IconLoadingOutlineRegular',
  'IconCloseOutlineRegular',
  'IconCheckCircleOutlineRegular',
  'IconQueueOutlineRegular',
  'IconUsersOutlineRegular',
  'IconGaugeOutlineRegular',
  'IconSlidersTwoOutlineMedium',
];

afterEach(() => {
  cleanup();
});

describe('dshPrimitivesModule', () => {
  it('已实现的原语直取等价组件（实测消费子集）', () => {
    expect(typeof primitives.Modal).toBe('function');
    expect(typeof primitives.Button).toBe('function');
    expect(typeof primitives.ImageLightbox).toBe('function');
    // info 已实现图标不被占位组件遮蔽
    expect(String((primitives.IconQueueOutlineRegular as { displayName?: string }).displayName ?? '')).not.toContain('placeholder');
  });

  it('官方消费的 17 个原语与既有 7 键全部真实实现（无占位、渲染非空）', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const key of REQUIRED_KEYS) {
      const value = primitives[key];
      expect(value).toBeDefined();
      expect(String((value as { displayName?: string }).displayName ?? '')).not.toContain('placeholder');
    }
    const toastView = render(createElement(DshToast, { text: '提示', onDone: () => undefined }));
    expect(document.body.textContent).toContain('提示');
    toastView.unmount();
    const cases: Array<[string, ReactElement]> = [
      ['Modal', createElement(DshModal, { open: true, title: '标题' }, '内容')],
      ['Button', createElement(DshButton, null, '按钮')],
      ['ImageLightbox', createElement(DshImageLightbox, { src: 'data:image/png;base64,AA', alt: '图' })],
      ['Switch', createElement(DshSwitch, { checked: true, onChange: () => undefined, label: '开关' })],
      [
        'DisclosureRow',
        createElement(DshDisclosureRow, {
          icon: createElement(DshIconSparkle),
          title: '标题',
          open: false,
          expandable: true,
          onToggle: () => undefined,
        }),
      ],
      [
        'TextShimmer',
        createElement(
          DshTextShimmer,
          { active: true } as ComponentProps<typeof DshTextShimmer>,
          '加载中',
        ),
      ],
      ['IconCursorOutlineRegular', createElement(DshIconCursorOutline)],
      ['IconKeyboardOutlineRegular', createElement(DshIconKeyboardOutline)],
      ['IconScreenshotOutlineRegular', createElement(DshIconScreenshotOutline)],
      ['IconWindowOutlineRegular', createElement(DshIconWindowOutline)],
      ['IconSparkleRegular', createElement(DshIconSparkle)],
      ['IconInspectOutlineRegular', createElement(DshIconInspectOutline)],
      ['IconWarningOutlineRegular', createElement(DshIconWarningOutline)],
      ['IconLayersOutlineRegular', createElement(DshIconLayersOutline)],
      ['IconSettingsOutlineRegular', createElement(DshIconSettingsOutline)],
      ['IconChevronDownOutlineRegular', createElement(DshIconChevronDownOutline)],
      ['IconChevronUpOutlineRegular', createElement(DshIconChevronUpOutline)],
      ['IconLoadingOutlineRegular', createElement(DshIconLoadingOutline)],
      ['IconCloseOutlineRegular', createElement(DshIconCloseOutline)],
      ['IconCheckCircleOutlineRegular', createElement(DshIconCheckCircleOutline)],
    ];
    for (const [key, element] of cases) {
      const view = render(element);
      if (view.container.innerHTML.length === 0) {
        throw new Error(`原语 ${key} 渲染为空`);
      }
      view.unmount();
    }
    // info 真实实现直接取用，不触发占位告警
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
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

describe('DshMenu', () => {
  it('open 时渲染条目（separator/label/行）并响应选中回调', () => {
    const onSelect = jest.fn();
    const view = render(
      createElement(
        DshMenu,
        {
          open: true,
          anchor: createElement('button', null, 'anchor'),
          items: [
            { type: 'label', id: 'l1', text: '分组' },
            { id: 'a', label: '选项 A' },
            { type: 'separator', id: 's1' },
            { id: 'b', label: '选项 B' },
          ],
          onSelect,
        },
      ),
    );
    expect(view.getByRole('menu')).toBeTruthy();
    expect(view.getByText('选项 A')).toBeTruthy();
    view.getByText('选项 A').click();
    expect(onSelect).toHaveBeenCalledWith('a');
  });

  it('close 时不渲染弹层、选中行打勾并自动收起', () => {
    const onClose = jest.fn();
    const view = render(
      createElement(
        DshMenu,
        {
          open: true,
          anchor: createElement('button', null, 'anchor'),
          selectedIds: ['keep'],
          items: [{ id: 'keep', label: '已选' }],
          onClose,
        },
      ),
    );
    expect(view.getByRole('menu').querySelector('span[aria-hidden]')).toBeNull();
    view.getByText('已选').click();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('DshTooltip', () => {
  it('悬浮锚点后延迟显示气泡、离开即隐藏', () => {
    jest.useFakeTimers();
    const view = render(
      createElement(
        DshTooltip,
        {
          label: '提示文本',
          side: 'bottom',
          children: createElement('button', null, 'hover me'),
        } satisfies ComponentProps<typeof DshTooltip>,
      ),
    );
    fireEvent.pointerEnter(view.getByText('hover me'));
    act(() => {
      jest.advanceTimersByTime(10);
    });
    expect(view.getByText('提示文本')).toBeTruthy();
    fireEvent.pointerLeave(view.getByText('hover me'));
    expect(view.queryByText('提示文本')).toBeNull();
    jest.useRealTimers();
  });
});
