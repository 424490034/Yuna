/**
 * Filee 核心纯函数测试
 * 覆盖：下载 URL 构建、SHA256SUMS 解析、CLI 参数构建（实测口径）、转换结果解析、formats JSON 解析
 * CLI 接口以 v2.3.0 实机验证为准：--to <format> / --preset <id>，stdout `ok <源> -> <输出>`
 */

import { fileeDownloadUrls, fileeAssetName, fileePlatform } from '../paths';
import { parseSha256Sums, verifyFileSha256 } from '../vendor/sha256';
import {
  buildConvertArgs,
  buildPresetArgs,
  buildPdfMergeArgs,
  buildPdfSplitArgs,
  buildPdfCompressArgs,
  buildExtractArchiveArgs,
  buildCreateArchiveArgs,
  buildFormatsArgs,
  buildPresetsArgs,
} from '../cliArgs';
import { parseConvertResults } from '../FileeTaskManager';
import { countCompletedSources } from '../cliProgress';
import { parseFormatsJson } from '../../aiRuntime/mcp/builtins/filee/index';
import { FILEE_ASSET_NAMES, FILEE_ASSET_MIN_BYTES } from '../types';

// info paths.ts 依赖 electron app，需 mock
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp/yuna-test-userdata') },
}));
// info logger 依赖 electron-log，需隔离
jest.mock('../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('filee paths', () => {
  // info 平台映射跟随运行环境
  it('平台映射：返回合法平台与架构', () => {
    const { platform, arch } = fileePlatform();
    expect(['win', 'osx', 'linux']).toContain(platform);
    expect(['x64', 'arm64']).toContain(arch);
  });

  it('资产名符合发布命名规则', () => {
    const asset = fileeAssetName();
    expect(asset).toMatch(/^Filee-2\.3\.0-/);
  });

  it('资产名表完整：三平台 x64 均有资产且与体积表键一致', () => {
    // info 锁定全名，防止平台段拼接错误（win 不重复 -win，osx/linux 必须带 -x64）
    expect(FILEE_ASSET_NAMES.win.x64).toBe('Filee-2.3.0-win-Portable.zip');
    expect(FILEE_ASSET_NAMES.osx.x64).toBe('Filee-2.3.0-osx-x64.tar.gz');
    expect(FILEE_ASSET_NAMES.linux.x64).toBe('Filee-2.3.0-linux-x64.tar.gz');
    expect(FILEE_ASSET_NAMES.osx.arm64).toBe('Filee-2.3.0-osx-arm64.tar.gz');
    expect(FILEE_ASSET_NAMES.linux.arm64).toBe('Filee-2.3.0-linux-arm64.tar.gz');
    for (const platform of Object.keys(FILEE_ASSET_NAMES) as Array<keyof typeof FILEE_ASSET_NAMES>) {
      for (const asset of Object.values(FILEE_ASSET_NAMES[platform])) {
        if (!asset) continue;
        expect(FILEE_ASSET_MIN_BYTES[asset]).toBeDefined();
      }
    }
  });

  it('当前平台资产名能命中体积表与官方 URL', () => {
    const asset = fileeAssetName();
    expect(FILEE_ASSET_MIN_BYTES[asset]).toBeDefined();
    const urls = fileeDownloadUrls(asset);
    expect(urls[0]).toContain(`/${asset}`);
  });

  it('下载 URL：官方源优先，含镜像回退', () => {
    const urls = fileeDownloadUrls('Filee-2.3.0-win-Portable.zip');
    expect(urls[0]).toBe('https://github.com/KnifeLemon/Filee/releases/download/v2.3.0/Filee-2.3.0-win-Portable.zip');
    expect(urls.length).toBeGreaterThan(1);
    expect(urls.some((u) => u.includes('ghproxy'))).toBe(true);
  });

  it('下载 URL：自定义镜像注入后排在官方之后', () => {
    const prev = process.env.YUNA_FILEE_MIRROR;
    process.env.YUNA_FILEE_MIRROR = 'https://mirror.example.com/';
    try {
      const urls = fileeDownloadUrls('a.zip');
      expect(urls[1]).toBe('https://mirror.example.com/https://github.com/KnifeLemon/Filee/releases/download/v2.3.0/a.zip');
    } finally {
      if (prev === undefined) delete process.env.YUNA_FILEE_MIRROR;
      else process.env.YUNA_FILEE_MIRROR = prev;
    }
  });
});

