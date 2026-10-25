/**
 * 记忆淘汰核心单测：低信度优先、同信度按时间淘汰
 */

import { planMemoryEviction, type MemoryEvictionCandidate } from './memoryEvictionCore';

/** 构造淘汰候选 */
function makeCandidate(
  filename: string,
  overrides: Partial<MemoryEvictionCandidate> = {},
): MemoryEvictionCandidate {
  return {
    filename,
    mtimeMs: 1000,
    trustTier: 'STATED',
    veracity: 'stated',
    ...overrides,
  };
}

describe('记忆淘汰策略', () => {
  it('未超上限不淘汰', () => {
    expect(planMemoryEviction([makeCandidate('a.md'), makeCandidate('b.md')], { limit: 2, now: 2000 })).toEqual([]);
  });

  it('优先淘汰超龄 IMPORTED 与 false 记忆', () => {
    const now = 40 * 24 * 60 * 60 * 1000;
    const evicted = planMemoryEviction(
      [
        makeCandidate('stated.md', { mtimeMs: 1000 }),
        makeCandidate('derived.md', { trustTier: 'DERIVED', veracity: 'inferred', mtimeMs: 2000 }),
        makeCandidate('imported.md', { trustTier: 'IMPORTED', veracity: 'imported', mtimeMs: 3000 }),
        makeCandidate('false.md', { trustTier: 'STATED', veracity: 'false', mtimeMs: 4000 }),
      ],
      { limit: 2, now },
    );
    expect(evicted.sort()).toEqual(['false.md', 'imported.md']);
  });

  it('同信度按最旧修改时间淘汰', () => {
    const evicted = planMemoryEviction(
      [
        makeCandidate('new.md', { mtimeMs: 3000 }),
        makeCandidate('old.md', { mtimeMs: 1000 }),
        makeCandidate('mid.md', { mtimeMs: 2000 }),
      ],
      { limit: 1, now: 4000 },
    );
    expect(evicted).toEqual(['old.md', 'mid.md']);
  });
});
