/**
 * Spotlight 查询意图测试：标签判定、空查询、多词与查询词去重。
 */

import { classifySpotlightIntent } from '../spotlightIntentCore';

describe('classifySpotlightIntent 意图标签', () => {
  it('空白查询判定为空意图且无查询词', () => {
    const intent = classifySpotlightIntent('   ');

    expect(intent.label).toBe('empty');
    expect(intent.tokens).toEqual([]);
    expect(intent.multiWord).toBe(false);
  });

  it('含路径分隔符判定为 path', () => {
    expect(classifySpotlightIntent('src/ide/spotlight').label).toBe('path');
    expect(classifySpotlightIntent('src\\ide\\spotlight').label).toBe('path');
  });

  it('带扩展名的文件名判定为 filename', () => {
    expect(classifySpotlightIntent('authService.ts').label).toBe('filename');
    expect(classifySpotlightIntent('README.md').label).toBe('filename');
  });

  it('单个裸词按文件名片段处理', () => {
    expect(classifySpotlightIntent('auth').label).toBe('filename');
  });

  it('标识符风格判定为 symbol', () => {
    expect(classifySpotlightIntent('SpotlightRankCore').label).toBe('symbol');
    expect(classifySpotlightIntent('spotlight_rank').label).toBe('symbol');
    expect(classifySpotlightIntent('$scope').label).toBe('symbol');
  });

  it('多词查询判定为 content', () => {
    const intent = classifySpotlightIntent('rank spotlight results');

    expect(intent.label).toBe('content');
    expect(intent.multiWord).toBe(true);
    expect(intent.tokens).toEqual(['rank', 'spotlight', 'results']);
  });

  it('重复查询词按首次出现去重', () => {
    const intent = classifySpotlightIntent('auth AUTH Auth');

    expect(intent.tokens).toEqual(['auth']);
    expect(intent.multiWord).toBe(false);
  });
});
