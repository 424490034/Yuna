/**
 * webview 文档组装测试：sandbox 令牌、CSP 组装、引导脚本注入与资源地址改写。
 */

import {
  WEBVIEW_GENERIC_CSP_SOURCE,
  buildWebviewApiScript,
  buildWebviewCsp,
  buildWebviewDocument,
  buildWebviewSandbox,
} from '../../../../../../../agent-chat/src/components/webview/webviewDocument';

describe('buildWebviewSandbox', () => {
  it('缺省给出官方 sandbox 令牌全集', () => {
    expect(buildWebviewSandbox()).toBe(
      'allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-downloads',
    );
  });

  it('关闭脚本时移除 allow-scripts', () => {
    expect(buildWebviewSandbox({ allowScripts: false })).not.toContain('allow-scripts');
    expect(buildWebviewSandbox({ allowScripts: false })).toContain('allow-same-origin');
  });

  it('关闭表单时移除 allow-forms', () => {
    expect(buildWebviewSandbox({ allowForms: false })).not.toContain('allow-forms');
  });
});

describe('buildWebviewCsp', () => {
  it('缺省使用通用 CSP 源并禁止默认来源', () => {
    const csp = buildWebviewCsp({ allowScripts: true, allowForms: true });
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(WEBVIEW_GENERIC_CSP_SOURCE);
    expect(csp).toContain('form-action *');
  });

  it('关闭脚本时脚本来源为 none', () => {
    const csp = buildWebviewCsp({ allowScripts: false, allowForms: false });
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("form-action 'none'");
  });
});

describe('buildWebviewApiScript', () => {
  it('暴露 acquireVsCodeApi 并提供 getState/setState', () => {
    const script = buildWebviewApiScript({ state: { count: 1 }, parentOrigin: 'http://localhost' });
    expect(script).toContain('window.acquireVsCodeApi = acquire');
    expect(script).toContain('getState');
    expect(script).toContain('setState');
    expect(script).toContain('"count":1');
    expect(script).toContain('"http://localhost"');
  });

  it('父窗口来源为 null 串时使用通配目标', () => {
    const script = buildWebviewApiScript({ state: undefined, parentOrigin: 'null' });
    expect(script).toContain("var targetOrigin = \"*\"");
  });
});

describe('buildWebviewDocument', () => {
  it('在 head 起始处注入引导脚本', () => {
    const doc = buildWebviewDocument({
      html: '<html><head><title>x</title></head><body></body></html>',
      allowScripts: true,
      allowForms: true,
      parentOrigin: 'http://localhost',
    });
    expect(doc.indexOf('acquireVsCodeApi')).toBeLessThan(doc.indexOf('<title>x</title>'));
  });

  it('扩展未声明 CSP 时补默认 CSP', () => {
    const doc = buildWebviewDocument({
      html: '<html><head></head><body></body></html>',
      allowScripts: true,
      allowForms: true,
      parentOrigin: 'http://localhost',
    });
    expect(doc).toContain('Content-Security-Policy');
    expect(doc).toContain("default-src 'none'");
  });

  it('扩展已声明 CSP 时不重复注入', () => {
    const html =
      '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\';"></head><body></body></html>';
    const doc = buildWebviewDocument({
      html,
      allowScripts: true,
      allowForms: true,
      parentOrigin: 'http://localhost',
    });
    expect(doc.match(/content-security-policy/gi)).toHaveLength(1);
  });

  it('无 head 时补 head 承载注入内容', () => {
    const doc = buildWebviewDocument({
      html: '<html><body>hi</body></html>',
      allowScripts: true,
      allowForms: true,
      parentOrigin: 'http://localhost',
    });
    expect(doc).toContain('<head>');
    expect(doc.indexOf('acquireVsCodeApi')).toBeLessThan(doc.indexOf('<body>hi</body>'));
  });

  it('按解析器改写 HTML 中的 webview 资源地址', () => {
    const doc = buildWebviewDocument({
      html: '<html><head></head><body><img src="https://file+.vscode-resource.vscode-cdn.net/D:/a.png"></body></html>',
      allowScripts: false,
      allowForms: false,
      parentOrigin: 'http://localhost',
      resolveResourceUrl: () => 'file:///D:/a.png',
    });
    expect(doc).toContain('src="file:///D:/a.png"');
  });

  it('无标题时注入标题并转义', () => {
    const doc = buildWebviewDocument({
      html: '<html><head></head><body></body></html>',
      title: '<Demo & Panel>',
      allowScripts: false,
      allowForms: false,
      parentOrigin: 'http://localhost',
    });
    expect(doc).toContain('<title>&lt;Demo &amp; Panel&gt;</title>');
  });
});
