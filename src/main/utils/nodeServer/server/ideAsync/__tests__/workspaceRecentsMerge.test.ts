// info 最近工作区窗口级合并单测：新项置顶、大小写归一去重、保留其他窗口写入
import { mergeRecentPaths } from '../workspaceSnapshot';

describe('mergeRecentPaths', () => {
  it('新项置顶且保留既有项顺序', () => {
    expect(
      mergeRecentPaths(['D:/code/a', 'D:/code/b'], ['D:/code/c']),
    ).toEqual(['D:/code/c', 'D:/code/a', 'D:/code/b']);
  });

  it('大小写/分隔符归一后去重（Windows 语义）', () => {
    expect(
      mergeRecentPaths(['D:/Code/App', 'D:/code/other'], ['d:\\code\\app\\']),
    ).toEqual(['d:\\code\\app\\', 'D:/code/other']);
  });

  it('达到上限后截断，仍保留最近项', () => {
    expect(
      mergeRecentPaths(['a', 'b', 'c'], ['d'], 2),
    ).toEqual(['d', 'a']);
  });

  it('过滤非字符串/空串项', () => {
    expect(mergeRecentPaths(['a', '', 'b'], ['c'])).toEqual(['c', 'a', 'b']);
  });
});
