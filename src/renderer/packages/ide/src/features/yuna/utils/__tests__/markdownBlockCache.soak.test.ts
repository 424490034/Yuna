/**
 * Markdown 渲染块缓存长时 soak：增量推进、命中复用与 LRU 有界。
 */

import { createElement } from 'react';
import { describe, expect, it } from '@jest/globals';
import {
  MARKDOWN_BLOCK_CACHE_LIMIT,
  advanceMarkdownBlocks,
  clearMarkdownBlockCache,
  createMarkdownBlocksState,
  getMarkdownBlockCacheSize,
  getMarkdownBlocks,
  resolveMarkdownFrame,
} from '../../../../../../agent-chat/src/utils/markdownBlockCache';
import { RenderSoakStageTracker, readSoakRounds } from './helpers/soakEnv';

describe('markdownBlockCache 长时 soak', () => {
  it('多轮增量推进与缓存命中后保持有界', () => {
    const rounds = readSoakRounds(4);
    const tracker = new RenderSoakStageTracker('markdown-blocks');
    clearMarkdownBlockCache();

    try {
      let state = createMarkdownBlocksState();
      let source = '';
      for (let index = 0; index < rounds; index += 1) {
        tracker.mark(`round-${index + 1}`);
        source += `段落 ${index}\n\n`;
        state = advanceMarkdownBlocks(state, source);
        const blocks = getMarkdownBlocks(state);

        // info 结构有界：稳定块与摘要一一对应，未闭合尾部不随历史无限增长
        expect(blocks.stableHashes).toHaveLength(blocks.stableBlocks.length);
        expect(blocks.stableBlocks.length).toBeLessThanOrEqual(index + 1);
        expect(blocks.liveTail.length).toBeLessThanOrEqual(32);
      }

      tracker.mark('cache-hit');
      let renders = 0;
      const cachedArgs = {
        source: '固定渲染块',
        colorScheme: 'dark',
        render: () => {
          renders += 1;
          return createElement('span', null, '固定渲染块');
        },
      };
      const first = resolveMarkdownFrame(cachedArgs);
      const second = resolveMarkdownFrame(cachedArgs);
      expect(second).toBe(first);
      expect(renders).toBe(1);
      expect(getMarkdownBlockCacheSize()).toBe(1);

      tracker.mark('cache-lru');
      for (let index = 0; index < MARKDOWN_BLOCK_CACHE_LIMIT + 50; index += 1) {
        const text = `唯一块 ${index}`;
        resolveMarkdownFrame({
          source: text,
          colorScheme: 'dark',
          render: () => createElement('span', null, text),
        });
      }
      expect(getMarkdownBlockCacheSize()).toBe(MARKDOWN_BLOCK_CACHE_LIMIT);

      // info 达到上限后新块仍可命中，旧块按 LRU 淘汰
      const tailText = '末位块';
      const tailFirst = resolveMarkdownFrame({
        source: tailText,
        colorScheme: 'dark',
        render: () => createElement('span', null, tailText),
      });
      const tailSecond = resolveMarkdownFrame({
        source: tailText,
        colorScheme: 'dark',
        render: () => createElement('span', null, tailText),
      });
      expect(tailSecond).toBe(tailFirst);
      expect(getMarkdownBlockCacheSize()).toBe(MARKDOWN_BLOCK_CACHE_LIMIT);
    } catch (error) {
      throw tracker.wrap(error);
    } finally {
      clearMarkdownBlockCache();
    }
  });
});
