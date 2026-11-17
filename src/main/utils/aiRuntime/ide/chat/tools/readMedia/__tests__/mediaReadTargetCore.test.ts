/**
 * mediaReadTargetCore 测试 — read 媒体目标解析。
 */
import {
  detectArchiveFormatByName,
  parseMediaReadTarget,
} from '../mediaReadTargetCore';

describe('parseMediaReadTarget', () => {
  it('识别 PDF 文本目标', () => {
    expect(parseMediaReadTarget('/ws/report.pdf')).toEqual({
      kind: 'pdf',
      filePath: '/ws/report.pdf',
    });
  });

  it('识别 zip 清单与成员目标', () => {
    expect(parseMediaReadTarget('bundle.zip')).toEqual({
      kind: 'archive-list',
      filePath: 'bundle.zip',
      format: 'zip',
    });
    expect(parseMediaReadTarget('bundle.zip:dir/a.txt')).toEqual({
      kind: 'archive-member',
      filePath: 'bundle.zip',
      format: 'zip',
      member: 'dir/a.txt',
    });
  });

  it('识别 tar/tar.gz 成员目标', () => {
    expect(parseMediaReadTarget('pkg.tar:readme.md')).toEqual({
      kind: 'archive-member',
      filePath: 'pkg.tar',
      format: 'tar',
      member: 'readme.md',
    });
    expect(parseMediaReadTarget('pkg.tgz:docs/a.md')).toEqual({
      kind: 'archive-member',
      filePath: 'pkg.tgz',
      format: 'tar',
      member: 'docs/a.md',
    });
    expect(parseMediaReadTarget('pkg.tar.gz')).toEqual({
      kind: 'archive-list',
      filePath: 'pkg.tar.gz',
      format: 'tar',
    });
  });

  it('识别 asar/iso 成员目标', () => {
    expect(parseMediaReadTarget('app.asar:package.json')).toEqual({
      kind: 'archive-member',
      filePath: 'app.asar',
      format: 'asar',
      member: 'package.json',
    });
    expect(parseMediaReadTarget('image.iso')).toEqual({
      kind: 'archive-list',
      filePath: 'image.iso',
      format: 'iso',
    });
  });

  it('识别 Office 文档文本抽取目标', () => {
    expect(parseMediaReadTarget('docs/report.docx')).toEqual({
      kind: 'office',
      filePath: 'docs/report.docx',
      format: 'docx',
    });
    expect(parseMediaReadTarget('data.XLSX')).toEqual({
      kind: 'office',
      filePath: 'data.XLSX',
      format: 'xlsx',
    });
    expect(parseMediaReadTarget('deck.pptx')).toEqual({
      kind: 'office',
      filePath: 'deck.pptx',
      format: 'pptx',
    });
  });

  it('目录名含归档后缀时不误判', () => {
    expect(parseMediaReadTarget('dir.zip/readme.md')).toBeNull();
  });

  it('普通文件与空成员后缀按非媒体处理', () => {
    expect(parseMediaReadTarget('notes.txt')).toBeNull();
    expect(parseMediaReadTarget('bundle.zip:')).toEqual({
      kind: 'archive-list',
      filePath: 'bundle.zip',
      format: 'zip',
    });
  });

  it('支持 Windows 盘符路径', () => {
    expect(parseMediaReadTarget('C:\\ws\\bundle.zip:dir/a.txt')).toEqual({
      kind: 'archive-member',
      filePath: 'C:\\ws\\bundle.zip',
      format: 'zip',
      member: 'dir/a.txt',
    });
  });
});

describe('detectArchiveFormatByName', () => {
  it('按后缀返回归档格式', () => {
    expect(detectArchiveFormatByName('a.zip')).toBe('zip');
    expect(detectArchiveFormatByName('a.TAR.GZ')).toBe('tar');
    expect(detectArchiveFormatByName('a.asar')).toBe('asar');
    expect(detectArchiveFormatByName('a.ISO')).toBe('iso');
    expect(detectArchiveFormatByName('a.txt')).toBeNull();
  });
});
