/**
 * @jest-environment node
 */
// info 页面浮层逻辑测试：提示条位置、手势命名、选择裁剪、指针投影与存在感状态

import { createExtensionSandbox } from './helpers/extensionSandbox';

interface Point {
  x: number;
  y: number;
}
interface Size {
  width: number;
  height: number;
}
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface ChipPlacement {
  dx: number;
  dy: number;
  flipped: boolean;
  bottom: boolean;
}
interface Gesture {
  pressedAt: Point | null;
  dragging: boolean;
}
interface ChipModule {
  NO_GESTURE: Gesture;
  placeChip(cursor: Point, width: number, viewport: Size): ChipPlacement;
  nameInput(gesture: Gesture, input: Record<string, unknown>): { gesture: Gesture; verb: string };
}
interface PickerModule {
  describeElement(element: { localName: string; id?: string; classList?: string[] }): string;
  clipToViewport(rect: Rect, size: Size): Rect;
  normalizeSelection(from: Point, to: Point, viewport: Size): Rect;
  selectionResult(input: {
    mode: 'element' | 'region';
    rect: Rect;
    viewport: Size;
    descriptor?: string;
  }): { kind: string; rect?: Rect; viewport?: Size; descriptor?: string };
}
interface PointerState {
  point: Point;
  aim: Point | null;
  gesture: Gesture;
  verb: string;
  ringAt: Point | null;
}
interface PointerModule {
  restPoint(viewport: Size): Point;
  clampPoint(point: Point, viewport: Size): Point;
  createState(viewport: Size): PointerState;
  applyInput(state: PointerState, input: Record<string, unknown>, viewport: Size): PointerState;
  chipPlacement(point: Point, width: number, viewport: Size): ChipPlacement;
}
interface PresenceModule {
  derivePresence(
    activity: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): {
    glow: boolean;
    frame: boolean;
    tag: boolean;
    ask: boolean;
    stop: boolean;
    label: string;
    pill: boolean;
    pillText: string;
  };
  stopFeedback(delivered: boolean): string;
}

function loadOverlay(): {
  chip: ChipModule;
  picker: PickerModule;
  pointer: PointerModule;
  presence: PresenceModule;
} {
  const sandbox = createExtensionSandbox();
  sandbox.run('overlay/chip.js');
  sandbox.run('overlay/picker.js');
  sandbox.run('overlay/pointer.js');
  sandbox.run('overlay/presence.js');
  const relay = sandbox.relay();
  const overlay = relay.overlay as Record<string, unknown>;
  return {
    chip: overlay.chip as ChipModule,
    picker: overlay.picker as PickerModule,
    pointer: overlay.pointer as PointerModule,
    presence: overlay.presence as PresenceModule,
  };
}

const VIEWPORT = { width: 1000, height: 700 };

describe('浮层提示条', () => {
  const { chip } = loadOverlay();

  it('默认挂在箭头右下并保持视口边距', () => {
    expect(chip.placeChip({ x: 400, y: 300 }, 60, VIEWPORT)).toEqual({
      dx: 13,
      dy: 16,
      flipped: false,
      bottom: false,
    });
  });

  it('靠近右边缘翻转、靠近底部侧挂并在右下角收回视口', () => {
    expect(chip.placeChip({ x: 920, y: 300 }, 60, VIEWPORT)).toEqual({
      dx: -52,
      dy: 18,
      flipped: true,
      bottom: false,
    });
    expect(chip.placeChip({ x: 400, y: 655 }, 60, VIEWPORT).bottom).toBe(true);
    expect(chip.placeChip({ x: 980, y: 690 }, 60, VIEWPORT)).toEqual({
      dx: -66,
      dy: -20,
      flipped: true,
      bottom: true,
    });
  });

  it('任意位置都不会越出左右边界', () => {
    for (const width of [40, 120, 220]) {
      for (let x = -20; x <= 1020; x += 7) {
        for (const y of [10, 300, 660, 699]) {
          const { dx } = chip.placeChip({ x, y }, width, VIEWPORT);
          expect(x + dx).toBeGreaterThanOrEqual(8);
          expect(x + dx + width).toBeLessThanOrEqual(VIEWPORT.width - 8);
        }
      }
    }
  });
});

