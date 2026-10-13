// info 知识项源文件路径解析测试
// info 覆盖：绝对路径 / source 目录命中 / rootPath 兜底 / 均缺失抛错
import * as fs from 'fs';
import * as path from 'path';
import { resolveItemFilePath } from '../KnowledgePathStorage';
import type {
  AIKnowledgeModel,
  AIKnowledgeItem,
} from '../../../../nodeServer/types/ai/knowledgeType';

jest.mock('fs');

// info 构造知识库模型（仅需 id 与 rootPath）
function buildBase(rootPath: string): AIKnowledgeModel {
  return { id: 1, rootPath } as AIKnowledgeModel;
}

// info 构造知识项（仅需 path）
function buildItem(itemPath: string): AIKnowledgeItem {
  return { id: 'i1', baseId: 1, path: itemPath } as AIKnowledgeItem;
}

describe('resolveItemFilePath', () => {
  const existsSync = fs.existsSync as unknown as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('绝对路径直接返回，来源为 absolute', () => {
    const abs = path.join('C:', 'data', 'a.md');

    const result = resolveItemFilePath(buildBase('D:/kb/root'), buildItem(abs));

    expect(result).toEqual({ fullPath: abs, source: 'absolute' });
    expect(existsSync).not.toHaveBeenCalled();
  });

  it('相对路径命中 source 目录，来源为 sourceDir', () => {
    const sourceFile = path.join('D:/kb', '1', 'source', 'note.md');
    existsSync.mockImplementation((p: string) => p === sourceFile);

    const result = resolveItemFilePath(
      buildBase(path.join('D:/kb', 'root')),
      buildItem('note.md'),
    );

    expect(result.source).toBe('sourceDir');
    expect(result.fullPath).toBe(sourceFile);
  });

  it('source 目录不存在时回退 rootPath，来源为 rootPath', () => {
    const rootFile = path.join('D:/kb', 'root', 'a.md');
    existsSync.mockImplementation((p: string) => p === rootFile);

    const result = resolveItemFilePath(
      buildBase(path.join('D:/kb', 'root')),
      buildItem('a.md'),
    );

    expect(result.source).toBe('rootPath');
    expect(result.fullPath).toBe(rootFile);
  });

  it('两种来源都不存在时抛出明确错误', () => {
    existsSync.mockReturnValue(false);

    expect(() =>
      resolveItemFilePath(buildBase(path.join('D:/kb', 'root')), buildItem('missing.md')),
    ).toThrow(/源文件不存在/);
  });
});
