import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import {
  applyPreflightOverrides,
  buildLinkPlan,
  removeSubmittedLinkLines,
  summarizeLinkSubmission,
} from '../submission';

describe('buildLinkPlan', () => {
  it('每行生成独立请求，镜像地址只含当前行', () => {
    const lines = analyzeDownloadInput('https://a/f\ninvalid\nhttps://b/f');
    const plan = buildLinkPlan({
      lines,
      activeUris: new Set(),
      filename: 'out.bin',
      options: { dir: '/tmp', split: 5 },
    });
    expect(plan.requests).toHaveLength(2);
    expect(plan.requests.map((request) => request.uris)).toEqual([
      ['https://a/f'],
      ['https://b/f'],
    ]);
    expect(plan.requests[0].options).toEqual({ dir: '/tmp', split: '5' });
  });

  it('仅在单条链接时应用输出文件名', () => {
    const single = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f'),
      activeUris: new Set(),
      filename: 'out.bin',
      options: {},
    });
    expect(single.requests[0].outs).toEqual(['out.bin']);

    const multiple = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f\nhttps://b/f'),
      activeUris: new Set(),
      filename: 'out.bin',
      options: {},
    });
    expect(multiple.requests.every((request) => !request.outs)).toBe(true);
  });

  it('合并请求头与 Authorization', () => {
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f'),
      activeUris: new Set(),
      options: {
        headers: ['X-Token: abc'],
        authorization: 'Bearer token',
        userAgent: 'UA',
      },
    });
    expect(plan.requests[0].options).toEqual({
      'user-agent': 'UA',
      header: ['X-Token: abc', 'Authorization: Bearer token'],
    });
  });

  it('Cookie 字段转换为请求头且覆盖重复 Cookie 头', () => {
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f'),
      activeUris: new Set(),
      options: {
        headers: ['X-Token: abc', 'Cookie: old=1'],
        cookie: 'alpha=1; beta=2',
      },
    });
    expect(plan.requests[0].options).toEqual({
      header: ['X-Token: abc', 'Cookie: alpha=1; beta=2'],
    });
  });

  it('同一输入内的重复地址只生成一个请求', () => {
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f\nhttps://a/f\nhttps://b/f'),
      activeUris: new Set(),
      filename: 'out.bin',
      options: {},
    });
    expect(plan.requests.map((request) => request.url)).toEqual([
      'https://a/f',
      'https://b/f',
    ]);
    expect(plan.skippedDuplicates).toEqual(['https://a/f']);
  });

  it('去重后仅剩单条链接时仍应用输出文件名', () => {
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f\nhttps://a/f'),
      activeUris: new Set(),
      filename: 'out.bin',
      options: {},
    });
    expect(plan.requests).toHaveLength(1);
    expect(plan.requests[0].outs).toEqual(['out.bin']);
    expect(plan.skippedDuplicates).toEqual(['https://a/f']);
  });

  it('跳过队列中已存在的链接', () => {
    const plan = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f\nhttps://b/f'),
      activeUris: new Set(['https://a/f']),
      options: {},
    });
    expect(plan.requests.map((request) => request.url)).toEqual([
      'https://b/f',
    ]);
    expect(plan.skippedDuplicates).toEqual(['https://a/f']);
  });
});

describe('applyPreflightOverrides', () => {
  it('应用最终文件名与覆盖选项', () => {
    const requests = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f\nhttps://b/f'),
      activeUris: new Set(),
      options: {},
    }).requests;
    const next = applyPreflightOverrides(
      requests,
      new Map([
        ['https://a/f', { filename: 'renamed.bin' }],
        ['https://b/f', { filename: 'keep.bin', allowOverwrite: true }],
      ]),
    );

    expect(next[0].outs).toEqual(['renamed.bin']);
    expect(next[1].outs).toEqual(['keep.bin']);
    expect(next[1].options['allow-overwrite']).toBe('true');
    expect(next[1].options['auto-file-renaming']).toBe('false');
  });
});

describe('applyPreflightOverrides filename priority', () => {
  it('不覆盖用户显式文件名，除非强制冲突改名', () => {
    const requests = buildLinkPlan({
      lines: analyzeDownloadInput('https://a/f'),
      activeUris: new Set(),
      filename: 'user.bin',
      options: {},
    }).requests;

    const normal = applyPreflightOverrides(
      requests,
      new Map([['https://a/f', { filename: 'server.bin' }]]),
    );
    expect(normal[0].outs).toEqual(['user.bin']);

    const forced = applyPreflightOverrides(
      requests,
      new Map([
        ['https://a/f', { filename: 'server (1).bin', forceFilename: true }],
      ]),
    );
    expect(forced[0].outs).toEqual(['server (1).bin']);
  });
});

describe('summarizeLinkSubmission', () => {
  it('统计成功、失败与行号', () => {
    expect(
      summarizeLinkSubmission([
        { line: 0, url: 'https://a/f', ok: true, error: '' },
        { line: 2, url: 'https://b/f', ok: false, error: '网络错误' },
      ]),
    ).toEqual({
      succeeded: 1,
      failed: 1,
      firstError: '网络错误',
      succeededLines: [0],
      failedLines: [2],
    });
  });
});

describe('removeSubmittedLinkLines', () => {
  it('仅移除成功的行，保留失败行', () => {
    expect(removeSubmittedLinkLines('a\nb\nc', [1])).toBe('a\nc');
  });
});
