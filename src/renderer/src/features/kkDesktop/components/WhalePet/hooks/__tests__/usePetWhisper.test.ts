/**
 * usePetWhisper.test — 单实例碎碎念执行器触发与跳过规则。
 *
 * 覆盖：LLM 成功气泡/动画、失败不伪造（周期静默、手动提示）、manual 决定是否念出、
 * 睡觉/锁占用/页面隐藏跳过本轮、表情包配图、事件与菜单手动入口。
 */
jest.mock('../../../../../../apis/ai/petDesktop', () => {
  const memory = jest.fn(async () => ({ data: { ok: true, messages: [], threadId: 'thread-x' } }));
  const chat = jest.fn(async () => ({ data: { ok: true, messages: [] } }));
  return {
    usePetChatMemoryRpc: () => [{}, memory],
    usePetChatRpc: () => [{}, chat],
  };
});

jest.mock('../../../../../../apis/ai/ideVoice', () => ({
  useIdeVoiceSpeak: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));

// info animations 模块含 import.meta.glob（ts-jest CJS 环境不支持），stub 隔离（packRegistry 依赖链）
jest.mock('../../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => ''),
  shouldMirror: jest.fn(() => false),
}));

import { act, renderHook } from '@testing-library/react';
import { makeTestPetSettings } from '../../../../../../../../main/utils/petDesktop/petSettings';
import { DEFAULT_ANIMATIONS } from '../../consts/animationConfig';
import {
  buildWhisperInstruction,
  isWhisperSkipScene,
  usePetWhisper,
  type PetWhisperEngine,
  type UsePetWhisperOptions,
} from '../usePetWhisper';

/** 设置快照 */
const makeSettings = () => makeTestPetSettings();

/** 构造 hook 入参（默认启用） */
const makeOptions = (overrides: Partial<UsePetWhisperOptions> = {}): UsePetWhisperOptions => {
  /** 设置快照 */
  const settings = overrides.settings ?? makeSettings();
  return {
    petId: 'main',
    settings,
    settingsRef: { current: settings },
    voiceVolume: 80,
    onSay: jest.fn(),
    playAnimation: jest.fn(),
    ...overrides,
  };
};

/** 构造 LLM 替身（ok=false 模拟调用失败） */
const makeEngine = (ok: boolean, text = ''): PetWhisperEngine => ({
  send: jest.fn().mockResolvedValue({ ok, text }),
});

describe('isWhisperSkipScene', () => {
  it('睡觉/页面隐藏/锁占用任一命中即跳过', () => {
    expect(isWhisperSkipScene({})).toBe(false);
    expect(isWhisperSkipScene({ sleeping: true })).toBe(true);
    expect(isWhisperSkipScene({ hidden: true })).toBe(true);
    expect(isWhisperSkipScene({ locked: true })).toBe(true);
  });
});

describe('buildWhisperInstruction', () => {
  it('包含人设、名字、时间背景与环境行（空环境/空名字省略）', () => {
    const prompt = buildWhisperInstruction(
      '你是小鲸鱼',
      '上海 晴',
      '小鲸鱼',
      new Date(2026, 0, 1, 10, 5),
    );
    expect(prompt).toContain('你是小鲸鱼');
    expect(prompt).toContain('你的名字是“小鲸鱼”');
    expect(prompt).toContain('现在是 2026年1月1日');
    expect(prompt).toContain('当下：上海 晴');
    const bare = buildWhisperInstruction('', '', '', new Date(2026, 0, 1, 10, 5));
    expect(bare).not.toContain('当下：');
    expect(bare).not.toContain('你的名字是');
  });
});

