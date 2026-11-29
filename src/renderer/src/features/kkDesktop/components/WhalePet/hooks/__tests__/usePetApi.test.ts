/**
 * usePetApi.test — 渲染层等价驱动 hook。
 *
 * 覆盖：未挂载时 available=false 且各方法返回安全空态、
 * 挂载后方法透传门面、注销后恢复不可用、状态读取透传。
 */
import { act, renderHook } from '@testing-library/react';
import { publishPetApiFacade, usePetApi } from '../usePetApi';

/** 门面替身（各方法为 jest.fn，返回与签名一致的值） */
const makeFacade = () => ({
  say: jest.fn(),
  sayAt: jest.fn(),
  clearBubble: jest.fn(),
  anim: jest.fn((_petId: string, _name: string, _url?: string) => true),
  playback: jest.fn((_petId: string) => ({
    currentTime: 1,
    duration: 2,
    paused: false,
    buffering: false,
    done: false,
  })),
  position: jest.fn((_petId: string, _x: number, _y: number, _mode: string) => ({ x: 10, y: 20 })),
  throw: jest.fn((_petId: string, _angle: number, _power: number) => true),
  sleep: jest.fn((_petId: string) => true),
  wake: jest.fn((_petId: string) => undefined),
  readState: jest.fn(() => [
    { id: 'main', x: 1, y: 2, facing: 'left' as const, anim: 'a', sleeping: false, bubble: null },
  ]),
  refreshBalance: jest.fn((_petId: string) => undefined),
});

beforeEach(() => {
  publishPetApiFacade(null);
});

describe('未挂载时', () => {
  it('available=false 且各方法返回安全空态', () => {
    const { result } = renderHook(() => usePetApi());
    expect(result.current.available).toBe(false);
    expect(result.current.say({ text: '你好' })).toBe(false);
    expect(result.current.sayAt('main', { text: '你好' })).toBe(false);
    expect(result.current.clearBubble('main')).toBe(false);
    expect(result.current.anim('main', 'wave')).toBe(false);
    expect(result.current.playback('main')).toBeNull();
    expect(result.current.position('main', 0.5, 0.5)).toBeNull();
    expect(result.current.throw('main', 45, 1)).toBe(false);
    expect(result.current.sleep('main')).toBe(false);
    expect(result.current.wake('main')).toBe(false);
    expect(result.current.readState()).toEqual([]);
    expect(result.current.refreshBalance('main')).toBe(false);
  });
});

describe('挂载后', () => {
  it('available 变为 true 且方法透传门面', () => {
    const facade = makeFacade();
    const { result } = renderHook(() => usePetApi());
    act(() => {
      publishPetApiFacade(facade);
    });
    expect(result.current.available).toBe(true);
    expect(result.current.say({ text: '你好' })).toBe(true);
    expect(facade.say).toHaveBeenCalledWith({ text: '你好' });
    expect(result.current.sayAt('sub', { text: '嗨' })).toBe(true);
    expect(facade.sayAt).toHaveBeenCalledWith('sub', { text: '嗨' });
    expect(result.current.clearBubble('main')).toBe(true);
    expect(result.current.anim('main', 'wave', 'http://x')).toBe(true);
    expect(facade.anim).toHaveBeenCalledWith('main', 'wave', 'http://x');
    expect(result.current.playback('main')).toMatchObject({ currentTime: 1 });
    expect(result.current.position('main', 0.5, 0.5, 'spring')).toEqual({ x: 10, y: 20 });
    expect(facade.position).toHaveBeenCalledWith('main', 0.5, 0.5, 'spring');
    expect(result.current.throw('main', 45, 2)).toBe(true);
    expect(result.current.sleep('main')).toBe(true);
    expect(result.current.wake('main')).toBe(true);
    expect(result.current.readState()).toHaveLength(1);
    expect(result.current.refreshBalance('main')).toBe(true);
  });

  it('position 缺省模式为 direct', () => {
    const facade = makeFacade();
    const { result } = renderHook(() => usePetApi());
    act(() => {
      publishPetApiFacade(facade);
    });
    result.current.position('main', 0.1, 0.2);
    expect(facade.position).toHaveBeenCalledWith('main', 0.1, 0.2, 'direct');
  });

  it('注销后 available 恢复 false', () => {
    const facade = makeFacade();
    const { result } = renderHook(() => usePetApi());
    act(() => {
      publishPetApiFacade(facade);
    });
    expect(result.current.available).toBe(true);
    act(() => {
      publishPetApiFacade(null);
    });
    expect(result.current.available).toBe(false);
  });
});
