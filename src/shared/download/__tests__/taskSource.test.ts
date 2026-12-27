// info 下载任务来源映射测试

import {
  DOWNLOAD_TASK_SOURCE_IDS,
  downloadTaskSourceGroup,
  isDownloadTaskSourceId,
} from '../taskSource';

describe('downloadTaskSource', () => {
  it('登记应用更新来源并映射到独立徽标分组', () => {
    expect(DOWNLOAD_TASK_SOURCE_IDS).toContain('app.update');
    expect(isDownloadTaskSourceId('app.update')).toBe(true);
    expect(downloadTaskSourceGroup('app.update')).toBe('app-update');
  });

  it('保持既有来源分组行为', () => {
    expect(downloadTaskSourceGroup('ide.filee.engine')).toBe('filee');
    expect(downloadTaskSourceGroup('ide.local-model.ocr')).toBe('local-model');
    expect(downloadTaskSourceGroup('ide.gptsovits.engine')).toBe('gptsovits');
    expect(downloadTaskSourceGroup('ide.pet-pack.market')).toBe('pet-pack');
  });
});