describe('usePetWhisper 触发链路', () => {
  it('LLM 成功时气泡入队模型正文并点播 events.whisper 动画', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    /** 动画记录 */
    const playAnimation = jest.fn();
    const options = makeOptions({
      onSay,
      playAnimation,
      chat: makeEngine(true, '今天也要慢慢写代码呀'),
    });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(false);
    });

    expect(onSay).toHaveBeenCalledWith('今天也要慢慢写代码呀');
    expect(playAnimation).toHaveBeenCalledTimes(1);
    // info 断言点播动画来自 events.whisper 演出池（池随资产扩容自适应，不硬编码名单）
    expect(DEFAULT_ANIMATIONS.events.whisper).toContain(playAnimation.mock.calls[0][0] as string);
  });

  it('LLM 失败不伪造台词：周期静默跳过', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    const options = makeOptions({ onSay, chat: makeEngine(false, '429 配额超限') });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(false);
    });

    expect(onSay).not.toHaveBeenCalled();
  });

  it('LLM 失败手动触发：气泡提示失败原因', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    const options = makeOptions({ onSay, chat: makeEngine(false) });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(true);
    });

    expect(onSay).toHaveBeenCalledTimes(1);
    expect(onSay.mock.calls[0][0] as string).toContain('碎碎念失败了');
  });

  it('manual=true 才念出；周期自动不念', async () => {
    /** 念出记录 */
    const announce = jest.fn();
    const options = makeOptions({ announce, chat: makeEngine(true, '碎碎念一句') });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(false);
    });
    expect(announce).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.triggerWhisper(true);
    });
    expect(announce).toHaveBeenCalledWith('碎碎念一句');
  });

  it('有表情包时随机抽一张配图：气泡带配图标记，念出只念正文', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    /** 念出记录 */
    const announce = jest.fn();
    /** LLM 替身（记录送给模型的输入） */
    const engine = makeEngine(true, '配图碎碎念');
    const options = makeOptions({
      onSay,
      announce,
      chat: engine,
      memes: [{ name: '开心', description: '开心地笑' }],
    });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(true);
    });

    // info 送给模型的输入带该图的名称与描述，便于让正文贴合情绪
    const prompt = (engine.send as jest.Mock).mock.calls[0][0] as string;
    expect(prompt).toContain('开心');
    expect(prompt).toContain('开心地笑');
    // info 气泡带配图标记（PetBubble 解析为贴纸图），念出只念正文
    expect(onSay).toHaveBeenCalledWith('配图碎碎念\n（配图：开心）');
    expect(announce).toHaveBeenCalledWith('配图碎碎念');
  });

  it('睡觉/锁占用时跳过本轮（手动静默）', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    /** 念出记录 */
    const announce = jest.fn();
    /** 锁占用判定（模拟第三方锁持锁） */
    const isLocked = jest.fn(() => true);
    const options = makeOptions({ onSay, announce, isLocked, chat: makeEngine(true, '不该出现') });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(true);
    });

    expect(isLocked).toHaveBeenCalled();
    expect(onSay).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('睡觉中（逐实例判定）跳过本轮', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    const options = makeOptions({
      onSay,
      chat: makeEngine(true, '睡中不该出现'),
      isSleeping: () => true,
    });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(false);
    });

    expect(onSay).not.toHaveBeenCalled();
  });

  it('enabled=false 时手动触发也静默', async () => {
    const onSay = jest.fn();
    const options = makeOptions({ onSay, enabled: false, chat: makeEngine(true, '不该出现') });
    const { result } = renderHook(() => usePetWhisper(options));

    await act(async () => {
      await result.current.triggerWhisper(true);
    });

    expect(onSay).not.toHaveBeenCalled();
  });

  it('专用触发事件与 whisper 菜单动作均可手动触发', async () => {
    /** 气泡记录 */
    const onSay = jest.fn();
    /** 念出记录 */
    const announce = jest.fn();
    const options = makeOptions({ onSay, announce, chat: makeEngine(true, '手动碎碎念') });
    renderHook(() => usePetWhisper(options));

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('pet-whisper:trigger', { detail: { petId: 'main' } }),
      );
    });
    expect(onSay).toHaveBeenCalledWith('手动碎碎念');
    expect(announce).toHaveBeenCalledTimes(1);

    // info 右键菜单「碎碎念」经 pet-menu:action 总线同样可手动触发
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('pet-menu:action', { detail: { action: 'whisper', petId: 'main' } }),
      );
    });
    expect(onSay).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('菜单动作属于其他实例时忽略', async () => {
    const onSay = jest.fn();
    const options = makeOptions({ onSay, chat: makeEngine(true, '别的实例') });
    renderHook(() => usePetWhisper(options));
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('pet-menu:action', { detail: { action: 'whisper', petId: 'other' } }),
      );
    });
    expect(onSay).not.toHaveBeenCalled();
  });
});
