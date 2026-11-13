import { updateDirectoryHistory } from '../directoryHistory';

describe('updateDirectoryHistory', () => {
  it('去重、置顶并限制数量', () => {
    expect(
      updateDirectoryHistory(
        ['D:/downloads', 'D:/other'],
        'D:/downloads',
        2,
      ),
    ).toEqual(['D:/downloads', 'D:/other']);

    expect(
      updateDirectoryHistory(['D:/a', 'D:/b'], 'D:/c', 2),
    ).toEqual(['D:/c', 'D:/a']);
  });

  it('空目录保持原历史', () => {
    expect(updateDirectoryHistory(['D:/a'], '   ')).toEqual(['D:/a']);
  });
});
