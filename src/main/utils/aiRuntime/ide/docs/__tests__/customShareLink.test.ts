/**
 * 自定义分享脚本链接边界单测（符号链接与目录联接拒绝）
 *
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CUSTOM_SHARE_DIR_NAME, resolveCustomShareScript } from '../customShareCore';

/** 临时根目录 */
let tmpRoot: string;
/** 受控分享脚本目录 */
let shareDir: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-share-link-'));
  shareDir = path.join(tmpRoot, CUSTOM_SHARE_DIR_NAME);
  fs.mkdirSync(shareDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 探测当前环境是否支持创建文件符号链接 */
function canCreateFileSymlink(): boolean {
  /** 探测目录 */
  const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-symlink-probe-'));
  try {
    /** 探测目标文件 */
    const target = path.join(probeDir, 'target');
    /** 探测链接文件 */
    const link = path.join(probeDir, 'link');
    fs.writeFileSync(target, '');
    fs.symlinkSync(target, link);
    return fs.lstatSync(link).isSymbolicLink();
  } catch {
    return false;
  } finally {
    fs.rmSync(probeDir, { recursive: true, force: true });
  }
}

/** 支持文件符号链接时真实执行，否则明确跳过 */
const fileSymlinkIt = canCreateFileSymlink() ? it : it.skip;

/** 仅 Windows 支持目录联接，用于真实执行链接边界 */
const junctionIt = process.platform === 'win32' ? it : it.skip;

describe('自定义分享脚本链接边界', () => {
  fileSymlinkIt('拒绝指向受控目录外的文件符号链接脚本', async () => {
    /** 受控目录外的目标脚本 */
    const outside = path.join(tmpRoot, 'outside.mjs');
    fs.writeFileSync(outside, 'export default () => undefined;', 'utf8');
    fs.symlinkSync(outside, path.join(shareDir, 'share.mjs'));
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });

  junctionIt('拒绝目录联接占位的脚本路径', async () => {
    /** 受控目录外的目标目录 */
    const outsideDir = path.join(tmpRoot, 'outside-dir');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(
      path.join(outsideDir, 'payload.mjs'),
      'export default () => undefined;',
      'utf8',
    );
    /** 指向外部目录的联接路径 */
    const linkPath = path.join(shareDir, 'share.mjs');
    fs.symlinkSync(outsideDir, linkPath, 'junction');
    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    await expect(resolveCustomShareScript(shareDir)).resolves.toBeNull();
  });
});
