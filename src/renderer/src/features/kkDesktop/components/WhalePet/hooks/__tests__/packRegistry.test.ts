/**
 * packRegistry 单测：注册表刷新、pack 动画存在性检索、素材 URL 解析与内置回落。
 */

// info animations 模块含 import.meta.glob（ts-jest CJS 环境不支持），stub 隔离（既有测试同款）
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
  type PetPackView,
} from '../packRegistry';
import { DEFAULT_ANIMATIONS } from '../../consts/animationConfig';

/** 构造一个最小 pack 视图 */
function makePack(root: string, withIdle: boolean): PetPackView {
  return {
    root,
    animUrlBase: `/pet-asset/${root}`,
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

  it('resolveInstanceAnimUrl 清单不含该名或未登记时回落内置表', () => {
    syncPetPacks([makePack('gemini', true)]);
    // info 清单不含该名回落内置表（mock 返回 blob 地址）
    expect(resolveInstanceAnimUrl('gemini', '不存在的动画')).toBe('blob:mock-url');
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
