import { resolve as resolvePath } from 'node:path';

import {
  DEFAULT_EVAL_SETTINGS,
  EVAL_SETTINGS_BOUNDS,
} from '../evalSettingsCore';
import type { EvalSettingsErrorCode, EvalSettingsOverrides } from '../evalSettingsResolveCore';
import {
  EvalSettingsValidationError,
  resolveEvalSettings,
} from '../evalSettingsResolveCore';

// 断言解析抛出指定错误码
function expectResolveError(run: () => unknown, code: EvalSettingsErrorCode): void {
  try {
    run();
    throw new Error('预期抛出设置校验错误');
  } catch (error) {
    expect(error).toBeInstanceOf(EvalSettingsValidationError);
    expect((error as EvalSettingsValidationError).code).toBe(code);
  }
}

describe('evalSettingsResolveCore', () => {
  it('无输入时返回安全默认值', () => {
    expect(resolveEvalSettings()).toEqual(DEFAULT_EVAL_SETTINGS);
  });

  it('持久化非法值回落并钳制', () => {
    // 包含非法语言与非法的数值
    const settings = resolveEvalSettings({
      stored: { language: 'ruby', perCellTimeoutMs: 1, maxCells: 0, maxToolCalls: 'many' },
    });

    expect(settings.language).toBe('js');
    expect(settings.perCellTimeoutMs).toBe(EVAL_SETTINGS_BOUNDS.perCellTimeoutMs.min);
    expect(settings.maxCells).toBe(EVAL_SETTINGS_BOUNDS.maxCells.min);
    expect(settings.maxToolCalls).toBe(DEFAULT_EVAL_SETTINGS.maxToolCalls);
  });

  it('按 stored → injected → overrides 顺序合并', () => {
    // 三层叠加后的设置
    const settings = resolveEvalSettings({
      stored: {
        enabled: true,
        language: 'python',
        perCellTimeoutMs: 1000,
        maxCells: 10,
        outputLimits: { maxLines: 10 },
      },
      injected: { perCellTimeoutMs: 2000, outputLimits: { maxBytes: 4096 } },
      overrides: { perCellTimeoutMs: 3000, maxCells: 5 },
    });

    expect(settings.enabled).toBe(true);
    expect(settings.language).toBe('python');
    expect(settings.perCellTimeoutMs).toBe(3000);
    expect(settings.maxCells).toBe(5);
    expect(settings.outputLimits.maxLines).toBe(10);
    expect(settings.outputLimits.maxBytes).toBe(4096);
  });

  it('环境变量透传白名单按层合并', () => {
    // 分层的透传白名单
    const settings = resolveEvalSettings({
      stored: { envPassthrough: { names: ['ST_AGENT'] } },
      injected: { envPassthrough: { prefixes: ['ATRIUM_'] } },
    });

    expect(settings.envPassthrough).toEqual({
      names: ['ST_AGENT'],
      prefixes: ['ATRIUM_'],
    });
  });

  it('拒绝非字符串数组的透传白名单', () => {
    // 非法透传白名单覆盖
    const overrides = {
      envPassthrough: { names: 'ST_AGENT' },
    } as unknown as EvalSettingsOverrides;

    expectResolveError(() => resolveEvalSettings({ overrides }), 'invalid-setting');
  });

  it('拒绝未知语言覆盖', () => {
    expectResolveError(() => resolveEvalSettings({ overrides: { language: 'ruby' } }), 'unknown-language');
  });

  it('拒绝越界或非数字上限覆盖', () => {
    expectResolveError(
      () => resolveEvalSettings({ overrides: { maxCells: EVAL_SETTINGS_BOUNDS.maxCells.max + 1 } }),
      'invalid-limit',
    );
    expectResolveError(
      () => resolveEvalSettings({ overrides: { outputLimits: { maxLines: 0 } } }),
      'invalid-limit',
    );
    expectResolveError(
      () => resolveEvalSettings({ overrides: { perCellTimeoutMs: Number.NaN } }),
      'invalid-limit',
    );
  });

  it('拒绝未知设置项', () => {
    // 含未知键的覆盖对象
    const overrides = { maxCells: 1, bogus: true } as unknown as EvalSettingsOverrides;

    expectResolveError(() => resolveEvalSettings({ overrides }), 'unknown-setting');
  });

  it('拒绝遍历路径与空字节路径', () => {
    expectResolveError(
      () => resolveEvalSettings({ baseDir: process.cwd(), overrides: { allowedRoots: ['../escape'] } }),
      'unsafe-path',
    );
    expectResolveError(
      () => resolveEvalSettings({ baseDir: process.cwd(), overrides: { allowedRoots: ['bad\0root'] } }),
      'unsafe-path',
    );
  });

  it('安全相对路径解析为绝对路径', () => {
    // 当前工作目录
    const baseDir = process.cwd();
    // 解析后的允许根目录
    const settings = resolveEvalSettings({ baseDir, overrides: { allowedRoots: ['src'] } });

    expect(settings.allowedRoots).toEqual([resolvePath(baseDir, 'src')]);
  });

  it('以两点开头的子目录名不视为越界', () => {
    // 当前工作目录
    const baseDir = process.cwd();
    // 解析后的允许根目录（..hidden 是基准目录的子项）
    const settings = resolveEvalSettings({ baseDir, overrides: { allowedRoots: ['..hidden'] } });

    expect(settings.allowedRoots).toEqual([resolvePath(baseDir, '..hidden')]);
  });
});