describe('浮层手势命名', () => {
  const { chip } = loadOverlay();

  function verbs(inputs: Record<string, unknown>[]): string[] {
    let gesture = chip.NO_GESTURE;
    return inputs.map((input) => {
      const named = chip.nameInput(gesture, input);
      gesture = named.gesture;
      return named.verb;
    });
  }

  it('把按下移动释放识别为点击与拖拽', () => {
    const press = { kind: 'press', x: 10, y: 10, button: 'left', clickCount: 1 };
    expect(
      verbs([
        { kind: 'move', x: 10, y: 10 },
        press,
        { kind: 'release', x: 10, y: 10 },
      ]),
    ).toEqual(['Moving', 'Clicking', 'Clicking']);
    expect(
      verbs([
        press,
        { kind: 'move', x: 12, y: 11 },
        { kind: 'move', x: 40, y: 30 },
        { kind: 'release', x: 40, y: 30 },
      ]),
    ).toEqual(['Clicking', 'Clicking', 'Dragging', 'Dragging']);
  });

  it('滚轮与按键不会打乱按住的按钮', () => {
    expect(
      verbs([
        { kind: 'press', x: 10, y: 10, button: 'left', clickCount: 1 },
        { kind: 'wheel', x: 10, y: 10 },
        { kind: 'key' },
        { kind: 'move', x: 80, y: 10 },
      ]),
    ).toEqual(['Clicking', 'Scrolling', 'Typing', 'Dragging']);
  });
});

describe('浮层选择器', () => {
  const { picker } = loadOverlay();

  it('裁剪到视口并规范拖拽方向', () => {
    expect(picker.clipToViewport({ x: -5.2, y: 690.4, width: 100, height: 20 }, VIEWPORT)).toEqual({
      x: 0,
      y: 690,
      width: 95,
      height: 10,
    });
    expect(picker.normalizeSelection({ x: 300, y: 400 }, { x: 100, y: 120 }, VIEWPORT)).toEqual({
      x: 100,
      y: 120,
      width: 200,
      height: 280,
    });
  });

  it('拖拽过小返回整屏，元素选择保留描述', () => {
    expect(
      picker.selectionResult({ mode: 'region', rect: { x: 10, y: 10, width: 4, height: 4 }, viewport: VIEWPORT })
        .kind,
    ).toBe('viewport');
    expect(
      picker.selectionResult({
        mode: 'element',
        rect: { x: 10, y: 10, width: 80, height: 20 },
        viewport: VIEWPORT,
        descriptor: '<button#save>',
      }),
    ).toEqual({
      kind: 'element',
      rect: { x: 10, y: 10, width: 80, height: 20 },
      viewport: VIEWPORT,
      descriptor: '<button#save>',
    });
  });

  it('描述元素时优先 id 与首个类名', () => {
    expect(picker.describeElement({ localName: 'button', id: 'save' })).toBe('<button#save>');
    expect(picker.describeElement({ localName: 'div', classList: ['card', 'wide'] })).toBe('<div.card>');
    expect(picker.describeElement({ localName: 'span' })).toBe('<span>');
  });
});

describe('浮层指针', () => {
  const { pointer } = loadOverlay();

  it('初始停靠左下，输入后移动到目标并留下圆环', () => {
    const state = pointer.createState(VIEWPORT);
    expect(state.point).toEqual({ x: 18, y: 665 });
    const next = pointer.applyInput(state, { kind: 'press', x: 200, y: 300, button: 'left', clickCount: 1 }, VIEWPORT);
    expect(next.point).toEqual({ x: 200, y: 300 });
    expect(next.ringAt).toEqual({ x: 200, y: 300 });
    expect(next.verb).toBe('Clicking');
  });

  it('坐标超出视口时被裁剪', () => {
    expect(pointer.clampPoint({ x: -10, y: 900 }, VIEWPORT)).toEqual({ x: 0, y: 700 });
    const state = pointer.createState(VIEWPORT);
    const moved = pointer.applyInput(state, { kind: 'move', x: 2000, y: 1200 }, VIEWPORT);
    expect(moved.point).toEqual({ x: 1000, y: 700 });
  });
});

describe('浮层存在感', () => {
  const { presence } = loadOverlay();

  it('主标签工作时显示光边与停止按钮', () => {
    const view = presence.derivePresence(
      { state: 'working', session: 's1', label: '点击并输入', canStop: true },
      { role: 'main' },
    );
    expect(view).toMatchObject({
      glow: true,
      frame: true,
      tag: true,
      ask: false,
      stop: true,
      label: '点击并输入',
      pill: false,
    });
  });

  it('次级标签只显示分组提示，等待输入显示提问条', () => {
    const secondary = presence.derivePresence(
      { state: 'working', session: 's1', canStop: false },
      { role: 'secondary', dismissed: 's2' },
    );
    expect(secondary).toMatchObject({ pill: true, tag: false, frame: false, stop: false });
    expect(secondary.pillText).toContain('工作');
    const waiting = presence.derivePresence({ state: 'waiting', session: 's1' }, { role: 'main' });
    expect(waiting).toMatchObject({ ask: true, tag: false });
  });

  it('停止反馈区分送达与未送达', () => {
    expect(presence.stopFeedback(true)).toBe('正在停止');
    expect(presence.stopFeedback(false)).toContain('未送达');
  });
});
