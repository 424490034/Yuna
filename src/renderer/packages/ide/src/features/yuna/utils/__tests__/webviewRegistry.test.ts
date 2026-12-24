/**
 * webview 注册表与纯函数测试：实例归档、可见性、消息来源校验与资源地址还原。
 */

import {
  IdeWebviewRegistry,
  decodeWebviewAuthority,
  isAllowedWebviewMessageOrigin,
  resolveWebviewResourceUrl,
  rewriteWebviewResourceUrls,
} from '../../../../../../agent-chat/src/utils/webviewRegistry';

/** 构造注册条目 */
function makeEntry(id: string, kind: 'panel' | 'view', viewType: string) {
  return { id, kind, viewType, title: id, webview: { id }, visible: false };
}

describe('IdeWebviewRegistry', () => {
  it('注册后可按 id 取回实例', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('p1', 'panel', 'demo.panel'));
    expect(registry.get('p1')?.viewType).toBe('demo.panel');
  });

  it('同 id 重复注册直接报错', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('p1', 'panel', 'demo.panel'));
    expect(() => registry.add(makeEntry('p1', 'panel', 'demo.panel'))).toThrow();
  });

  it('移除后返回原条目且不再可查', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('p1', 'panel', 'demo.panel'));
    expect(registry.remove('p1')?.id).toBe('p1');
    expect(registry.get('p1')).toBeUndefined();
  });

  it('按种类过滤实例列表', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('p1', 'panel', 'demo.panel'));
    registry.add(makeEntry('v1', 'view', 'demo.view'));
    expect(registry.list('panel').map((entry) => entry.id)).toEqual(['p1']);
    expect(registry.list('view').map((entry) => entry.id)).toEqual(['v1']);
  });

  it('按视图类型检索（可限定种类）', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('v1', 'view', 'demo.view'));
    expect(registry.getByViewType('demo.view')?.id).toBe('v1');
    expect(registry.getByViewType('demo.view', 'panel')).toBeUndefined();
  });

  it('可见性变化时通知，重复同值不通知', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    registry.add(makeEntry('v1', 'view', 'demo.view'));
    const listener = jest.fn();
    registry.onChange(listener);
    registry.setVisible('v1', true);
    registry.setVisible('v1', true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(registry.get('v1')?.visible).toBe(true);
  });

  it('解除变更订阅后不再通知', () => {
    const registry = new IdeWebviewRegistry<{ id: string }>();
    const listener = jest.fn();
    const off = registry.onChange(listener);
    registry.add(makeEntry('v1', 'view', 'demo.view'));
    off();
    registry.remove('v1');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('webview 消息来源校验', () => {
  const iframeWindow = { name: 'iframe' };

  it('消息源不匹配时拒绝', () => {
    expect(
      isAllowedWebviewMessageOrigin({
        origin: 'http://localhost',
        source: { name: 'other' },
        expectedSource: iframeWindow,
        allowedOrigins: ['http://localhost'],
      }),
    ).toBe(false);
  });

  it('来源不在允许集合时拒绝', () => {
    expect(
      isAllowedWebviewMessageOrigin({
        origin: 'http://evil.example',
        source: iframeWindow,
        expectedSource: iframeWindow,
        allowedOrigins: ['http://localhost'],
      }),
    ).toBe(false);
  });

  it('源与来源都匹配时放行', () => {
    expect(
      isAllowedWebviewMessageOrigin({
        origin: 'null',
        source: iframeWindow,
        expectedSource: iframeWindow,
        allowedOrigins: ['http://localhost', 'null'],
      }),
    ).toBe(true);
  });
});

describe('webview 资源地址还原', () => {
  it('还原无授权段的 file 资源', () => {
    expect(resolveWebviewResourceUrl('https://file+.vscode-resource.vscode-cdn.net/D:/work/a.png')).toBe(
      'file:///D:/work/a.png',
    );
  });

  it('还原带授权段的 file 资源', () => {
    expect(resolveWebviewResourceUrl('https://file+server.vscode-resource.vscode-cdn.net/share/a.png')).toBe(
      'file://server/share/a.png',
    );
  });

  it('授权段十六进制编码可逆', () => {
    expect(decodeWebviewAuthority('a-0020b')).toBe('a b');
  });

  it('非 webview 资源地址原样返回', () => {
    expect(resolveWebviewResourceUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
  });

  it('支持外部解析器接管还原结果', () => {
    expect(
      resolveWebviewResourceUrl('https://file+.vscode-resource.vscode-cdn.net/D:/work/a.png', (uri) => `ide://${uri}`),
    ).toBe('ide://file:///D:/work/a.png');
  });

  it('改写 HTML 中的 webview 资源地址', () => {
    const html = '<img src="https://file+.vscode-resource.vscode-cdn.net/D:/work/a.png">';
    expect(rewriteWebviewResourceUrls(html, (url) => resolveWebviewResourceUrl(url))).toBe(
      '<img src="file:///D:/work/a.png">',
    );
  });
});
