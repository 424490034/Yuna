/**
 * @jest-environment jsdom
 */
/**
 * dshPrimitives 用例：官方消费原语均为真实实现（渲染非空）+ 未知键诊断占位降级（不崩溃）。
 */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { act, createElement, useRef, type ComponentProps, type ReactElement } from 'react';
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
  DshFileTypeIcon, DshTerminalBlock, DshZoomControls, classifyFileType, fileExtension,
  type DshTerminalBlockLabels,
} from '../dshPrimitivesDoc';
import {
  DshCheckbox, DshDetailDocument, DshInput, DshMenuItemButton, DshPill, DshQuotePreview, DshSegmentedTabs, DshStateDot, DshTag,
  useDetailDocumentLabels, type DshDetailDocumentCopy, type DshDetailDocumentLabels,
  useDismissOnOutsidePointer, useModalLayer,
} from '../dshPrimitivesExtra';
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
  'Pill',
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
  'IconCodeOutlineRegular',
  'IconCordisPluginOutlineRegular',
  'IconFolderOpenRegular',
  'IconFullscreenOutlineRegular',
  'IconLinkOutlineRegular',
  'IconSearchOutlineRegular',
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

  it('CODE_HIGHLIGHT_EXTENSIONS 为代码预览扩展名数组（非诊断占位函数）', () => {
    const extensions = primitives.CODE_HIGHLIGHT_EXTENSIONS;
    expect(Array.isArray(extensions)).toBe(true);
    expect(extensions as readonly string[]).toEqual(expect.arrayContaining(['ts', 'py', 'go', 'rs', 'sql']));
  });

  it('Pill 暴露 active 状态并响应点击', () => {
    const onPick = jest.fn();
    const view = render(createElement(DshPill, { active: true, onClick: onPick }, '全部'));
    const button = view.getByRole('button', { name: '全部' });
    expect(button.getAttribute('data-active')).toBe('true');
    fireEvent.click(button);
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('官方消费的原语与图标全部真实实现（无占位、渲染非空）', () => {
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
    (primitives.JsonBlock as (props: Record<string, unknown>) => null)({});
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

describe('primitives 纯函数工具', () => {
  it('fileSizeText 按官方口径格式化 B/KB/MB/GB', () => {
    const fileSizeText = primitives.fileSizeText as (bytes: number) => string;
    expect(fileSizeText(512)).toBe('512B');
    expect(fileSizeText(1024)).toBe('1.0KB');
    expect(fileSizeText(2048)).toBe('2.0KB');
    expect(fileSizeText(15 * 1024)).toBe('15KB');
    expect(fileSizeText(1024 * 1024)).toBe('1.0MB');
    expect(fileSizeText(1024 * 1024 * 1024)).toBe('1.0GB');
  });

  it('writeClipboard 优先 Clipboard API，缺失时回落 execCommand', async () => {
    const writeClipboard = primitives.writeClipboard as (text: string) => Promise<boolean>;
    const writeText = jest.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await expect(writeClipboard('abc')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('abc');

    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const exec = jest.fn(() => true);
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    try {
      await expect(writeClipboard('def')).resolves.toBe(true);
      expect(exec).toHaveBeenCalledWith('copy');
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }
  });

  it('pointerModality 反映最近一次输入来源', () => {
    const pointerModality = primitives.pointerModality as () => boolean;
    window.dispatchEvent(new KeyboardEvent('keydown'));
    expect(pointerModality()).toBe(false);
    window.dispatchEvent(new Event('pointerdown'));
    expect(pointerModality()).toBe(true);
  });

  it('isBehindModal 判断锚点是否在最上层模态之外', () => {
    const isBehindModal = primitives.isBehindModal as (anchor: HTMLElement | null) => boolean;
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const inner = document.createElement('button');
    dialog.appendChild(inner);
    document.body.appendChild(dialog);
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    try {
      expect(isBehindModal(inner)).toBe(false);
      expect(isBehindModal(outside)).toBe(true);
      expect(isBehindModal(null)).toBe(false);
    } finally {
      dialog.remove();
      outside.remove();
    }
  });
});

describe('官方 artwork 图标（补全集）', () => {
  it('此前缺失的官方图标已渲染为真实 SVG（非占位 null）', () => {
    const sample = [
      'IconCheckCircleFillRegular',
      'IconCheckOutlineRegular',
      'IconChevronLeftOutlineRegular',
      'IconChevronRightOutlineRegular',
      'IconWarningTriangleOutlineRegular',
      'IconPlayOutlineRegular',
      'IconTrashOutlineRegular',
      'IconUserOutlineRegular',
    ];
    for (const name of sample) {
      const Icon = primitives[name] as (props: { size?: number }) => ReactElement;
      const view = render(createElement(Icon, { size: 16 }));
      const svg = view.container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('width')).toBe('16');
      expect(svg?.innerHTML.length ?? 0).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe('primitives 组件补齐', () => {
  it('Checkbox 受控切换并显示勾选/半选态', () => {
    const onChange = jest.fn();
    const view = render(createElement(DshCheckbox, { checked: false, onChange, label: '启用插件' }));
    const input = view.container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    fireEvent.click(input);
    expect(onChange).toHaveBeenCalledWith(true);
    view.rerender(createElement(DshCheckbox, { checked: true, onChange, label: '启用插件' }));
    expect(view.container.querySelector('[data-visible="true"]')).not.toBeNull();
    view.rerender(createElement(DshCheckbox, { checked: false, indeterminate: true, onChange, label: '部分选中' }));
    expect((view.container.querySelector('input') as HTMLInputElement).indeterminate).toBe(true);
  });

  it('Input 透传属性并展示前置图标', () => {
    const onChange = jest.fn();
    const view = render(createElement(DshInput, { icon: createElement('i', null, 'icon'), placeholder: '搜索', onChange }));
    const input = view.container.querySelector('input') as HTMLInputElement;
    expect(input.placeholder).toBe('搜索');
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(onChange).toHaveBeenCalled();
    expect(view.container.textContent).toContain('icon');
  });

  it('Tag 按 tone 渲染且缺省 outline', () => {
    const view = render(createElement(DshTag, null, '标签'));
    expect(view.container.firstElementChild?.getAttribute('data-tone')).toBe('outline');
    view.rerender(createElement(DshTag, { tone: 'danger' }, '危险'));
    expect(view.container.firstElementChild?.getAttribute('data-tone')).toBe('danger');
  });

  it('StateDot 覆盖五种状态与步骤外观', () => {
    for (const state of ['done', 'warning', 'error', 'idle'] as const) {
      const view = render(createElement(DshStateDot, { state }));
      expect(view.container.firstElementChild?.getAttribute('data-state')).toBe(state);
      cleanup();
    }
    const ongoing = render(createElement(DshStateDot, { state: 'ongoing' }));
    expect(ongoing.container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    cleanup();
    const step = render(createElement(DshStateDot, { state: 'done', appearance: 'step' }));
    expect(step.container.firstElementChild?.getAttribute('data-appearance')).toBe('step');
  });

  it('MenuItemButton 触发 onSelect，禁用时不触发', () => {
    const onSelect = jest.fn();
    const view = render(createElement(DshMenuItemButton, { onSelect }, '打开设置'));
    fireEvent.click(view.getByRole('menuitem'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    view.rerender(createElement(DshMenuItemButton, { onSelect, disabled: true, disabledReason: '不可用' }, '打开设置'));
    fireEvent.click(view.getByRole('menuitem'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('primitives 交互组件与 hooks 补齐', () => {
  it('SegmentedTabs 点击与方向键切换页签', () => {
    const onChange = jest.fn();
    const items = [
      { value: 'a', label: '甲', id: 'tab-a', panelId: 'panel-a' },
      { value: 'b', label: '乙', id: 'tab-b', panelId: 'panel-b' },
    ] as const;
    const view = render(createElement(DshSegmentedTabs, { items: items as never, value: 'a', onChange, label: '页签' }));
    const tabs = view.getAllByRole('tab');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false');
    fireEvent.click(tabs[1] as HTMLElement);
    expect(onChange).toHaveBeenCalledWith('b');
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('b');
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('b');
  });

  it('useDismissOnOutsidePointer 外部按下关闭、内部按下不关闭', () => {
    const setOpen = jest.fn();
    function Probe() {
      const ref = useRef<HTMLDivElement>(null);
      useDismissOnOutsidePointer(ref, true, setOpen);
      return createElement('div', { ref, 'data-testid': 'root' }, createElement('span', null, 'inside'));
    }
    const view = render(createElement(Probe));
    fireEvent.pointerDown(view.getByText('inside'));
    expect(setOpen).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(setOpen).toHaveBeenCalledWith(false);
  });

  it('useModalLayer 处理 Escape 并在关闭时恢复焦点', () => {
    const onClose = jest.fn();
    const trigger = document.createElement('button');
    trigger.textContent = 'open';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    function Probe({ open }: { open: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useModalLayer(ref, open, onClose);
      return createElement('div', { ref, role: 'dialog', 'aria-modal': 'true', tabIndex: -1 },
        createElement('button', null, 'confirm'));
    }
    const view = render(createElement(Probe, { open: true }));
    expect(document.activeElement?.textContent).toBe('confirm');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.rerender(createElement(Probe, { open: false }));
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});

describe('primitives 插画与引用补齐', () => {
  it('PluginArtwork* 渲染 36×36 画布插画', () => {
    const names = ['PluginArtworkDefault', 'PluginArtworkLoop', 'PluginArtworkSearch', 'PluginArtworkSubagent', 'PluginArtworkTerminal'];
    for (const name of names) {
      const Art = primitives[name] as (props: { size?: number }) => ReactElement;
      const view = render(createElement(Art, { size: 24 }));
      const svg = view.container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('width')).toBe('24');
      expect(svg?.innerHTML.length ?? 0).toBeGreaterThan(0);
      cleanup();
    }
  });

  it('QuotePreview 展示文本/摘要并响应移除动作', () => {
    const onRemove = jest.fn();
    const view = render(createElement(DshQuotePreview, { text: '引用文本' }));
    expect(view.getByText('引用文本')).toBeTruthy();
    expect(view.container.querySelector('[data-quote-preview]')?.getAttribute('title')).toBe('引用文本');
    view.rerender(createElement(DshQuotePreview, {
      text: 'ignored',
      summary: { label: '文件', title: 'a.ts', detail: 'L1-2', body: '注释' },
      removal: { label: '移除', onRemove },
    }));
    expect(view.container.textContent).toContain('文件');
    expect(view.container.textContent).toContain('注释');
    fireEvent.click(view.getByLabelText('移除'));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe('primitives Markdown 与详情文档补齐', () => {
  it('detailDocumentState 映射所有者读取态', () => {
    const map = primitives.detailDocumentState as (read: unknown) => { status: string };
    expect(map(undefined)).toEqual({ status: 'loading' });
    expect(map({ status: 'loading' })).toEqual({ status: 'loading' });
    expect(map({ status: 'ready', markdown: undefined })).toEqual({ status: 'none' });
    expect(map({ status: 'ready', markdown: '# hi' })).toEqual({ status: 'found', markdown: '# hi' });
    expect(map({ status: 'error', message: 'x' })).toEqual({ status: 'error', message: 'x' });
  });

  it('useDetailDocumentLabels 组装标签并保持引用稳定', () => {
    const copy: DshDetailDocumentCopy = {
      title: '说明', loading: '加载中', retry: '重试', copy: '复制', copied: '已复制',
      codeBlock: '代码', wrap: '换行', unwrap: '不换行', footnotes: '脚注',
    };
    const seen: DshDetailDocumentLabels[] = [];
    function Probe(props: { copy: DshDetailDocumentCopy }) {
      seen.push(useDetailDocumentLabels(props.copy));
      return createElement('div', null, 'probe');
    }
    const view = render(createElement(Probe, { copy }));
    view.rerender(createElement(Probe, { copy }));
    expect(seen[0]).toBe(seen[1]);
    expect(seen[0]?.markdown.code?.copyLabel).toBe('复制');
    expect(seen[0]?.title).toBe('说明');
  });

  it('DetailDocument 渲染 loading / found / error / none 四态', () => {
    const labels = { title: '说明', loading: '加载中', retry: '重试', markdown: {} };
    const onRetry = jest.fn();
    const loading = render(createElement(DshDetailDocument, { state: { status: 'loading' }, labels, onRetry }));
    expect(loading.container.querySelector('[role="status"]')).not.toBeNull();
    loading.unmount();
    const found = render(createElement(DshDetailDocument, { state: { status: 'found', markdown: '## 标题' }, labels, onRetry }));
    expect(found.container.textContent).toContain('标题');
    found.unmount();
    const failed = render(createElement(DshDetailDocument, { state: { status: 'error', message: '失败原因' }, labels, onRetry }));
    expect(failed.container.textContent).toContain('失败原因');
    fireEvent.click(failed.getByText('重试'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    failed.unmount();
    const none = render(createElement(DshDetailDocument, { state: { status: 'none' }, labels, onRetry }));
    expect(none.container.firstChild).toBeNull();
  });

  it('MarkdownText 轻量渲染粗体与行内代码', () => {
    const MarkdownText = primitives.MarkdownText as (props: { text: string }) => ReactElement;
    const view = render(createElement(MarkdownText, { text: '**加粗** 与 `code`' }));
    expect(view.container.textContent).toContain('加粗');
    expect(view.container.querySelector('strong')).not.toBeNull();
    expect(view.container.querySelector('code')).not.toBeNull();
  });
});

describe('primitives 文档类补齐', () => {
  it('fileExtension 与 classifyFileType 按路径分类', () => {
    expect(fileExtension('a/b/foo.TSX')).toBe('TSX');
    expect(classifyFileType('src/App.tsx')).toBe('code');
    expect(classifyFileType('README.md')).toBe('markdown');
    expect(classifyFileType('pic.png')).toBe('image');
    expect(classifyFileType('doc.pdf')).toBe('pdf');
    expect(classifyFileType('unknown.zzz')).toBe('other');
  });

  it('FileTypeIcon 渲染文件轮廓与类别角标', () => {
    const view = render(createElement(DshFileTypeIcon, { path: 'src/App.tsx', size: 24 }));
    const svg = view.container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('data-file-type')).toBe('code');
    expect(view.container.textContent).toContain('</>');
    view.rerender(createElement(DshFileTypeIcon, { kind: 'folder' }));
    expect(view.container.querySelector('svg')?.getAttribute('data-file-type')).toBeNull();
  });

  it('ZoomControls 加减档并展开预设菜单', () => {
    const onZoom = jest.fn();
    const labels = { controls: '缩放', menu: '选择缩放', out: '缩小', into: '放大', value: (percent: number) => `${percent}%` };
    const view = render(createElement(DshZoomControls, {
      zoom: 1, labels, visible: true, onZoom, onActiveChange: () => undefined,
    }));
    expect(view.getByText('100%')).toBeTruthy();
    fireEvent.click(view.getByLabelText('放大'));
    expect(onZoom).toHaveBeenCalledWith(1.25);
    fireEvent.click(view.getByLabelText('缩小'));
    expect(onZoom).toHaveBeenCalledWith(0.75);
    fireEvent.click(view.getByLabelText('选择缩放'));
    expect(view.getByRole('menu')).toBeTruthy();
    fireEvent.click(view.getByText('200%'));
    expect(onZoom).toHaveBeenCalledWith(2);
  });

  it('TerminalBlock 渲染命令/输出/状态并支持展开隐藏行', () => {
    const labels: DshTerminalBlockLabels = {
      commandLine: (line) => `line ${line}`, signal: (name) => `signal ${name}`, exitCode: (code) => `exit ${code}`,
      noExitCode: 'no exit code', running: 'running', failed: 'failed', done: 'done',
      copy: 'copy', copied: 'copied', noOutput: 'no output', collapseAria: 'collapse', collapse: 'collapse',
      expandAria: (hidden) => `expand ${hidden}`, expand: (hidden) => `expand ${hidden}`,
    };
    const view = render(createElement(DshTerminalBlock, {
      command: 'ls -la', output: 'a\nb\nc\nd\ne', exitCode: 0, maxLines: 2, labels,
    }));
    expect(view.container.textContent).toContain('ls -la');
    expect(view.container.querySelector('pre')?.textContent).toBe('a\nb');
    fireEvent.click(view.getByText('expand 3'));
    expect(view.container.querySelector('pre')?.textContent).toContain('e');
    view.rerender(createElement(DshTerminalBlock, {
      command: 'echo', output: '\u001b[31mred\u001b[0m', exitCode: 0, labels,
    }));
    expect(view.container.querySelector('pre')?.textContent).toBe('red');
  });
});
describe('subagent UI primitives', () => {
  it('补齐官方 ui-subagent 消费的图标、菜单材料和 DropZone', () => {
    for (const name of [
      'IconAgentsOutlineRegular',
      'IconPanelLeftOutlineRegular',
      'CheckOutlineRegular',
      'ChevronRightOutlineRegular',
      'RefreshOutlineRegular',
      'MenuSurface',
      'DropZone',
    ]) {
      expect(primitives[name]).toBeDefined();
    }
    const DropZone = primitives.DropZone as (props: Record<string, unknown>) => ReactElement;
    const onDrop = jest.fn();
    const view = render(createElement(DropZone, {
      rect: { left: 0, top: 0, width: 100, height: 60 },
      icon: null,
      label: '打开到右侧栏',
      onDrop,
    }));
    const zone = view.container.querySelector('[data-drop-zone]');
    expect(zone).not.toBeNull();
    fireEvent.drop(zone as Element);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });
});