// info GitHub 工具层测试
// info 覆盖：各工具参数 → gh 命令参数映射、按行截断、执行结果包装、搜索输出格式化、未安装文案

import {
  appendRepoFlag,
  buildPrCheckArgs,
  buildPrDiffArgs,
  buildPrViewArgs,
  buildRepoViewArgs,
  buildRunWatchArgs,
  buildSearchArgs,
  formatSearchOutput,
  ghMissingMessage,
  toToolPayload,
  truncateByLines,
} from '../handlers';

describe('命令参数映射', () => {
  it('gh_pr_view：编号 + repo 标志 + json 字段', () => {
    const args = buildPrViewArgs({ repo: 'a/b', pr: 12 });
    expect(args).toEqual(['pr', 'view', '12', '--repo', 'a/b', '--json', expect.stringContaining('number,title,state')]);
  });

  it('gh_pr_diff：repo 缺省时不追加 --repo', () => {
    const args = buildPrDiffArgs({ pr: 7 });
    expect(args).toEqual(['pr', 'diff', '7', '--color', 'never']);
  });

  it('gh_pr_check：编号与 repo', () => {
    expect(buildPrCheckArgs({ repo: 'o/r', pr: 3 })).toEqual(['pr', 'checks', '3', '--repo', 'o/r']);
  });

  it('gh_run_watch：runId + repo', () => {
    expect(buildRunWatchArgs({ repo: 'o/r', runId: 99 })).toEqual(['run', 'view', '99', '--repo', 'o/r']);
  });

  it('gh_search：type=pr → search prs', () => {
    const args = buildSearchArgs({ query: 'fix bug', type: 'pr' });
    expect(args[0]).toBe('search');
    expect(args[1]).toBe('prs');
    expect(args[2]).toBe('fix bug');
  });

  it('gh_search：type=issue/repo 分发正确且默认 pr', () => {
    expect(buildSearchArgs({ query: 'q', type: 'issue' })[1]).toBe('issues');
    expect(buildSearchArgs({ query: 'q', type: 'repo' })[1]).toBe('repos');
    expect(buildSearchArgs({ query: 'q' })[1]).toBe('prs');
  });

  it('gh_repo_view：仓库必填', () => {
    const args = buildRepoViewArgs({ repo: 'a/b' });
    expect(args).toEqual(['repo', 'view', 'a/b', '--json', expect.stringContaining('nameWithOwner')]);
  });

  it('appendRepoFlag：空白 repo 不追加', () => {
    const args = ['pr', 'view', '1'];
    appendRepoFlag(args, '   ');
    expect(args).toEqual(['pr', 'view', '1']);
  });
});

describe('输出处理', () => {
  it('truncateByLines：超出行数截断并附提示', () => {
    const text = Array.from({ length: 10 }, (_, i) => `L${i + 1}`).join('\n');
    const cut = truncateByLines(text, 3);
    expect(cut.split('\n')[0]).toBe('L1');
    expect(cut).toContain('已截断');
  });

  it('truncateByLines：非法行数不截断', () => {
    expect(truncateByLines('a\nb', 0)).toBe('a\nb');
    expect(truncateByLines('a\nb', Number.NaN)).toBe('a\nb');
  });

  it('toToolPayload：成功透出 stdout，失败透出 stderr', () => {
    expect(toToolPayload({ code: 0, stdout: ' ok ', stderr: '' })).toEqual({ text: 'ok', isError: false });
    const fail = toToolPayload({ code: 1, stdout: '', stderr: 'boom\n' });
    expect(fail.isError).toBe(true);
    expect(fail.text).toContain('boom');
  });

  it('formatSearchOutput：PR 条目与仓库条目分别格式化', () => {
    const out = formatSearchOutput(
      JSON.stringify([
        { number: 5, title: 'T1', state: 'OPEN', url: 'u1', repository: { nameWithOwner: 'a/b' } },
        { fullName: 'c/d', description: 'D2', url: 'u2' },
      ]),
    );
    expect(out).toContain('a/b#5');
    expect(out).toContain('c/d');
    expect(out).toContain('u2');
  });

  it('formatSearchOutput：空结果与非法 JSON 兜底', () => {
    expect(formatSearchOutput('')).toBe('未找到匹配结果');
    expect(formatSearchOutput('[]')).toBe('未找到匹配结果');
    expect(formatSearchOutput('not-json')).toBe('not-json');
  });
});

describe('未安装文案', () => {
  it('包含安装引导与官网地址', () => {
    const msg = ghMissingMessage('');
    expect(msg).toContain('gh CLI');
    expect(msg).toContain('cli.github.com');
  });
});
