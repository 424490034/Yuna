/**
 * packRegistry 单测：注册表刷新、pack 动画存在性检索、素材 URL 解析与内置回落。
 */

// info animations 模块含 import.meta.glob（ts-jest CJS 环境不支持），stub 隔离（既有测试相同）
jest.mock('../../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => 'blob:mock-url'),
  shouldMirror: jest.fn(() => false),
}));

import {
  syncPetPacks,
  lookupPetPack,
  listPetPackRoots,
  packAnimExists,
  resolveInstanceAnimUrl,
  resolveInstanceAnimations,
  resolvePackPersonaPrompt,
  resolvePackSleepPhrases,
  resolvePackWorkStatusTexts,
  resolvePackMemes,
  resolvePackMemeUrl,
  resolveMemeManifest,
  resolveMemeImageUrl,
  type PetPackView,
} from '../packRegistry';
import { DEFAULT_ANIMATIONS } from '../../consts/animationConfig';

/** 构造一个最小 pack 视图 */
function makePack(root: string, withIdle: boolean): PetPackView {
  return {
    root,
    animUrlBase: `/pet-asset/${root}`,
    memeUrlBase: `/pet-meme/${root}`,
    config: {
      idle: withIdle ? ['招手'] : [],
      turn: [],
      drag: [],
      clicks: [],
      moves: { default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 }, actions: [] },
      categories: [{ key: 'work', items: ['敲键盘'] }],
      events: { balance: [], whisper: [], workStatus: [['打字'], ['发呆']] },
      sleep: [{ start: ['入睡'], loop: ['熟睡'], end: ['醒来'] }],
    },
  };
}

describe('packRegistry 注册表与 URL 解析', () => {
  it('sync 后按 root 查 pack 并列出全部 root', () => {
    syncPetPacks([makePack('gemini', true), makePack('kimi', false)]);
    expect(lookupPetPack('gemini')?.animUrlBase).toBe('/pet-asset/gemini');
    expect(listPetPackRoots().sort()).toEqual(['gemini', 'kimi']);
  });

  it('未登记 root 查询返回 null', () => {
    syncPetPacks([makePack('gemini', true)]);
    expect(lookupPetPack('main')).toBeNull();
  });

  it('undefined 负载整表清空', () => {
    syncPetPacks([makePack('gemini', true)]);
    syncPetPacks(undefined);
    expect(listPetPackRoots()).toEqual([]);
  });

  it('packAnimExists 检索全量池（顶层/分类/事件/睡觉）', () => {
    /** gemini 配置 */
    const config = makePack('gemini', true).config;
    expect(packAnimExists(config, '招手')).toBe(true);
    expect(packAnimExists(config, '敲键盘')).toBe(true);
    expect(packAnimExists(config, '打字')).toBe(true);
    expect(packAnimExists(config, '熟睡')).toBe(true);
    expect(packAnimExists(config, '不存在的动画')).toBe(false);
  });

  it('resolveInstanceAnimUrl pack 实例拼 /pet-asset 地址并编码动画名', () => {
    syncPetPacks([makePack('gemini', true)]);
    expect(resolveInstanceAnimUrl('gemini', '招手')).toBe('/pet-asset/gemini/%E6%8B%9B%E6%89%8B.webm');
  });

  it('resolveInstanceAnimUrl 已登记 pack 缺该名返回 null，未登记 root 才回落内置表', () => {
    syncPetPacks([makePack('gemini', true)]);
    // info 已登记包缺该名时保持当前画面，禁止借用内置皮肤造成初始皮回退
    expect(resolveInstanceAnimUrl('gemini', '不存在的动画')).toBeNull();
    // info 未登记 root 全部走内置表
    expect(resolveInstanceAnimUrl('main', '不存在的动画')).toBe('blob:mock-url');
  });

  it('resolveInstanceAnimations pack 实例返回包配置，未登记返回传入清单', () => {
    /** gemini 视图 */
    const pack = makePack('gemini', true);
    syncPetPacks([pack]);
    expect(resolveInstanceAnimations('gemini', DEFAULT_ANIMATIONS)).toBe(pack.config);
    expect(resolveInstanceAnimations('main', DEFAULT_ANIMATIONS)).toBe(DEFAULT_ANIMATIONS);
  });
});

