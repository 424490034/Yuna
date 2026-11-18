import { analyzeDownloadInput } from '../../../../../../../shared/lib/download-source-input';
import {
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
