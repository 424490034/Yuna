// info minimizerPlan 单测：命令结构安全判定（管道/复合/链/解析失败）

import { analyzeCommand, chainSegments, type CommandPlan } from '../minimizer/plan';

/** 断言为链并返回段 */
function chainOf(plan: CommandPlan): NonNullable<ReturnType<typeof chainSegments>> {
  const segments = chainSegments(plan);
  expect(segments).not.toBeNull();
  return segments as NonNullable<ReturnType<typeof chainSegments>>;
}

/** 断言不是链 */
function assertNotChain(command: string): void {
  expect(chainSegments(analyzeCommand(command))).toBeNull();
}

describe('analyzeCommand（结构判定）', () => {
  it('单一简单命令归为 single 并识别程序名', () => {
    expect(analyzeCommand('git status')).toEqual({ kind: 'single', program: 'git' });
    expect(analyzeCommand('/usr/bin/git status')).toEqual({ kind: 'single', program: 'git' });
    expect(analyzeCommand('git.exe status')).toEqual({ kind: 'single', program: 'git' });
  });

  it('含管道一律为 piped（下游可能在解析输出）', () => {
    expect(analyzeCommand('git status | cat')).toEqual({ kind: 'piped' });
    expect(analyzeCommand('ls | head -3')).toEqual({ kind: 'piped' });
  });

  it('安全 && / ; 链可分段，段属性正确', () => {
    const segments = chainOf(analyzeCommand('git diff --stat && git diff --name-only'));
    expect(segments.map((segment) => segment.program)).toEqual(['git', 'git']);
    expect(segments.map((segment) => segment.runIfPreviousSucceeded)).toEqual([false, true]);
    expect(segments[0].suppressErrexit).toBe(true);

    const mixed = chainOf(analyzeCommand('FOO=1 git status ; bun test'));
    expect(mixed.map((segment) => segment.program)).toEqual(['git', 'bun']);
    expect(mixed[1].runIfPreviousSucceeded).toBe(false);
  });

  it('链内管道段仍可分段（以首段程序标识）', () => {
    const segments = chainOf(analyzeCommand('ls -lh *.txt | head -5 && git status --short'));
    expect(segments.map((segment) => segment.program)).toEqual(['ls', 'git']);
  });

  it('|| / 后台 & / 子 shell / 花括号块 / 函数 / [[ ]] 归为 compound', () => {
    for (const command of [
      'foo || bar',
      'sleep 1 &',
      '(cd foo && make)',
      '{ echo hi; }',
      'f() { echo hi; }',
      '[[ -f foo ]]',
    ]) {
      expect(analyzeCommand(command)).toEqual({ kind: 'compound' });
    }
  });

  it('命令替换 / 进程替换 / here-doc / 取反 的链不放行', () => {
    for (const command of [
      'echo $(pwd) ; git status',
      'echo `pwd` ; git status',
      'cat <(printf hi) ; git status',
      'git status > >(cat) ; bun test',
      '! git status ; bun test',
      "cat <<'EOF'\nbody\nEOF\necho done",
    ]) {
      assertNotChain(command);
      expect(analyzeCommand(command)).toEqual({ kind: 'compound' });
    }
  });

  it('空命令与语法错误形态归为 unsupported', () => {
    expect(analyzeCommand('')).toEqual({ kind: 'unsupported' });
    expect(analyzeCommand('   ')).toEqual({ kind: 'unsupported' });
    expect(analyzeCommand('a && && b')).toEqual({ kind: 'unsupported' });
    expect(analyzeCommand(';')).toEqual({ kind: 'unsupported' });
  });

  it('引号内的分隔符不参与判定', () => {
    expect(analyzeCommand('echo "a && b"')).toEqual({ kind: 'single', program: 'echo' });
    expect(analyzeCommand("echo 'x ; y'")).toEqual({ kind: 'single', program: 'echo' });
  });

  it('链段程序名跳过环境赋值前缀', () => {
    const segments = chainOf(analyzeCommand('FOO="a b" git status ; echo done'));
    expect(segments.map((segment) => segment.program)).toEqual(['git', 'echo']);
  });
});
