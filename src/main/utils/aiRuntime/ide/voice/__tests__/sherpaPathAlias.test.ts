/**
 * sherpaPathAlias 单测：ASCII 放行、非 ASCII junction 别名、缓存复用、降级
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 被测函数（每用例 isolateModules 后动态取新实例） */
let resolveSherpaReadablePath: (filePath: string) => string;

/** 别名锚点（恒为 ASCII 的公共目录下的测试专用根） */
const aliasDirRoot = path.join('C:', 'Users', 'Public', 'YunaSherpaAliasTest');

/** 非 ASCII 真实目录根（用户临时目录，用户名含中文天然非 ASCII） */
const nonAsciiRoot = path.join(os.tmpdir(), 'yuna-sherpa-alias-test-src');

/** 载入被测模块快照（isolateModules 后刷新引用） */
function loadUtil(): void {
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- isolateModules 内动态载入被测模块
    ({ resolveSherpaReadablePath } = require('../sherpaPathAlias'));
  });
}

describe('resolveSherpaReadablePath', () => {
  beforeEach(() => {
    fs.rmSync(aliasDirRoot, { recursive: true, force: true });
    fs.rmSync(nonAsciiRoot, { recursive: true, force: true });
    loadUtil();
  });

  afterAll(() => {
    fs.rmSync(aliasDirRoot, { recursive: true, force: true });
    fs.rmSync(nonAsciiRoot, { recursive: true, force: true });
  });

  it('纯 ASCII 路径原样返回（不创建 junction）', () => {
    const ascii = 'D:\\models\\sensevoice\\model.int8.onnx';
    expect(resolveSherpaReadablePath(ascii)).toBe(ascii);
  });

  it('非 ASCII 路径返回 %PUBLIC% 下别名路径（文件名保持）', () => {
    process.env.PUBLIC = aliasDirRoot;
    const nonAscii = path.join(nonAsciiRoot, '中文目录', 'tokens.txt');
    fs.mkdirSync(path.dirname(nonAscii), { recursive: true });
    fs.writeFileSync(nonAscii, 'test');
    const resolved = resolveSherpaReadablePath(nonAscii);
    expect(resolved).not.toBe(nonAscii);
    expect(resolved).toContain('YunaSherpaAlias');
    expect(path.basename(resolved)).toBe('tokens.txt');
    // info 别名目录真实存在且是 junction
    const aliasDir = path.dirname(resolved);
    expect(fs.existsSync(aliasDir)).toBe(true);
    expect(fs.lstatSync(aliasDir).isSymbolicLink()).toBe(true);
  });

  it('同一目录多次调用复用同一别名（不重复创建 junction）', () => {
    process.env.PUBLIC = aliasDirRoot;
    const dir = path.join(nonAsciiRoot, '中文目录复用');
    fs.mkdirSync(dir, { recursive: true });
    const a = resolveSherpaReadablePath(path.join(dir, 'a.onnx'));
    const b = resolveSherpaReadablePath(path.join(dir, 'b.onnx'));
    expect(path.dirname(a)).toBe(path.dirname(b));
  });

  it('PUBLIC 缺失时降级返回原路径', () => {
    const original = process.env.PUBLIC;
    delete process.env.PUBLIC;
    try {
      const nonAscii = path.join(nonAsciiRoot, '中文目录降级', 'm.onnx');
      expect(resolveSherpaReadablePath(nonAscii)).toBe(nonAscii);
    } finally {
      process.env.PUBLIC = original;
    }
  });
});
