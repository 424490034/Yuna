// info shell 输出最小化器单测：文本算子 / 策略分派 / 阈值与 artifact 回填

import {
  applyMinimizer,
  DEFAULT_MINIMIZER_CONFIG,
  MIN_MINIMIZE_CHARS,
  minimizeWithArtifact,
  modeFor,
  shouldMinimize,
  type MinimizerConfig,
} from '../minimizer/engine';
import { applyFilter, resolveStrategy, supportsFilter } from '../minimizer/filters';
import {
  dedupConsecutiveLines,
  groupByFile,
  headTailCap,
  headTailLines,
  reduced,
  stripAnsi,
  truncateLine,
} from '../minimizer/primitives';

/** 开启最小化的测试配置 */
const ENABLED: MinimizerConfig = { ...DEFAULT_MINIMIZER_CONFIG, enabled: true };

/** 构造超过阈值的 git status 输出 */
function longGitStatus(): string {
  const lines = Array.from({ length: 300 }, (_, i) => ` M src/file${i}.ts`);
  return `${lines.join('\n')}\n`;
}

describe('minimizerPrimitives（文本算子）', () => {
  it('剥离 ANSI CSI 序列并保留其余字节', () => {
    expect(stripAnsi('\u001b[31mred\u001b[0m')).toBe('red');
    expect(stripAnsi('a\r\nb')).toBe('a\r\nb');
  });

  it('折叠连续重复行', () => {
    expect(dedupConsecutiveLines('a\na\nb\n')).toBe('a (×2)\nb\n');
  });

  it('首尾保留并标记省略行数', () => {
    expect(headTailLines('1\n2\n3\n4\n5\n', 2, 1)).toBe('1\n2\n[…2ln elided…]\n5\n');
  });

  it('具名封顶不超过上限行数，且扣减不为零', () => {
    const input = Array.from({ length: 100 }, (_, i) => `${i}`).join('\n');
    expect(headTailCap(input, 'list').split('\n').length).toBeLessThanOrEqual(81);
    expect(reduced(1, 10)).toBe(1);
    expect(reduced(0, 10)).toBe(0);
  });

  it('除错输出按文件归组', () => {
    expect(groupByFile('src/a.ts:1:2 error one\nsrc/a.ts:2:3 error two\n', 10)).toBe(
      'src/a.ts:\n  1:2 error one\n  2:3 error two\n',
    );
  });

  it('单行按码元截断并附被丢弃计数', () => {
    expect(truncateLine('abcdefghij', 4)).toBe('abcd…[+6]');
    expect(truncateLine('abc', 10)).toBe('abc');
    expect(truncateLine('abc', 0)).toBe('');
  });
});

describe('minimizerFilters（策略分派）', () => {
  it('覆盖 30+ 常用命令', () => {
    const programs = [
      'ls', 'tree', 'find', 'grep', 'rg', 'wc', 'cat', 'stat', 'du', 'df', 'jq',
      'jest', 'vitest', 'playwright', 'pytest', 'rspec',
      'tsc', 'eslint', 'biome', 'oxlint', 'mypy', 'ruff', 'shellcheck',
      'git', 'npm', 'pnpm', 'yarn', 'pip', 'brew', 'bundle', 'uv',
      'cargo', 'make', 'cmake', 'gradle', 'mvn', 'dotnet', 'go',
      'docker', 'kubectl', 'helm', 'aws', 'curl', 'wget', 'gh', 'next', 'xxd',
    ];
    expect(programs.length).toBeGreaterThanOrEqual(30);
    for (const program of programs) {
      expect(supportsFilter(program)).toBe(true);
    }
    expect(supportsFilter('not-a-known-program')).toBe(false);
  });

  it('包装器与 run script 形态可再分派', () => {
    expect(resolveStrategy('npx', 'eslint', 'npx eslint src')).toBe('lint');
    expect(resolveStrategy('npm', 'run', 'npm run test:unit')).toBe('tests');
    expect(resolveStrategy('npm', 'run', 'npm run lint:fix')).toBe('lint');
    expect(resolveStrategy('cargo', 'test', 'cargo test')).toBe('tests');
  });

  it('test 输出保留失败行并封顶', () => {
    const failures = Array.from({ length: 120 }, (_, i) => `FAIL src/spec${i}.ts`).join('\n');
    const passing = Array.from({ length: 200 }, (_, i) => `PASS src/ok${i}.ts`).join('\n');
    const out = applyFilter({ program: 'jest', command: 'jest' }, `${passing}\n${failures}\n`, 1);
    expect(out.changed).toBe(true);
    expect(out.text).toContain('FAIL src/spec0.ts');
    expect(out.text).not.toContain('PASS src/ok0.ts');
  });
});

