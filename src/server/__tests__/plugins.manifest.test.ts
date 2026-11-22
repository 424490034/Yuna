/** @jest-environment node */
import { parseHeadlessManifest } from '../core/plugins/manifest';
import {
  assertUrlAllowedByHostPermissions,
  hostPermissionRisk,
  parseHostPermissions,
} from '../../main/utils/downloadPlugins/external/hostPermissions';
import {
  createManifest,
} from './helpers/pluginFixtures';

describe('headless plugin manifest', () => {
  it('解析命令命名空间、public 默认关闭与 schema', () => {
    const manifest = parseHeadlessManifest(
      createManifest({
        commands: [
          {
            id: 'echo',
            title: '回显',
            params: {
              type: 'object',
              properties: {
                text: { type: 'string', maxLength: 32 },
              },
              required: ['text'],
              additionalProperties: false,
            },
            result: {
              type: 'object',
              properties: {
                text: { type: 'string' },
              },
              required: ['text'],
              additionalProperties: false,
            },
          },
        ],
      }),
    );
    expect(manifest.commands?.[0].public).toBe(false);
    expect(manifest.commands?.[0].params?.type).toBe('object');
    expect(manifest.commands?.[0].result?.type).toBe('object');
  });

  it('拒绝未知命令字段与非法 public', () => {
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [{ id: 'echo', title: '回显', expose: true }],
        }),
      ),
    ).toThrow('未知字段');
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [{ id: 'echo', title: '回显', public: 'yes' }],
        }),
      ),
    ).toThrow('public');
  });

  it('拒绝非法 schema 与危险属性', () => {
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [
            {
              id: 'echo',
              title: '回显',
              params: { type: 'object', unknown: true },
            },
          ],
        }),
      ),
    ).toThrow('未知字段');
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [
            {
              id: 'echo',
              title: '回显',
              params: {
                type: 'object',
                properties: {
                  constructor: { type: 'string' },
                },
              },
            },
          ],
        }),
      ),
    ).toThrow('危险属性');
  });

  it('解析任务操作并与桌面清单校验保持一致', () => {
    const manifest = parseHeadlessManifest(
      createManifest({
        commands: [{ id: 'inspect', title: '检查任务' }],
        operations: [
          {
            id: 'inspect-task',
            title: '检查任务',
            command: 'inspect',
            statuses: ['active', 'complete'],
            params: {
              type: 'object',
              properties: { note: { type: 'string', maxLength: 120 } },
              required: ['note'],
              additionalProperties: false,
            },
          },
        ],
      }),
    );
    expect(manifest.operations?.[0].command).toBe('inspect');
    expect(manifest.operations?.[0].params?.required).toEqual(['note']);
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            { id: 'inspect-task', title: '检查任务', command: 'missing' },
          ],
        }),
      ),
    ).toThrow('命令不存在');
    expect(() =>
      parseHeadlessManifest(
        createManifest({
          commands: [{ id: 'inspect', title: '检查任务' }],
          operations: [
            {
              id: 'inspect-task',
              title: '检查任务',
              command: 'inspect',
              statuses: ['unknown'],
            },
          ],
        }),
      ),
    ).toThrow('任务状态');
  });

  it('校验 hostPermissions 与 engines', () => {
    const manifest = parseHeadlessManifest(
      createManifest({
        hostPermissions: ['https://example.com/download/*'],
        engines: { yuna: '>=0.0.1' },
      }),
    );
    expect(manifest.hostPermissions).toEqual([
      'https://example.com/download/*',
    ]);
    expect(manifest.engines?.yuna).toBe('>=0.0.1');
    expect(() => parseHostPermissions(['file:///etc/passwd'])).toThrow();
    expect(() =>
      parseHeadlessManifest(
        createManifest({ engines: { yuna: 'latest' } }),
      ),
    ).toThrow('semver');
  });

  it('按网络作用域强制校验地址与风险等级', () => {
    const patterns = ['https://example.com/files/*'];
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://example.com/files/a.bin'),
      ),
    ).not.toThrow();
    expect(() =>
      assertUrlAllowedByHostPermissions(
        patterns,
        new URL('https://example.com/other/a.bin'),
      ),
    ).toThrow('网络作用域');
    expect(hostPermissionRisk(['<all_urls>'])).toBe('high');
    expect(hostPermissionRisk(['https://*.example.com/*'])).toBe('medium');
  });
});
