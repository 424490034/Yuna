import {
  buildTaskErrorReport,
  mergeTaskLinks,
  resolveTaskErrorReport,
} from '../taskLinks';
import type { Aria2TaskErrorDiagnosis } from '../../../../../../../../shared/download/taskErrorDiagnosis';

/** 构造错误诊断 */
const createDiagnosis = (
  overrides: Partial<Aria2TaskErrorDiagnosis> = {},
): Aria2TaskErrorDiagnosis => ({
  category: 'auth',
  retryable: false,
  title: '认证失败',
  reason: '服务器拒绝了当前凭据',
  suggestion: '检查账号令牌或签名是否仍然有效',
  technicalDetail: 'HTTP 403 Forbidden',
  httpStatus: 403,
  aria2ErrorCode: 1,
  ...overrides,
});

describe('任务链接合并', () => {
  it('合并主链接、文件链接与磁力链接并去重', () => {
    const links = mergeTaskLinks({
      taskUris: ['https://example.com/a.zip', 'https://example.com/b.zip'],
      fileUris: ['https://example.com/b.zip', 'https://example.com/c.zip'],
      magnet: 'magnet:?xt=urn:btih:demo',
    });

    expect(links).toEqual([
      'https://example.com/a.zip',
      'https://example.com/b.zip',
      'https://example.com/c.zip',
      'magnet:?xt=urn:btih:demo',
    ]);
  });

  it('过滤空值与空白内容', () => {
    const links = mergeTaskLinks({
      taskUris: ['', '   ', null, undefined],
      fileUris: ['https://example.com/a.zip', ''],
      magnet: '   ',
    });

    expect(links).toEqual(['https://example.com/a.zip']);
  });

  it('全部为空时返回空列表', () => {
    expect(mergeTaskLinks({})).toEqual([]);
  });
});

describe('结构化错误报告', () => {
  it('包含任务名、分类、原因、建议、状态码与错误码', () => {
    const report = buildTaskErrorReport({
      name: 'demo.zip',
      errorCode: '1',
      errorMessage: 'HTTP 403 Forbidden',
      errorDiagnosis: createDiagnosis(),
    });

    expect(report).not.toBeNull();
    expect(report).toContain('demo.zip');
    expect(report).toContain('认证失败');
    expect(report).toContain('服务器拒绝了当前凭据');
    expect(report).toContain('检查账号令牌或签名是否仍然有效');
    expect(report).toContain('HTTP 403 Forbidden');
    expect(report).toContain('403');
  });

  it('缺少诊断结果时按错误码与原文补全', () => {
    const report = buildTaskErrorReport({
      name: 'demo.zip',
      errorCode: '6',
      errorMessage: 'connection reset by peer',
    });

    expect(report).not.toBeNull();
    expect(report).toContain('demo.zip');
    expect(report).toContain('connection reset by peer');
  });

  it('报告中的错误原文不泄露认证信息', () => {
    const report = buildTaskErrorReport({
      name: 'demo.zip',
      errorCode: '1',
      errorMessage:
        'HTTP 401 https://user:pass@example.com/file?token=secret-value',
      errorDiagnosis: createDiagnosis({ httpStatus: 401 }),
    });

    expect(report).not.toBeNull();
    expect(report).not.toContain('user:pass');
    expect(report).not.toContain('secret-value');
    expect(report).toContain('***');
  });

  it('无错误时返回空报告并给出提示', () => {
    expect(
      buildTaskErrorReport({ name: 'demo.zip', errorMessage: '' }),
    ).toBeNull();

    const resolved = resolveTaskErrorReport({ name: 'demo.zip' });
    expect(resolved.text).toBe('');
    expect(resolved.error.length).toBeGreaterThan(0);
  });
});
