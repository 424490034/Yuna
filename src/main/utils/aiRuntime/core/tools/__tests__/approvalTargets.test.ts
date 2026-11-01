// info approvalTargets 单元测试 — 审批目标键派生（URL 归一/树键/公网豁免/路径键）

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { IdeUrlRouter } from '../../../ide/chat/ideUrlRouterCore';
import type { InternalUrl, ProtocolHandler } from '../../../ide/chat/ideUrlRouterTypes';
import {
  approvalCacheKeyForPath,
  approvalDirectoryKey,
  approvalFolderListing,
  approvalKeyForFilePath,
  approvalTargetKey,
  approvalTargetNamesFile,
  approvalTreeSearchFolderKey,
  approvalTreeSearchKey,
  isApprovalPublicUrl,
  isReadableWebUrl,
  normalizeApprovalTargetUrl,
  restrictedFolderReason,
  shouldExemptPublicUrlRead,
  urlApprovalMatchFields,
} from '../approvalTargets';

/** 测试用最小只读 scheme handler（skill 形态） */
function makeTestHandler(scheme: string): ProtocolHandler {
  return {
    scheme,
    spec: { backing: 'virtual', selectors: 'none', immutable: true },
    resolve: async (url: InternalUrl) => ({
      url: String(url),
      content: '',
      contentType: 'text/plain' as const,
    }),
  };
}

