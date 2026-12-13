/**
 * @jest-environment node
 */
// info 扣留页面识别测试：PDF 查看器/其他扩展页/浏览器页/他扩展 frame 分类，以及描述脱敏
import {
  PDF_FETCH_HINT,
  describeWithheldPage,
  detachedToPage,
  withheldPage,
} from '../browserWithheld';
import { selectWithheldRelayTabs } from '../browserRelayTabs';

/** Chrome PDF 查看器扩展 id */
const PDF_ID = 'mhjfbmdgcfjbbpaeojofohoefgiehjai';

describe('browserWithheld 分类', () => {
  it('按 scheme 识别 PDF 查看器、其他扩展页与浏览器页', () => {
    expect(withheldPage(`chrome-extension://${PDF_ID}/index.html`)?.kind).toBe('pdf');
    expect(withheldPage('chrome-extension://abcdefghijklmnop/page.html')?.kind).toBe('extension');
    expect(withheldPage('chrome://settings/')?.kind).toBe('browser');
    expect(withheldPage('devtools://devtools/bundled/inspector.html')?.kind).toBe('browser');
  });

  it('普通页面无拒绝报文时不扣留，外扩展 frame 拒绝报文归 frame/pdf', () => {
    expect(withheldPage('https://example.com/')).toBeUndefined();
    expect(withheldPage('https://example.com/', 'ok')).toBeUndefined();
    const refusal = 'Cannot access a chrome-extension:// URL of different extension';
    expect(withheldPage('https://example.com/', refusal)?.kind).toBe('frame');
    expect(withheldPage('https://example.com/a.pdf', refusal)?.kind).toBe('pdf');
    // info 拒绝报文含 PDF 查看器扩展 id 时也归 pdf
    expect(withheldPage('https://example.com/', `chrome-extension:// URL of different extension ${PDF_ID}`)?.kind).toBe('pdf');
  });

  it('detachedToPage 仅凭 url 判断', () => {
    expect(detachedToPage(undefined)).toBeUndefined();
    expect(detachedToPage('https://example.com/a.pdf')?.kind).toBe('pdf');
    expect(detachedToPage('blob:https://example.com/abc')?.kind).toBe('pdf');
    expect(detachedToPage('https://example.com/')).toBeUndefined();
  });

  it('描述文案去掉查询与片段，避免泄露签名令牌', () => {
    const text = describeWithheldPage({ kind: 'pdf', url: 'https://x.test/doc.pdf?token=secret#frag' });
    expect(text).toContain('PDF viewer');
    expect(text).toContain('https://x.test/doc.pdf');
    expect(text).not.toContain('secret');
    expect(describeWithheldPage({ kind: 'extension', url: 'chrome-extension://abc/x' })).toContain("another extension's page");
    expect(describeWithheldPage({ kind: 'browser', url: 'chrome://settings/' })).toContain("browser's own page");
    expect(describeWithheldPage({ kind: 'frame', url: 'https://y.test/' })).toContain('another extension');
    expect(PDF_FETCH_HINT).toContain('fetchFile');
  });

  it('从 relay 标签快照中筛出扣留页面', () => {
    const tabs = selectWithheldRelayTabs([
      { id: 'a', type: 'page', url: 'chrome-extension://abcdefghijklmnop/p.html' },
      { id: 'b', type: 'page', url: 'https://example.com/' },
      { id: 'c', type: 'page', url: 'chrome://settings/' },
      null,
    ]);
    expect(tabs.map((tab) => tab.id)).toEqual(['a', 'c']);
    expect(tabs[0]!.withholds.kind).toBe('extension');
    expect(tabs[1]!.withholds.kind).toBe('browser');
    expect(selectWithheldRelayTabs({ not: 'array' })).toEqual([]);
  });
});
