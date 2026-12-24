/**
 * 受信分发清单资源的解析、校验与运行时注入测试。
 *
 * @jest-environment node
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  loadLocalLlmTrustedDistribution,
  loadLocalLlmTrustedDistributionFromApp,
  parseLocalLlmModuleDistribution,
  resolveLocalLlmTrustedDistributionPath,
} from '../LocalLlmTrustedDistribution';
import type { CreateLocalLlmServiceOptions, LocalLlmService } from '../LocalLlmService';
import { createLocalLlmRuntimeService } from '../LocalLlmServiceRuntime';

// 构造合法分发清单的工具
function validDistribution(): {
  schemaVersion: 1;
  entries: Array<{
    moduleId: string;
    moduleVersion: string;
    platform: string;
    arch: string;
    files: Array<{ path: string; sha256: string; urls: string[] }>;
  }>;
} {
  return {
    schemaVersion: 1,
    entries: [
      {
        moduleId: 'developer.local-llm',
        moduleVersion: '1.0.0',
        platform: 'win32',
        arch: 'x64',
        files: [
          {
            path: 'bin/engine.exe',
            sha256: 'a'.repeat(64),
            urls: ['https://example.com/engine.exe'],
          },
        ],
      },
    ],
  };
}

describe('LocalLlmTrustedDistribution', () => {
  it('解析合法分发清单并保留文件列表', () => {
    const parsed = parseLocalLlmModuleDistribution(validDistribution());
    expect(parsed).not.toBeNull();
    expect(parsed?.entries[0]?.moduleId).toBe('developer.local-llm');
    expect(parsed?.entries[0]?.files[0]?.urls).toEqual(['https://example.com/engine.exe']);
  });

  it('非法结构或字段返回 null', () => {
    const cases: unknown[] = [
      null,
      {},
      { ...validDistribution(), schemaVersion: 2 },
      { ...validDistribution(), unknown: true },
      { schemaVersion: 1, entries: [{ ...validDistribution().entries[0], moduleId: 'Bad Id' }] },
      { schemaVersion: 1, entries: [{ ...validDistribution().entries[0], moduleVersion: 'v1' }] },
      { schemaVersion: 1, entries: [{ ...validDistribution().entries[0], platform: 'macos' }] },
      { schemaVersion: 1, entries: [{ ...validDistribution().entries[0], arch: 'x86' }] },
      { schemaVersion: 1, entries: [{ ...validDistribution().entries[0], files: [] }] },
      {
        schemaVersion: 1,
        entries: [{ ...validDistribution().entries[0], files: [{ path: '../escape', sha256: 'a'.repeat(64), urls: ['https://example.com/a'] }] }],
      },
      {
        schemaVersion: 1,
        entries: [{ ...validDistribution().entries[0], files: [{ path: 'bin/a.exe', sha256: 'xyz', urls: ['https://example.com/a'] }] }],
      },
      {
        schemaVersion: 1,
        entries: [{ ...validDistribution().entries[0], files: [{ path: 'bin/a.exe', sha256: 'a'.repeat(64), urls: [] }] }],
      },
      {
        schemaVersion: 1,
        entries: [{ ...validDistribution().entries[0], files: [{ path: 'bin/a.exe', sha256: 'a'.repeat(64), urls: ['ftp://example.com/a'] }] }],
      },
      {
        schemaVersion: 1,
        entries: [{ ...validDistribution().entries[0], files: [{ path: 'bin/a.exe', sha256: 'a'.repeat(64), urls: ['https://user:pass@example.com/a'] }] }],
      },
    ];
    for (const item of cases) {
      expect(parseLocalLlmModuleDistribution(item)).toBeNull();
    }
  });

  it('拒绝重复文件路径与重复分发目标', () => {
    const base = validDistribution();
    const file = base.entries[0].files[0];
    expect(
      parseLocalLlmModuleDistribution({
        ...base,
        entries: [{ ...base.entries[0], files: [file, file] }],
      }),
    ).toBeNull();
    expect(
      parseLocalLlmModuleDistribution({
        schemaVersion: 1,
        entries: [base.entries[0], base.entries[0]],
      }),
    ).toBeNull();
  });

  it('按运行时信息解析开发态与打包态路径', () => {
    expect(
      resolveLocalLlmTrustedDistributionPath({
        appPath: 'C:/app',
        isPackaged: false,
      }),
    ).toBe('C:/app\\resources\\local-llm\\module-distribution.json');
    expect(
      resolveLocalLlmTrustedDistributionPath({
        appPath: 'C:/app',
        isPackaged: true,
        resourcesPath: 'C:/resources',
      }),
    ).toBe('C:/resources\\resources\\local-llm\\module-distribution.json');
  });

  it('读取非法 JSON、缺失资源或读取失败时返回 null', () => {
    expect(loadLocalLlmTrustedDistribution({ filePath: 'x', readFile: () => '{bad' })).toBeNull();
    expect(loadLocalLlmTrustedDistribution({ filePath: 'x', readFile: () => '' })).toBeNull();
    expect(
      loadLocalLlmTrustedDistribution({
        filePath: 'x',
        readFile: () => {
          throw new Error('ENOENT');
        },
      }),
    ).toBeNull();
  });

  it('从资源目录加载分发清单', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'local-llm-dist-'));
    try {
      const dir = path.join(root, 'resources', 'local-llm');
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, 'module-distribution.json'),
        JSON.stringify(validDistribution()),
        'utf8',
      );
      const loaded = loadLocalLlmTrustedDistributionFromApp({
        appPath: root,
        isPackaged: false,
      });
      expect(loaded?.entries).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('运行时把受信分发清单注入服务工厂', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'local-llm-runtime-dist-'));
    try {
      const dir = path.join(root, 'resources', 'local-llm');
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, 'module-distribution.json'),
        JSON.stringify(validDistribution()),
        'utf8',
      );
      const calls: CreateLocalLlmServiceOptions[] = [];
      createLocalLlmRuntimeService({
        userDataDir: path.join(root, 'user-data'),
        isPackaged: false,
        appPath: root,
        createService: (options) => {
          calls.push(options);
          return {} as LocalLlmService;
        },
      });
      expect(calls[0]?.distribution?.entries).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
