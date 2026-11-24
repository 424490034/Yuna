import { createSubmitReceiptStore } from '../submitReceiptStore';

/** aria2 历史库替身 */
const aria2Store = {
  getSubmitReceipt: jest.fn(),
  upsertSubmitReceipt: jest.fn(),
  isSubmitReceiptActive: jest.fn(),
};

/** 媒体下载器替身 */
const mediaDownloader = {
  get: jest.fn(),
};

jest.mock('../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => aria2Store,
}));

jest.mock('../mediaDownload', () => ({
  getSharedMediaDownloader: () => mediaDownloader,
}));

describe('提交幂等回执有效性', () => {
  beforeEach(() => {
    aria2Store.getSubmitReceipt.mockReset();
    aria2Store.upsertSubmitReceipt.mockReset();
    aria2Store.isSubmitReceiptActive.mockReset();
    mediaDownloader.get.mockReset();
  });

  // 媒体下载中的任务视为有效
  it('媒体任务下载中保持回执有效', () => {
    mediaDownloader.get.mockReturnValue({ id: 'media-1', status: 'downloading' });
    expect(createSubmitReceiptStore().isActive('media-1')).toBe(true);
  });

  // 媒体任务被取消后回执失效，允许重新下载
  it('媒体任务取消后回执失效', () => {
    mediaDownloader.get.mockReturnValue({ id: 'media-1', status: 'cancelled' });
    aria2Store.isSubmitReceiptActive.mockReturnValue(false);
    expect(createSubmitReceiptStore().isActive('media-1')).toBe(false);
  });

  // 无媒体任务时回落到 aria2 历史判定
  it('无媒体任务时回落到 aria2 判定', () => {
    mediaDownloader.get.mockReturnValue(undefined);
    aria2Store.isSubmitReceiptActive.mockReturnValue(true);
    expect(createSubmitReceiptStore().isActive('gid-1')).toBe(true);
  });
});