describe('packRegistry 人设与贴纸取用', () => {
  /** 带人设/贴纸的 pack 视图（人设与贴纸挂在 config 内，与主进程扫描产物同构） */
  const personaPack: PetPackView = {
    ...makePack('sister', true),
    config: {
      ...makePack('sister', true).config,
      persona: {
        whisperPrompt: '  你是傲娇的助手  ',
        sleepStartTexts: ['困了', '', 123],
        sleepEndTexts: ['醒啦'],
        sleepRefuseTexts: ['别吵'],
        workStatusTexts: [['刚开工'], [], ['埋头苦干', '再撑一会儿']],
      },
      memes: { 元气问候: '打招呼 元气', 委屈叹气: '失败 沮丧', 空描述: 42 },
    },
  };

  beforeEach(() => {
    syncPetPacks([personaPack]);
  });

  it('resolvePackPersonaPrompt 返回裁剪后人设提示词', () => {
    expect(resolvePackPersonaPrompt('sister')).toBe('你是傲娇的助手');
    expect(resolvePackPersonaPrompt('main')).toBe('');
  });

  it('resolvePackSleepPhrases 映射入睡/醒来/拒绝三段并剔除非法条目', () => {
    expect(resolvePackSleepPhrases('sister')).toEqual({
      sleepEnter: ['困了'],
      sleepWake: ['醒啦'],
      disturbed: ['别吵'],
    });
    expect(resolvePackSleepPhrases('main')).toBeNull();
  });

  it('resolvePackWorkStatusTexts 剔除空档并保留各档多词条', () => {
    expect(resolvePackWorkStatusTexts('sister')).toEqual([['刚开工'], ['埋头苦干', '再撑一会儿']]);
    expect(resolvePackWorkStatusTexts('main')).toEqual([]);
  });

  it('resolvePackMemes 仅保留字符串描述条目', () => {
    expect(resolvePackMemes('sister')).toEqual({ 元气问候: '打招呼 元气', 委屈叹气: '失败 沮丧' });
    expect(resolvePackMemes('main')).toEqual({});
  });

  it('resolvePackMemeUrl 命中清单给 /pet-meme 地址，未收录返回 null', () => {
    expect(resolvePackMemeUrl('sister', '元气问候')).toBe(
      '/pet-meme/sister/%E5%85%83%E6%B0%94%E9%97%AE%E5%80%99.png',
    );
    // info 清单未收录的贴纸不拼地址（避免渲染 404 空图）
    expect(resolvePackMemeUrl('sister', '不存在的贴纸')).toBeNull();
    expect(resolvePackMemeUrl('main', '元气问候')).toBeNull();
  });

  it('显式传入快照 packs 时按该列表取（免依赖模块注册表时序）', () => {
    // info 模拟快照已到但注册表尚未同步的场景：显式列表优先
    syncPetPacks(undefined);
    expect(resolvePackPersonaPrompt('sister', [personaPack])).toBe('你是傲娇的助手');
    expect(resolvePackMemes('sister', [personaPack])).toEqual({
      元气问候: '打招呼 元气',
      委屈叹气: '失败 沮丧',
    });
  });
});

describe('内置表情清单与图片 URL 兜底', () => {
  /** 带 memes 的 pack 视图 */
  const memePack: PetPackView = {
    ...makePack('sister', true),
    config: { ...makePack('sister', true).config, memes: { 元气问候: '打招呼' } },
  };

  it('pack 无 memes 时回落到内置 27 张清单', () => {
    const manifest = resolveMemeManifest(undefined);
    expect(manifest.entries).toHaveLength(27);
    expect(manifest.entries.some((entry) => entry.name === 'Ciallo')).toBe(true);
  });

  it('pack 有 memes 时优先用 pack 清单', () => {
    expect(resolveMemeManifest({ 元气问候: '打招呼' }).entries).toEqual([
      { name: '元气问候', description: '打招呼' },
    ]);
  });

  it('图片 URL 包内优先，未收录回落内置 main 贴纸', () => {
    syncPetPacks([memePack]);
    expect(resolveMemeImageUrl('sister', '元气问候')).toBe(
      '/pet-meme/sister/%E5%85%83%E6%B0%94%E9%97%AE%E5%80%99.png',
    );
    expect(resolveMemeImageUrl('main', 'Ciallo')).toBe(
      `/pet-meme/main/${encodeURIComponent('Ciallo')}.png`,
    );
    expect(resolveMemeImageUrl('main', '不存在的贴纸')).toBeNull();
  });
});
