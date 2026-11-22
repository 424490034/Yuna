/**
 * @jest-environment node
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  readPackagedExtensionIdentity,
  resolvePackagedExtensionIdentityPath,
} from '../nativeHost';

/** 仓库根目录 */
const REPO_ROOT = path.join(__dirname, '../../../../..');

/** 扩展标识文件 */
const IDENTITY_FILE = path.join(
  REPO_ROOT,
  'resources/download-extension/extension-id.json',
);

/**
 * 读取扩展标识文件
 * @returns 固定扩展标识
 */
const readExpectedIdentity = (): {
  chrome: string;
  edge: string;
  firefox: string;
} =>
  JSON.parse(fs.readFileSync(IDENTITY_FILE, 'utf8')) as {
    chrome: string;
    edge: string;
    firefox: string;
  };

describe('原生主机打包扩展标识', () => {
  it('开发环境从资源目录读取固定扩展标识', () => {
    const options = { isPackaged: false, repoRoot: REPO_ROOT };
    expect(resolvePackagedExtensionIdentityPath(options)).toBe(
      path.join(
        REPO_ROOT,
        'resources',
        'download-extension',
        'extension-id.json',
      ),
    );
    expect(readPackagedExtensionIdentity(options)).toEqual(
      readExpectedIdentity(),
    );
  });

  it('打包环境从 resources 目录读取固定扩展标识', () => {
    const options = {
      isPackaged: true,
      resourcesPath: path.join('C:\\app', 'resources'),
      repoRoot: REPO_ROOT,
    };
    expect(resolvePackagedExtensionIdentityPath(options)).toBe(
      path.join('C:\\app', 'resources', 'download-extension', 'extension-id.json'),
    );
  });

  it('标识文件缺失或格式非法时返回 null', () => {
    const missingRoot = path.join(REPO_ROOT, 'resources', 'missing-extension');
    expect(
      readPackagedExtensionIdentity({ isPackaged: false, repoRoot: missingRoot }),
    ).toBeNull();
  });
});