describe('approvalTargets', () => {
  beforeEach(() => {
    IdeUrlRouter.resetForTests();
  });

  describe('递归搜索树键', () => {
    it('目录键加不透明前缀', () => {
      const folderKey = approvalDirectoryKey('/repo/src');
      const treeKey = approvalTreeSearchKey(folderKey);
      expect(treeKey.startsWith('tree\0')).toBe(true);
      expect(treeKey.endsWith(folderKey)).toBe(true);
    });

    it('树键与目录键不相等（folder grant 不误放行递归搜索）', () => {
      const folderKey = approvalDirectoryKey('/repo/src');
      expect(approvalTreeSearchKey(folderKey)).not.toBe(folderKey);
    });
  });

  describe('approvalTreeSearchFolderKey（树键反查目录键）', () => {
    it('树键反查出铸造它的目录键', () => {
      const folderKey = approvalDirectoryKey('/repo/src');
      expect(approvalTreeSearchFolderKey(approvalTreeSearchKey(folderKey))).toBe(folderKey);
    });

    it('非树键返回 undefined', () => {
      expect(approvalTreeSearchFolderKey(approvalDirectoryKey('/repo/src'))).toBeUndefined();
      expect(approvalTreeSearchFolderKey('https://example.com/a')).toBeUndefined();
      expect(approvalTreeSearchFolderKey('')).toBeUndefined();
    });
  });

  describe('isApprovalPublicUrl', () => {
    it('公网域名免审', () => {
      expect(isApprovalPublicUrl('https://example.com/docs')).toBe(true);
      expect(isApprovalPublicUrl('http://cdn.example.org/a.png')).toBe(true);
      expect(isApprovalPublicUrl('example.com/docs')).toBe(true);
    });

    it('内网名与保留后缀按内网审', () => {
      expect(isApprovalPublicUrl('https://intranet')).toBe(false);
      expect(isApprovalPublicUrl('https://nas.local/x')).toBe(false);
      expect(isApprovalPublicUrl('https://svc.internal/x')).toBe(false);
      expect(isApprovalPublicUrl('https://box.localhost/x')).toBe(false);
    });

    it('IPv4 私有/保留网段按内网审，公网 IP 免审', () => {
      expect(isApprovalPublicUrl('http://127.0.0.1/x')).toBe(false);
      expect(isApprovalPublicUrl('http://10.1.2.3/x')).toBe(false);
      expect(isApprovalPublicUrl('http://192.168.1.5/x')).toBe(false);
      expect(isApprovalPublicUrl('http://172.16.0.1/x')).toBe(false);
      expect(isApprovalPublicUrl('http://172.31.255.254/x')).toBe(false);
      expect(isApprovalPublicUrl('http://169.254.1.1/x')).toBe(false);
      expect(isApprovalPublicUrl('http://100.64.0.1/x')).toBe(false);
      expect(isApprovalPublicUrl('http://0.0.0.0/x')).toBe(false);
      expect(isApprovalPublicUrl('http://224.0.0.1/x')).toBe(false);
      expect(isApprovalPublicUrl('http://172.32.0.1/x')).toBe(true);
      expect(isApprovalPublicUrl('http://8.8.8.8/x')).toBe(true);
    });

    it('IPv6 回环/本地按内网审，公网 IPv6 免审', () => {
      expect(isApprovalPublicUrl('http://[::1]/x')).toBe(false);
      expect(isApprovalPublicUrl('http://[fe80::1]/x')).toBe(false);
      expect(isApprovalPublicUrl('http://[fd00::1]/x')).toBe(false);
      expect(isApprovalPublicUrl('http://[fc00::1]/x')).toBe(false);
      expect(isApprovalPublicUrl('http://[::ffff:192.168.0.1]/x')).toBe(false);
      expect(isApprovalPublicUrl('http://[2606:4700::1111]/x')).toBe(true);
    });

    it('畸形输入返回 false', () => {
      expect(isApprovalPublicUrl('')).toBe(false);
      expect(isApprovalPublicUrl('https://')).toBe(false);
    });
  });

  describe('isReadableWebUrl', () => {
    it('显式 http(s) 与无 scheme 域名形态为可读 URL', () => {
      expect(isReadableWebUrl('https://example.com/a')).toBe(true);
      expect(isReadableWebUrl('www.example.com/docs')).toBe(true);
    });

    it('内部 scheme 与本地路径不算可读 URL', () => {
      expect(isReadableWebUrl('skill://demo')).toBe(false);
      expect(isReadableWebUrl('xd://browser')).toBe(false);
      expect(isReadableWebUrl('src/a.ts')).toBe(false);
      expect(isReadableWebUrl('C:\\repo\\file.ts')).toBe(false);
    });
  });

  describe('normalizeApprovalTargetUrl', () => {
    it('已注册 scheme 归一返回规范形态', () => {
      IdeUrlRouter.instance().register(makeTestHandler('skill'));
      expect(normalizeApprovalTargetUrl('skill://demo')).toBe('skill://demo');
    });

    it('未注册 scheme 与非 URL 返回 undefined', () => {
      expect(normalizeApprovalTargetUrl('unknown://x')).toBeUndefined();
      expect(normalizeApprovalTargetUrl('src/a.ts')).toBeUndefined();
      expect(normalizeApprovalTargetUrl('')).toBeUndefined();
    });
  });

  describe('approvalTargetKey', () => {
    it('内部 URL 取归一形态作键', () => {
      IdeUrlRouter.instance().register(makeTestHandler('skill'));
      expect(approvalTargetKey('/cwd', 'skill://demo')).toBe('skill://demo');
    });

    it('公网 URL 原文保留作键', () => {
      expect(approvalTargetKey('/cwd', 'https://example.com/a')).toBe('https://example.com/a');
    });

    it('本地路径经 cwd 解析 + 大小写折叠（win32）', () => {
      const key = approvalTargetKey(os.tmpdir(), 'sub/file.txt');
      expect(path.isAbsolute(key ?? '')).toBe(true);
      if (process.platform === 'win32') {
        expect(key).toBe((key ?? '').toLowerCase());
      }
    });

    it('空目标返回 undefined', () => {
      expect(approvalTargetKey('/cwd', '   ')).toBeUndefined();
    });
  });

  describe('approvalCacheKeyForPath / approvalDirectoryKey', () => {
    it('目录键带尾部分隔符且与文件键不等', () => {
      const dirKey = approvalDirectoryKey(os.tmpdir());
      expect(dirKey.endsWith(path.sep)).toBe(true);
      const fileKey = approvalCacheKeyForPath(path.join(os.tmpdir(), 'a.txt'));
      expect(dirKey).not.toBe(fileKey);
    });

    it('缺失路径也可归一（最深已存在祖先 realpath）', () => {
      const missing = path.join(os.tmpdir(), `yuna-missing-${Date.now()}`, 'nested');
      const key = approvalCacheKeyForPath(missing);
      expect(key.toLowerCase()).toContain('yuna-missing-');
    });
  });

  describe('urlApprovalMatchFields（规则引擎匹配字段提取）', () => {
    it('内部 URL 以归一形态入 path 字段', () => {
      IdeUrlRouter.instance().register(makeTestHandler('skill'));
      expect(urlApprovalMatchFields('skill://demo')).toEqual({ path: 'skill://demo' });
    });

    it('非 URL 按 trim 原文入字段；空串返回空 path', () => {
      expect(urlApprovalMatchFields('  xd://browser  ')).toEqual({ path: 'xd://browser' });
      expect(urlApprovalMatchFields('')).toEqual({ path: '' });
    });
  });

  describe('approvalTargetNamesFile（目标键是否真实文件）', () => {
    let root: string;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-target-file-'));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('树键恒非文件（不透明键，磁盘上无对应物）', () => {
      expect(approvalTargetNamesFile(approvalTreeSearchKey(approvalDirectoryKey(root)))).toBe(false);
    });

    it('内部 URL 与公网 URL 非文件', () => {
      IdeUrlRouter.instance().register(makeTestHandler('skill'));
      expect(approvalTargetNamesFile('skill://demo')).toBe(false);
      expect(approvalTargetNamesFile('https://example.com/a')).toBe(false);
    });

    it('真实文件为 true、真实目录为 false', () => {
      const filePath = path.join(root, 'a.txt');
      fs.writeFileSync(filePath, 'x', 'utf8');
      expect(approvalTargetNamesFile(filePath)).toBe(true);
      expect(approvalTargetNamesFile(root)).toBe(false);
    });

    it('尚不存在的路径按文件算（write 目标靠审批才存在）', () => {
      expect(approvalTargetNamesFile(path.join(root, 'missing.txt'))).toBe(true);
    });
  });

  describe('approvalFolderListing（目录一层内容列举）', () => {
    let root: string;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-folder-list-'));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('列一层内容：目录带尾斜杠、文件不带，计数正确', async () => {
      fs.writeFileSync(path.join(root, 'b.txt'), 'x', 'utf8');
      fs.writeFileSync(path.join(root, 'a.txt'), 'x', 'utf8');
      fs.mkdirSync(path.join(root, 'zdir'));
      const listing = await approvalFolderListing(root, 200);
      expect(listing).toBeDefined();
      expect(listing?.entries).toEqual(['a.txt', 'b.txt', 'zdir/']);
      expect(listing?.folders).toBe(1);
      expect(listing?.files).toBe(2);
      expect(listing?.total).toBe(3);
      expect(listing?.rest).toBe(0);
      expect(listing?.truncated).toBe(false);
    });

    it('超出 limit 截断 entries，rest 计数剩余', async () => {
      for (let i = 0; i < 5; i++) {
        fs.writeFileSync(path.join(root, `f${i}.txt`), 'x', 'utf8');
      }
      const listing = await approvalFolderListing(root, 2);
      expect(listing?.entries).toHaveLength(2);
      expect(listing?.rest).toBe(3);
      expect(listing?.total).toBe(5);
    });

    it('扫描上限 200：超大目录截断标记', async () => {
      for (let i = 0; i < 205; i++) {
        fs.writeFileSync(path.join(root, `f${String(i).padStart(3, '0')}.txt`), 'x', 'utf8');
      }
      const listing = await approvalFolderListing(root, 200);
      expect(listing?.total).toBe(200);
      expect(listing?.truncated).toBe(true);
    });

    it('不可读目录返回 undefined', async () => {
      expect(await approvalFolderListing(path.join(root, 'missing'), 200)).toBeUndefined();
    });
  });

  describe('shouldExemptPublicUrlRead（公网读豁免）', () => {
    it('公网 URL 读豁免', () => {
      expect(shouldExemptPublicUrlRead('https://example.com/docs')).toBe(true);
      expect(shouldExemptPublicUrlRead('www.example.com/docs')).toBe(true);
    });

    it('内网 URL 不豁免', () => {
      expect(shouldExemptPublicUrlRead('http://192.168.1.5/a')).toBe(false);
      expect(shouldExemptPublicUrlRead('https://intranet/x')).toBe(false);
    });

    it('文件键与树键不豁免', () => {
      expect(shouldExemptPublicUrlRead('/repo/src/a.ts')).toBe(false);
      expect(shouldExemptPublicUrlRead(approvalTreeSearchKey('/repo/src/'))).toBe(false);
    });
  });

  describe('approvalKeyForFilePath（read/write/edit 文件键派生）', () => {
    let root: string;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-file-key-'));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('与 approvalCacheKeyForPath 同键（复用同一归一规则）', () => {
      const filePath = path.join(root, 'a.txt');
      fs.writeFileSync(filePath, 'x', 'utf8');
      expect(approvalKeyForFilePath(filePath)).toBe(approvalCacheKeyForPath(filePath));
    });

    it('绝对化 + symlink 穿越 + win32 大小写折叠', () => {
      const filePath = path.join(root, 'a.txt');
      fs.writeFileSync(filePath, 'x', 'utf8');
      const key = approvalKeyForFilePath(filePath);
      expect(path.isAbsolute(key)).toBe(true);
      if (process.platform === 'win32') {
        expect(key).toBe(key.toLowerCase());
      }
    });

    it('缺失尾部也可派键（write 目标尚不存在）', () => {
      const key = approvalKeyForFilePath(path.join(root, 'sub', 'new.txt'));
      expect(key.toLowerCase()).toContain('new.txt');
    });
  });

  describe('restrictedFolderReason（受限目录升级理由·按键比对）', () => {
    let root: string;

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-restricted-'));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('目标在受限目录内返回理由（含目录标签）', () => {
      const secret = path.join(root, 'secret');
      fs.mkdirSync(secret);
      const key = approvalKeyForFilePath(path.join(secret, 'a.txt'));
      const reason = restrictedFolderReason(key, [secret], root);
      expect(reason).toContain('受限目录');
      expect(reason).toContain(secret);
    });

    it('目标在受限目录外返回 undefined', () => {
      const secret = path.join(root, 'secret');
      fs.mkdirSync(secret);
      const other = path.join(root, 'other');
      fs.mkdirSync(other);
      const key = approvalKeyForFilePath(path.join(other, 'a.txt'));
      expect(restrictedFolderReason(key, [secret], root)).toBeUndefined();
    });

    it('兄弟前缀不误配（/a/foo 不覆盖 /a/foobar）', () => {
      const foo = path.join(root, 'foo');
      fs.mkdirSync(foo);
      const key = approvalKeyForFilePath(path.join(root, 'foobar', 'a.txt'));
      expect(restrictedFolderReason(key, [foo], root)).toBeUndefined();
    });

    it('树键根在受限目录上方同样命中（递归会读入受限内容）', () => {
      const secret = path.join(root, 'secret');
      fs.mkdirSync(secret);
      const treeKey = approvalTreeSearchKey(approvalDirectoryKey(root));
      expect(restrictedFolderReason(treeKey, [secret], root)).toContain('受限目录');
    });

    it('目录键自身与受限目录相等时命中', () => {
      const secret = path.join(root, 'secret');
      fs.mkdirSync(secret);
      const dirKey = approvalDirectoryKey(secret);
      expect(restrictedFolderReason(dirKey, [secret], root)).toContain('受限目录');
    });

    it('空受限列表或 URL 目标返回 undefined', () => {
      expect(restrictedFolderReason(approvalKeyForFilePath(path.join(root, 'a.txt')), [], root)).toBeUndefined();
      expect(restrictedFolderReason('https://example.com/a', [root], root)).toBeUndefined();
    });
  });
});
