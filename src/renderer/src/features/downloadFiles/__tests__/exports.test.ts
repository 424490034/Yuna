import * as DownloadFiles from '../index';

describe('download center window exports', () => {
  it('仅导出页面组件，避免窗口组件被窗口注册表重复渲染', () => {
    expect(DownloadFiles).not.toHaveProperty('DownloadFilesWindow');
    expect(typeof DownloadFiles.DownloadFilesPage).toBe('function');
    expect(typeof DownloadFiles.DownloadAddTaskPage).toBe('function');
  });
});
