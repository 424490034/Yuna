// info 滚动同步工具函数测试
import { handleScrollSync, createInputScrollHandler, createOutputScrollHandler } from '../scrollSync';

describe('handleScrollSync', () => {
  function createMockElement(
    overrides: Partial<HTMLElement> = {},
  ): HTMLElement {
    const el = {
      scrollTop: 0,
      scrollHeight: 1000,
      clientHeight: 500,
      ...overrides,
    } as unknown as HTMLElement;
    return el;
  }

  it('source 或 target 为 null 时不做任何操作', () => {
    // 不应抛出异常
    expect(() => {
      handleScrollSync(null as unknown as HTMLElement, createMockElement());
    }).not.toThrow();

    expect(() => {
      handleScrollSync(createMockElement(), null as unknown as HTMLElement);
    }).not.toThrow();
  });

  it('source 滚动到顶部时 target 也滚动到顶部', () => {
    const source = createMockElement({ scrollTop: 0 });
    const target = createMockElement({ scrollHeight: 2000, clientHeight: 500 });

    handleScrollSync(source, target);

    expect(target.scrollTop).toBe(0);
  });

  it('source 滚动到中间位置时 target 按比例同步', () => {
    // source: scrollHeight=1000, clientHeight=500 → scrollMax=500
    // source scrollTop=250 → ratio=0.5
    const source = createMockElement({ scrollTop: 250, scrollHeight: 1000, clientHeight: 500 });
    // target: scrollHeight=2000, clientHeight=500 → scrollMax=1500
    const target = createMockElement({ scrollHeight: 2000, clientHeight: 500 });

    handleScrollSync(source, target);

    // ratio=0.5 → target.scrollTop=0.5*1500=750
    expect(target.scrollTop).toBe(750);
  });

  it('source 滚动到底部时 target 也滚动到底部', () => {
    const source = createMockElement({ scrollTop: 500, scrollHeight: 1000, clientHeight: 500 });
    const target = createMockElement({ scrollHeight: 2000, clientHeight: 500 });

    handleScrollSync(source, target);

    expect(target.scrollTop).toBe(1500);
  });

  it('target 的滚动空间为 0 时不改变 scrollTop', () => {
    const source = createMockElement({ scrollTop: 250, scrollHeight: 1000, clientHeight: 500 });
    const target = createMockElement({ scrollHeight: 500, clientHeight: 500 });

    handleScrollSync(source, target);

    expect(target.scrollTop).toBe(0);
  });
});

describe('createInputScrollHandler', () => {
  it('inputRef 为 null 时返回 undefined', () => {
    const inputRef = { current: null };
    const outputRef = { current: document.createElement('div') };
    const handler = createInputScrollHandler(inputRef, outputRef);
    expect(handler).toBeUndefined();
  });

  it('outputRef 为 null 时返回 undefined', () => {
    const inputRef = { current: document.createElement('div') };
    const outputRef = { current: null };
    const handler = createInputScrollHandler(inputRef, outputRef);
    expect(handler).toBeUndefined();
  });

  it('两个 ref 都存在时返回可调用函数', () => {
    const inputRef = { current: document.createElement('div') };
    const outputRef = { current: document.createElement('div') };
    const handler = createInputScrollHandler(inputRef, outputRef);
    expect(handler).toBeDefined();
    expect(typeof handler).toBe('function');
  });

  it('调用返回的函数会执行滚动同步', () => {
    const inputEl = document.createElement('div');
    Object.defineProperty(inputEl, 'scrollHeight', { value: 1000 });
    Object.defineProperty(inputEl, 'clientHeight', { value: 500 });
    Object.defineProperty(inputEl, 'scrollTop', { value: 250, writable: true });

    const outputEl = document.createElement('div');
    Object.defineProperty(outputEl, 'scrollHeight', { value: 2000 });
    Object.defineProperty(outputEl, 'clientHeight', { value: 500 });
    Object.defineProperty(outputEl, 'scrollTop', { value: 0, writable: true });

    const inputRef = { current: inputEl };
    const outputRef = { current: outputEl };
    const handler = createInputScrollHandler(inputRef, outputRef)!;

    handler();

    expect(outputEl.scrollTop).toBe(750);
  });
});

describe('createOutputScrollHandler', () => {
  it('outputRef 为 null 时返回 undefined', () => {
    const outputRef = { current: null };
    const inputRef = { current: document.createElement('div') };
    const handler = createOutputScrollHandler(outputRef, inputRef);
    expect(handler).toBeUndefined();
  });

  it('inputRef 为 null 时返回 undefined', () => {
    const outputRef = { current: document.createElement('div') };
    const inputRef = { current: null };
    const handler = createOutputScrollHandler(outputRef, inputRef);
    expect(handler).toBeUndefined();
  });

  it('两个 ref 都存在时返回可调用函数', () => {
    const outputRef = { current: document.createElement('div') };
    const inputRef = { current: document.createElement('div') };
    const handler = createOutputScrollHandler(outputRef, inputRef);
    expect(handler).toBeDefined();
    expect(typeof handler).toBe('function');
  });

  it('调用返回的函数会执行滚动同步', () => {
    const outputEl = document.createElement('div');
    Object.defineProperty(outputEl, 'scrollHeight', { value: 2000 });
    Object.defineProperty(outputEl, 'clientHeight', { value: 500 });
    Object.defineProperty(outputEl, 'scrollTop', { value: 750, writable: true });

    const inputEl = document.createElement('div');
    Object.defineProperty(inputEl, 'scrollHeight', { value: 1000 });
    Object.defineProperty(inputEl, 'clientHeight', { value: 500 });
    Object.defineProperty(inputEl, 'scrollTop', { value: 0, writable: true });

    const outputRef = { current: outputEl };
    const inputRef = { current: inputEl };
    const handler = createOutputScrollHandler(outputRef, inputRef)!;

    handler();

    expect(inputEl.scrollTop).toBe(250);
  });
});