import {
  clampPercent,
  createThrownFailureStatus,
  createUpdateFailureStatus,
  formatBytes,
  isAutoUpdateStatus,
  normalizeUpdateStatus,
  parseAutoUpdateStatus,
  resolveRpcError,
} from '../utils';

describe('系统更新状态解析', () => {
  it('解析可用版本与发布说明', () => {
    expect(
      parseAutoUpdateStatus({
        state: 'available',
        info: { version: '1.2.3', releaseNotes: '稳定性改进' },
      }),
    ).toEqual({
      state: 'available',
      info: { version: '1.2.3', releaseNotes: '稳定性改进' },
    });
  });

  it('版本信息缺失时转为可读错误', () => {
    expect(parseAutoUpdateStatus({ state: 'available', info: {} })).toEqual({
      state: 'error',
      message: '无法读取新版本信息',
    });
  });

  it('区分开发态不支持与已是最新版本', () => {
    expect(parseAutoUpdateStatus({ state: 'not-available' })).toEqual({
      state: 'not-available',
    });
    expect(
      parseAutoUpdateStatus({ state: 'not-available', reason: 'unsupported' }),
    ).toEqual({ state: 'not-available', reason: 'unsupported' });
  });

  it('限制下载进度并清洗非法数值', () => {
    expect(
      parseAutoUpdateStatus({
        state: 'downloading',
        progress: { percent: 140, total: -1, transferred: 'bad' },
      }),
    ).toEqual({
      state: 'downloading',
      progress: { percent: 100, bytesPerSecond: 0, total: 0, transferred: 0 },
    });
    expect(
      parseAutoUpdateStatus({
        state: 'paused',
        progress: { percent: 35, total: 200, transferred: 70, bytesPerSecond: 0 },
      }),
    ).toEqual({
      state: 'paused',
      progress: { percent: 35, bytesPerSecond: 0, total: 200, transferred: 70 },
    });
    expect(clampPercent(-3)).toBe(0);
  });

  it('不把未知负载当作合法状态', () => {
    expect(parseAutoUpdateStatus(null)).toBeNull();
    expect(parseAutoUpdateStatus({ state: 'removed' })).toBeNull();
    expect(isAutoUpdateStatus({ state: 'checking' })).toBe(true);
  });

  it('将开发态更新检查错误归一为不支持自动更新', () => {
    expect(
      normalizeUpdateStatus({
        state: 'error',
        message: 'Update check skipped (dev mode – app is not packaged)',
      }),
    ).toEqual({ state: 'not-available', reason: 'unsupported' });
    expect(
      normalizeUpdateStatus({ state: 'error', message: '网络不可用' }),
    ).toEqual({ state: 'error', message: '网络不可用' });
  });

  it('格式化下载大小并提取 RPC 错误', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(resolveRpcError({ ok: false, error: '下载失败' }, '兜底')).toBe(
      '下载失败',
    );
    expect(resolveRpcError({ ok: true }, '兜底')).toBe('兜底');
  });

  it('分别映射更新器不可用、RPC 错误与抛出的异常', () => {
    expect(createUpdateFailureStatus('updater-unavailable', '兜底')).toEqual({
      state: 'not-available',
      reason: 'unsupported',
    });
    expect(createUpdateFailureStatus('network-down', '兜底')).toEqual({
      state: 'error',
      message: 'network-down',
    });
    expect(createUpdateFailureStatus('update-not-ready', '兜底')).toEqual({
      state: 'error',
      message: '更新文件尚未就绪，请重新下载',
    });
    expect(createThrownFailureStatus(new Error('请求失败'), '兜底')).toEqual({
      state: 'error',
      message: '请求失败',
    });
    expect(createThrownFailureStatus(null, '兜底')).toEqual({
      state: 'error',
      message: '兜底',
    });
  });
});