describe('minimizerEngine（模式与阈值）', () => {
  it('modeFor：单命令有过滤走 wholeCommand；管道不走', () => {
    expect(modeFor('git status', ENABLED)).toBe('wholeCommand');
    expect(modeFor('git status | cat', ENABLED)).toBe('none');
    expect(modeFor('mycmd --x', ENABLED)).toBe('none');
  });

  it('modeFor：安全链在 enabled 下走 segmentedChain，fd 改写链不走', () => {
    expect(modeFor('git diff ; printf done', ENABLED)).toBe('segmentedChain');
    expect(modeFor('echo exec ; printf done', ENABLED)).toBe('segmentedChain');
    expect(modeFor('exec >out ; echo hi', ENABLED)).toBe('none');
    expect(modeFor('alias cat=x ; cat file', ENABLED)).toBe('none');
    expect(modeFor('git diff ; printf done', DEFAULT_MINIMIZER_CONFIG)).toBe('none');
    expect(shouldMinimize('npm test', ENABLED)).toBe(true);
  });

  it('低于阈值与超体积均原样透传', () => {
    const small = applyMinimizer('git status', 'M x\n', 0, ENABLED);
    expect(small.filter).toBe('below-threshold');
    expect(small.changed).toBe(false);

    const huge = applyMinimizer('git status', 'x'.repeat(MIN_MINIMIZE_CHARS + 1), 0, {
      ...ENABLED,
      maxCaptureBytes: 100,
    });
    expect(huge.filter).toBe('too-large');
  });

  it('结构不安全的命令按原因透传', () => {
    const long = longGitStatus();
    expect(applyMinimizer('git status | cat', long, 0, ENABLED).filter).toBe('piped');
    expect(applyMinimizer('git diff ; printf done', long, 0, ENABLED).filter).toBe('compound');
    expect(applyMinimizer('foo || bar', long, 0, ENABLED).filter).toBe('compound');
    expect(applyMinimizer('', long, 0, ENABLED).filter).toBe('parse-error');
    expect(applyMinimizer('mycmd --x', long, 0, ENABLED).filter).toBe('unknown');
  });

  it('单命令过滤改写并携带原文（artifact 数据源）', () => {
    const output = longGitStatus();
    const out = applyMinimizer('git status', output, 0, ENABLED);
    expect(out.changed).toBe(true);
    expect(out.filter).toBe('git');
    expect(out.text.length).toBeLessThan(output.length);
    expect(out.originalText).toBe(output);
  });

  it('kill-switch 命中程序不做过滤', () => {
    const out = applyMinimizer('git status', longGitStatus(), 0, {
      ...ENABLED,
      disabledPrograms: ['git'],
    });
    expect(modeFor('git status', { ...ENABLED, disabledPrograms: ['git'] })).toBe('none');
    expect(out.filter).toBe('unknown');
  });

  it('minimizeWithArtifact 落 artifact 并回填指针', () => {
    const out = minimizeWithArtifact('git status', longGitStatus(), 0, ENABLED, () => 'art-7');
    expect(out.artifactId).toBe('art-7');
    expect(out.text).toContain('artifact://art-7');
  });
});
