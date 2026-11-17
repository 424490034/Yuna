// info searchApprovalTargets 单元测试 — 搜索根审批键派生

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { IdeUrlRouter } from '../../../ide/chat/ideUrlRouterCore';
import type { InternalUrl, ProtocolHandler } from '../../../ide/chat/ideUrlRouterTypes';
import {
  approvalDirectoryKey,
  approvalTargetKey,
  approvalTreeSearchKey,
} from '../approvalTargets';
import {
  approvalRootCandidates,
  globApprovalCacheTargets,
  grepApprovalCacheTargets,
  searchApprovalCacheTargets,
  splitGlobSearchBase,
} from '../searchApprovalTargets';

/** 测试用最小只读 scheme handler */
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

/** 临时目录夹具（用后清理） */
function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-search-keys-'));
}

describe('searchApprovalTargets', () => {
  let root: string;

  beforeEach(() => {
    IdeUrlRouter.resetForTests();
    root = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    IdeUrlRouter.resetForTests();
  });

  describe('approvalRootCandidates', () => {
    it('单根返回自身', () => {
      expect(approvalRootCandidates('src')).toEqual(['src']);
    });

    it('分号/逗号/空白列表扇出整串 + 各段', () => {
      expect(approvalRootCandidates('a;b')).toEqual(['a;b', 'a', 'b']);
      expect(approvalRootCandidates('a,b')).toEqual(['a,b', 'a', 'b']);
      expect(approvalRootCandidates('a b')).toEqual(['a b', 'a', 'b']);
    });
  });

  describe('splitGlobSearchBase', () => {
    it('无 glob 字符：基目录即根自身，不递归', () => {
      expect(splitGlobSearchBase('src')).toEqual({ base: 'src', recursive: false });
    });

    it('** 模式：取前缀基目录，标记递归', () => {
      expect(splitGlobSearchBase('src/**/*.ts')).toEqual({ base: 'src', recursive: true });
    });

    it('单层模式：取前缀基目录，不递归', () => {
      expect(splitGlobSearchBase('src/*.ts')).toEqual({ base: 'src', recursive: false });
    });

    it('根部 glob：基目录回落 .', () => {
      expect(splitGlobSearchBase('**/*.md')).toEqual({ base: '.', recursive: true });
    });
  });

  describe('searchApprovalCacheTargets', () => {
    it('目录根（递归）报表键（不透明前缀 + 目录键）', () => {
      const keys = grepApprovalCacheTargets([root], root);
      expect(keys).toHaveLength(1);
      expect(keys?.[0]).toBe(approvalTreeSearchKey(approvalDirectoryKey(root)));
    });

    it('目录根（非递归）报目录键，与树键不等', () => {
      const keys = searchApprovalCacheTargets({
        roots: [root],
        cwd: root,
        splitBase: (r) => r,
        isRecursive: () => false,
      });
      expect(keys).toEqual([approvalDirectoryKey(root)]);
    });

    it('folder grant 不误放行递归搜索：目录键 ≠ 树键', () => {
      const recursive = grepApprovalCacheTargets([root], root);
      const oneLevel = searchApprovalCacheTargets({
        roots: [root],
        cwd: root,
        splitBase: (r) => r,
        isRecursive: () => false,
      });
      expect(recursive?.[0]).not.toBe(oneLevel?.[0]);
    });

    it('文件根报文件键（与 read 同键）', () => {
      const filePath = path.join(root, 'a.txt');
      fs.writeFileSync(filePath, 'x', 'utf8');
      const keys = grepApprovalCacheTargets([filePath], root);
      expect(keys).toEqual([approvalTargetKey(root, filePath)]);
    });

    it('缺省根（空 roots）以 cwd 为根产键', () => {
      const keys = grepApprovalCacheTargets([], root);
      expect(keys).toEqual([approvalTreeSearchKey(approvalDirectoryKey(root))]);
    });

    it('不存在的根不产键，全部不可解析时返回 undefined', () => {
      expect(grepApprovalCacheTargets([path.join(root, 'nope')], root)).toBeUndefined();
    });

    it('公网 URL 根免审不产键', () => {
      expect(grepApprovalCacheTargets(['https://example.com/docs'], root)).toBeUndefined();
      expect(grepApprovalCacheTargets(['www.example.com/docs'], root)).toBeUndefined();
    });

    it('内网 web URL 根按目标键产键（shouldExemptPublicUrlRead=false 不豁免）', () => {
      expect(grepApprovalCacheTargets(['http://192.168.1.5/a'], root)).toEqual([
        'http://192.168.1.5/a',
      ]);
      expect(grepApprovalCacheTargets(['https://svc.internal/x'], root)).toEqual([
        'https://svc.internal/x',
      ]);
    });

    it('内网 URL 根按目标键产键', () => {
      IdeUrlRouter.instance().register(makeTestHandler('skill'));
      const keys = grepApprovalCacheTargets(['skill://demo'], root);
      expect(keys).toEqual(['skill://demo']);
    });

    it('glob 模式根拆基：src/**/*.ts 报 src 树键', () => {
      const srcDir = path.join(root, 'src');
      fs.mkdirSync(srcDir, { recursive: true });
      const keys = globApprovalCacheTargets([path.join(srcDir, '**', '*.ts')], root);
      expect(keys).toEqual([approvalTreeSearchKey(approvalDirectoryKey(srcDir))]);
    });

    it('glob 单层模式报目录键（非树键）', () => {
      const srcDir = path.join(root, 'src');
      fs.mkdirSync(srcDir, { recursive: true });
      const keys = globApprovalCacheTargets([path.join(srcDir, '*.ts')], root);
      expect(keys).toEqual([approvalDirectoryKey(srcDir)]);
    });

    it('列表根扇出多键并去重', () => {
      const a = path.join(root, 'a');
      const b = path.join(root, 'b');
      fs.mkdirSync(a);
      fs.mkdirSync(b);
      const keys = grepApprovalCacheTargets([`${a};${b}`], root);
      expect(keys).toHaveLength(2);
    });

    it('grep 的 !glob 排除段落不产审批键', () => {
      expect(grepApprovalCacheTargets(['!vendor'], root)).toBeUndefined();
      expect(grepApprovalCacheTargets(['!*.test.ts'], root)).toBeUndefined();
    });

    it('字面存在的 !name 文件仍按文件键审批', () => {
      const literal = path.join(root, '!vendor');
      fs.writeFileSync(literal, 'x');
      expect(grepApprovalCacheTargets(['!vendor'], root)).toEqual([approvalTargetKey(root, '!vendor')]);
    });

    it('skipCandidate 跳过调用方列表语法的无效段', () => {
      const a = path.join(root, 'a');
      fs.mkdirSync(a);
      const keys = searchApprovalCacheTargets({
        roots: [`${a};!excluded`],
        cwd: root,
        splitBase: (r) => r,
        isRecursive: () => true,
        skipCandidate: (candidate) => candidate.startsWith('!'),
      });
      expect(keys).toEqual([approvalTreeSearchKey(approvalDirectoryKey(a))]);
    });
  });
});
