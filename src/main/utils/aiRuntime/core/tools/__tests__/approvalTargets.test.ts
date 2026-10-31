// info approvalTargets 单元测试 — 审批目标键派生（URL 归一/树键/公网豁免/路径键）

import * as os from 'node:os';
import * as path from 'node:path';

import { beforeEach, describe, expect, it } from '@jest/globals';

import { IdeUrlRouter } from '../../../ide/chat/ideUrlRouterCore';
import type { InternalUrl, ProtocolHandler } from '../../../ide/chat/ideUrlRouterTypes';
import {
  approvalCacheKeyForPath,
  approvalDirectoryKey,
  approvalTargetKey,
  approvalTreeSearchKey,
  isApprovalPublicUrl,
  isReadableWebUrl,
  normalizeApprovalTargetUrl,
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
});