describe('filee sha256', () => {
  it('解析 SHA256SUMS 标准两空格格式', () => {
    const map = parseSha256Sums(
      'a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8  Filee-2.3.0-win-Portable.zip\n' +
        'b1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8  Filee-2.3.0-linux-x64.tar.gz\n',
    );
    expect(map['Filee-2.3.0-win-Portable.zip']).toBe(
      'a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8',
    );
    expect(map['Filee-2.3.0-linux-x64.tar.gz']).toBe(
      'b1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8',
    );
  });

  it('解析二进制模式哈希（星号前缀）', () => {
    const map = parseSha256Sums('a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8 *file.zip');
    expect(map['file.zip']).toBe('a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8a1b2c3d4e5f6a7b8');
  });

  it('忽略空行与非法行', () => {
    const map = parseSha256Sums('\nnot-a-hash-line\nzzzz  short.zip\n');
    expect(Object.keys(map)).toHaveLength(0);
  });

  it('verifyFileSha256 大小写不敏感匹配', async () => {
    const { sha256File } = await import('../vendor/sha256');
    const os = await import('node:os');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const tmp = path.join(os.tmpdir(), `filee-sha-test-${Date.now()}.txt`);
    fs.writeFileSync(tmp, 'hello filee');
    try {
      const hash = await sha256File(tmp);
      expect(await verifyFileSha256(tmp, hash.toUpperCase())).toBe(true);
      expect(await verifyFileSha256(tmp, 'deadbeef')).toBe(false);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });
});

describe('filee cliArgs（实测口径）', () => {
  it('convert --to 基础参数', () => {
    const args = buildConvertArgs({ sources: ['a.png', 'b.png'], target: 'webp' });
    expect(args).toEqual(['convert', 'a.png', 'b.png', '--to', 'webp']);
  });

  it('convert --to 全参数（quality/outputDir/extraArgs）', () => {
    const args = buildConvertArgs({
      sources: ['a.jpg'],
      target: 'webp',
      outputDir: 'D:/out',
      quality: 80,
      extraArgs: ['--grayscale'],
    });
    expect(args).toEqual(['convert', 'a.jpg', '--to', 'webp', '--quality', '80', '-o', 'D:/out', '--grayscale']);
  });

  it('watch 模式与 move-originals', () => {
    const args = buildConvertArgs({
      sources: ['D:/Inbox'],
      target: 'pdf',
      watch: true,
      extraArgs: ['--move-originals'],
    });
    expect(args[0]).toBe('watch');
    expect(args).toContain('--move-originals');
  });

  it('preset 参数构建', () => {
    const args = buildPresetArgs({ sources: ['a.pdf'], preset: 'compress-pdf', outputDir: 'D:/out' });
    expect(args).toEqual(['convert', 'a.pdf', '--preset', 'compress-pdf', '-o', 'D:/out']);
  });

  it('PDF 合并经 merge-pdf 预设（实测确认）', () => {
    const args = buildPdfMergeArgs(['1.pdf', '2.pdf', '3.pdf'], 'D:/out');
    expect(args).toEqual(['convert', '1.pdf', '2.pdf', '3.pdf', '--preset', 'merge-pdf', '-o', 'D:/out']);
  });

  it('PDF 拆分与压缩经固定预设（pdf-split / compress-pdf，实测确认）', () => {
    expect(buildPdfSplitArgs('a.pdf')).toEqual(['convert', 'a.pdf', '--preset', 'pdf-split']);
    expect(buildPdfCompressArgs('a.pdf')).toEqual(['convert', 'a.pdf', '--preset', 'compress-pdf']);
  });

  it('解压与打包经 extract / zip-all 预设（实测确认，CLI 无 --to extract/zip）', () => {
    expect(buildExtractArchiveArgs('a.zip', 'D:/dir')).toEqual(['convert', 'a.zip', '--preset', 'extract', '-o', 'D:/dir']);
    expect(buildCreateArchiveArgs(['a.txt', 'b.txt'])).toEqual(['convert', 'a.txt', 'b.txt', '--preset', 'zip-all']);
  });

  it('formats/presets 动态清单参数', () => {
    expect(buildFormatsArgs()).toEqual(['formats', '--json']);
    expect(buildPresetsArgs()).toEqual(['presets', '--json']);
  });
});

describe('filee parseConvertResults（实测 stdout 口径）', () => {
  it('全部成功：`ok 源 -> 输出` 行与源文件精确 basename 匹配', () => {
    const results = parseConvertResults(
      ['D:/pic/test-a.png', 'D:/pic/test-b.png'],
      'ok    D:/pic/test-a.png -> D:/pic/out/test-a.webp\nok    D:/pic/test-b.png -> D:/pic/out/test-b.webp\nConverted 2 of 2 file(s).\n',
      '',
      0,
    );
    expect(results).toHaveLength(2);
    expect(results[0].source).toBe('D:/pic/test-a.png');
    expect(results[0].output).toContain('test-a.webp');
    expect(results[0].error).toBeUndefined();
  });

  it('部分失败：`fail 源: 原因` 行归属到对应文件', () => {
    const results = parseConvertResults(
      ['D:/pic/good.png', 'D:/pic/bad.png'],
      'ok    D:/pic/good.png -> D:/pic/out/good.webp\nfail  D:/pic/bad.png: no route\nConverted 1 of 2 file(s), 1 failed.\n',
      '',
      1,
    );
    // info exit 1 = 部分失败：成功文件仍有输出路径，失败文件有错误原因
    expect(results[0].output).toContain('good.webp');
    expect(results[1].error).toContain('no route');
  });

  it('basename 精确匹配不会误配同名前缀文件（a 不匹配 abc.webp）', () => {
    const results = parseConvertResults(
      ['D:/x/a.png'],
      'ok    D:/x/abc.webp -> D:/x/out/abc.webp\n',
      '',
      0,
    );
    expect(results[0].output).toBeUndefined();
  });

  it('无匹配输出行时成功但无 output', () => {
    const results = parseConvertResults(['D:/x/a.png'], 'done', '', 0);
    expect(results[0].error).toBeUndefined();
    expect(results[0].output).toBeUndefined();
  });

  it('剥离输出路径尾部的 missing fonts 告警', () => {
    const results = parseConvertResults(
      ['D:/x/隐私政策.docx'],
      'ok    D:/x/隐私政策.docx -> D:/x/隐私政策.pdf (missing fonts: Songti SC Bold, Songti SC Regular)\n',
      '',
      0,
    );
    expect(results[0].output).toBe('D:/x/隐私政策.pdf');
  });

  it('保留文件名中合法的括号（仅剥离告警后缀）', () => {
    const results = parseConvertResults(
      ['D:/x/report (final).docx'],
      'ok    D:/x/report (final).docx -> D:/x/report (final).pdf\n',
      '',
      0,
    );
    expect(results[0].output).toBe('D:/x/report (final).pdf');
  });
});

describe('filee countCompletedSources（增量进度）', () => {
  it('按 ok/fail 行统计已完成源文件数', () => {
    const sources = ['D:/x/a.docx', 'D:/x/b.docx', 'D:/x/c.docx'];
    const stdout = 'ok    D:/x/a.docx -> D:/x/a.pdf\nfail  D:/x/b.docx: no route\n';
    expect(countCompletedSources(sources, stdout, '')).toBe(2);
  });

  it('无结果行返回 0', () => {
    expect(countCompletedSources(['D:/x/a.docx'], '', '')).toBe(0);
  });

  it('stderr 中的结果行同样计数', () => {
    expect(countCompletedSources(['D:/x/a.docx'], '', 'ok    D:/x/a.docx -> D:/x/a.pdf\n')).toBe(1);
  });
});

describe('parseFormatsJson（动态格式清单解析）', () => {
  it('解析标准 formats --json 输出', () => {
    const json = JSON.stringify({
      formats: [
        { id: 'png', name: 'PNG', category: 'image', extensions: ['png'], writable: true },
        { id: 'jpg', name: 'JPG', category: 'image', extensions: ['jpg', 'jpeg'] },
      ],
    });
    const formats = parseFormatsJson(json);
    expect(formats).toHaveLength(2);
    expect(formats?.[0]).toEqual({ id: 'png', name: 'PNG', category: 'image', extensions: ['png'] });
  });

  it('按扩展名过滤', () => {
    const json = JSON.stringify({
      formats: [
        { id: 'png', extensions: ['png'] },
        { id: 'jpg', extensions: ['jpg', 'jpeg'] },
      ],
    });
    const formats = parseFormatsJson(json, 'jpeg');
    expect(formats).toHaveLength(1);
    expect(formats?.[0].id).toBe('jpg');
  });

  it('非法 JSON 返回 null（降级静态矩阵）', () => {
    expect(parseFormatsJson('not json')).toBeNull();
    expect(parseFormatsJson('{"foo":1}')).toBeNull();
  });
});
