/**
 * @jest-environment node
 */
// info P2 接线证据：system 前缀锚点与 MCP roster 稳定写入真实装配/重入路径。

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 主轮服务源码 */
const serviceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

describe('P2 system 前缀稳定接线', () => {
  it('MCP roster 不进入 system 稳定段（只走工具段/发现入口）', () => {
    expect(serviceSource).toContain('includeMcpRoster: false');
  });

  it('重入轮复用冻结锚点，不重写基座与稳定追加段', () => {
    expect(serviceSource).toContain('readAnchoredBaseLayout(options.systemPrefixAnchor)');
    expect(serviceSource).toContain('stableAppendForHead = options.systemPrefixAnchor.stableAppend');
    expect(serviceSource).toContain('createSystemPromptPrefixAnchor({');
  });

  it('自动重试/溢出/回退重入均透传同一锚点', () => {
    const anchoredReentries = serviceSource.match(/systemPrefixAnchor,/g) ?? [];
    expect(anchoredReentries.length).toBeGreaterThanOrEqual(4);
    expect(serviceSource).toContain('...(systemPrefixAnchor ? { systemPrefixAnchor } : {})');
  });
});
