import { appendTaskSample } from '../taskSamples';

describe('appendTaskSample', () => {
  it('追加采样并保留指定数量', () => {
    const samples = [
      { createTime: 1, downloadSpeed: 10, uploadSpeed: 1, completedLength: 1, totalLength: 10 },
      { createTime: 2, downloadSpeed: 20, uploadSpeed: 2, completedLength: 2, totalLength: 10 },
    ];
    const next = appendTaskSample(
      samples,
      {
        createTime: 3,
        downloadSpeed: 30,
        uploadSpeed: 3,
        completedLength: 3,
        totalLength: 10,
      },
      2,
    );

    expect(next).toHaveLength(2);
    expect(next.map((item) => item.createTime)).toEqual([2, 3]);
  });
});
