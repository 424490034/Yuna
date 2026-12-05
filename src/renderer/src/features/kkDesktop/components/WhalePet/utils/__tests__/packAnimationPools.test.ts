/**
 * packAnimationPools 单测：包清单优先，缺项回落内置池。
 */
import { DEFAULT_ANIMATIONS, type PetAnimations } from '../../consts/animationConfig';
import {
  selectClickPool,
  selectDragAnimation,
  selectIdleTheaterPool,
  selectWhisperPool,
} from '../packAnimationPools';

/** 构造最小包动画清单 */
const makePack = (overrides: Partial<PetAnimations>): PetAnimations => ({
  idle: [],
  turn: [],
  drag: [],
  clicks: [],
  moves: { default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 }, actions: [] },
  categories: [],
  events: { balance: [], whisper: [], workStatus: [] },
  ...overrides,
});

describe('packAnimationPools', () => {
  it('包内待机池优先且排除待机基底', () => {
    const pool = selectIdleTheaterPool(makePack({ idle: ['待机呼吸休闲', '包内小剧场'] }));
    expect(pool).toEqual(['包内小剧场']);
  });

  it('包内待机池为空时回落内置小剧场池', () => {
    expect(selectIdleTheaterPool(makePack({}))).toEqual(
      DEFAULT_ANIMATIONS.idle.filter((name) => name !== '待机呼吸休闲'),
    );
  });

  it('点击/拖拽/碎碎念按包清单选择', () => {
    const pack = makePack({
      drag: ['包内拖拽'],
      clicks: ['包内点击'],
      events: { balance: [], whisper: ['包内碎碎念'], workStatus: [] },
    });
    expect(selectClickPool(pack)).toEqual(['包内点击']);
    expect(selectDragAnimation(pack)).toBe('包内拖拽');
    expect(selectWhisperPool(pack)).toEqual(['包内碎碎念']);
  });

  it('包缺项时回落内置池', () => {
    expect(selectClickPool(makePack({}))).toEqual(DEFAULT_ANIMATIONS.clicks);
    expect(selectDragAnimation(makePack({}))).toBe(DEFAULT_ANIMATIONS.drag[0]);
    expect(selectWhisperPool(makePack({}))).toEqual(DEFAULT_ANIMATIONS.events.whisper);
  });
});
