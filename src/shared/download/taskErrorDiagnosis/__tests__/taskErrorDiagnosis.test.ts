import {
  classifyAria2TaskError,
  extractHttpStatus,
  sanitizeErrorDetail,
} from '..';

describe('aria2 任务错误诊断', () => {
  it('按 aria2 退出码分类常见错误', () => {
    expect(
      classifyAria2TaskError({ errorCode: '2' }).category,
    ).toBe('timeout');
    expect(
      classifyAria2TaskError({ errorCode: '2' }).retryable,
    ).toBe(true);

    expect(
      classifyAria2TaskError({ errorCode: '3' }).category,
    ).toBe('not-found');
    expect(
      classifyAria2TaskError({ errorCode: '3' }).retryable,
    ).toBe(false);

    expect(
      classifyAria2TaskError({ errorCode: '24' }).category,
    ).toBe('auth');
    expect(
      classifyAria2TaskError({ errorCode: '24' }).retryable,
    ).toBe(false);

    expect(
      classifyAria2TaskError({ errorCode: '9' }).category,
    ).toBe('disk');
    expect(
      classifyAria2TaskError({ errorCode: '17' }).category,
    ).toBe('disk');

    expect(
      classifyAria2TaskError({ errorCode: '26' }).category,
    ).toBe('resource');
  });

  it('未完成任务退出码允许继续重试', () => {
    const diagnosis = classifyAria2TaskError({ errorCode: '7' });
    expect(diagnosis.category).toBe('cancelled');
    expect(diagnosis.retryable).toBe(true);
  });

  it('永久 HTTP 错误不重试', () => {
    for (const status of [401, 403]) {
      const diagnosis = classifyAria2TaskError({
        errorMessage: `The response status is not successful. status=${status}`,
      });
      expect(diagnosis.category).toBe('auth');
      expect(diagnosis.retryable).toBe(false);
      expect(diagnosis.httpStatus).toBe(status);
    }

    for (const status of [404, 410]) {
      const diagnosis = classifyAria2TaskError({
        errorMessage: `HTTP status ${status}`,
      });
      expect(diagnosis.category).toBe('not-found');
      expect(diagnosis.retryable).toBe(false);
    }
  });

  it('临时 HTTP 错误允许重试', () => {
    for (const status of [429, 500, 503]) {
      const diagnosis = classifyAria2TaskError({
        errorMessage: `status=${status}`,
      });
      expect(diagnosis.category).toBe('http');
      expect(diagnosis.retryable).toBe(true);
    }

    const timeout = classifyAria2TaskError({
      errorMessage: 'HTTP status 408',
    });
    expect(timeout.category).toBe('timeout');
    expect(timeout.retryable).toBe(true);
  });

  it('不可恢复的 HTTP 状态不重试', () => {
    for (const status of [301, 400, 416]) {
      const diagnosis = classifyAria2TaskError({
        errorMessage: `status=${status}`,
      });
      expect(diagnosis.category).toBe('http');
      expect(diagnosis.retryable).toBe(false);
    }
  });

  it('识别签名失效、磁盘与网络文案', () => {
    const signature = classifyAria2TaskError({
      errorMessage: 'invalid signature: token expired',
    });
    expect(signature.category).toBe('auth');
    expect(signature.retryable).toBe(false);

    const standaloneSignature = classifyAria2TaskError({
      errorMessage: 'invalid signature',
    });
    expect(standaloneSignature.category).toBe('auth');
    expect(standaloneSignature.retryable).toBe(false);

    const disk = classifyAria2TaskError({
      errorMessage: 'No space left on device',
    });
    expect(disk.category).toBe('disk');
    expect(disk.retryable).toBe(false);

    // 通用文件错误码不应掩盖明确的磁盘耗尽文案
    const diskWithFileCode = classifyAria2TaskError({
      errorCode: '16',
      errorMessage: 'Could not create new file: No space left on device',
    });
    expect(diskWithFileCode.category).toBe('disk');
    expect(diskWithFileCode.retryable).toBe(false);

    const network = classifyAria2TaskError({
      errorMessage: 'Connection reset by peer',
    });
    expect(network.category).toBe('network');
    expect(network.retryable).toBe(true);
  });

  it('证书错误归类为网络且不建议重试', () => {
    const diagnosis = classifyAria2TaskError({
      errorMessage: 'SSL certificate verify failed',
    });
    expect(diagnosis.category).toBe('network');
    expect(diagnosis.retryable).toBe(false);
    expect(diagnosis.suggestion).toContain('证书');
  });

  it('取消文案与未知错误兜底', () => {
    const cancelled = classifyAria2TaskError({
      errorMessage: 'Task was canceled by user',
    });
    expect(cancelled.category).toBe('cancelled');
    expect(cancelled.retryable).toBe(false);

    const unknown = classifyAria2TaskError({
      errorMessage: 'unexpected engine output',
    });
    expect(unknown.category).toBe('unknown');
    expect(unknown.retryable).toBe(true);
  });

  it('提取 HTTP 状态码', () => {
    expect(extractHttpStatus('status=404')).toBe(404);
    expect(extractHttpStatus('HTTP status 503')).toBe(503);
    expect(extractHttpStatus('response code: 429')).toBe(429);
    expect(extractHttpStatus('no status here')).toBeNull();
  });

  it('技术详情脱敏并截断', () => {
    const detail = sanitizeErrorDetail(
      'GET https://user:pass@example.com/file?token=abc&x=1#access_token=fragment-secret Bearer abcdefghijklmnop X-Api-Key: header-secret C:\\Users\\alice\\Downloads /home/bob/file',
    );
    expect(detail).not.toContain('user:pass');
    expect(detail).not.toContain('token=abc');
    expect(detail).not.toContain('fragment-secret');
    expect(detail).not.toContain('abcdefghijklmnop');
    expect(detail).not.toContain('header-secret');
    expect(detail).not.toContain('alice');
    expect(detail).not.toContain('bob');
    expect(detail).toContain('example.com');
  });

  it('超长技术详情被截断', () => {
    const detail = sanitizeErrorDetail('x'.repeat(500));
    expect(detail).toHaveLength(300);
  });

  it('空错误信息返回未知诊断', () => {
    const diagnosis = classifyAria2TaskError({
      errorCode: '0',
      errorMessage: '',
    });
    expect(diagnosis.category).toBe('unknown');
    expect(diagnosis.technicalDetail).toBe('');
    expect(diagnosis.httpStatus).toBeNull();
    expect(diagnosis.aria2ErrorCode).toBe(0);
  });
});
