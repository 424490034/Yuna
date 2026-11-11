import {
  appendCompactModeReport,
  COMPACT_MODES,
  findCompactMode,
  parseCompactArgs,
} from '../compactModesCore';

describe('parseCompactArgs /compact 模式与 focus 解析', () => {
  it('无参数返回空对象', () => {
    expect(parseCompactArgs('')).toEqual({});
    expect(parseCompactArgs('   ')).toEqual({});
  });

  it('识别 soft / remote / snapcompact 模式', () => {
    expect(parseCompactArgs('soft')).toEqual({ mode: 'soft' });
    expect(parseCompactArgs('remote')).toEqual({ mode: 'remote' });
    expect(parseCompactArgs('snapcompact')).toEqual({ mode: 'snapcompact' });
  });

  it('模式后文本作为 focus 指令', () => {
    expect(parseCompactArgs('soft 保留工具调用')).toEqual({
      mode: 'soft',
      instructions: '保留工具调用',
    });
  });

  it('未命中模式时整体作为 focus 指令', () => {
    expect(parseCompactArgs('保留接口设计')).toEqual({
      instructions: '保留接口设计',
    });
  });

  it('snapcompact 拒绝 focus 指令', () => {
    const parsed = parseCompactArgs('snapcompact 保留工具调用');
    expect(parsed).toHaveProperty('error');
    if ('error' in parsed) {
      expect(parsed.error).toContain('不支持 focus');
    }
  });

  it('模式名大小写不敏感', () => {
    expect(parseCompactArgs('SOFT')).toEqual({ mode: 'soft' });
  });
});

describe('COMPACT_MODES 方法顺序', () => {
  it('soft 仅本地摘要', () => {
    expect(findCompactMode('soft')?.methodOrder).toEqual(['soft']);
  });

  it('remote 优先服务端压缩并回退本地摘要', () => {
    expect(findCompactMode('remote')?.methodOrder).toEqual(['remote', 'soft']);
  });

  it('snapcompact 仅图片帧归档', () => {
    expect(findCompactMode('snapcompact')?.methodOrder).toEqual(['snapcompact']);
  });

  it('模式清单不重复', () => {
    const names = COMPACT_MODES.map((mode) => mode.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('appendCompactModeReport 结果附带模式', () => {
  it('指定模式时在结果后附带模式名', () => {
    expect(appendCompactModeReport('压缩完成', 'soft')).toBe('压缩完成（模式：soft）');
  });

  it('未指定模式时保持原文', () => {
    expect(appendCompactModeReport('压缩完成')).toBe('压缩完成');
  });
});
