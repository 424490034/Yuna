/** 独立窗口加载地址构造单测：验证打开参数落位（search 段）与 hash 固定路由 */
import { buildYunaWindowUrl } from '../yunaWindowUrl';

/** 解析生成地址的查询参数 */
function searchOf(url: string): URLSearchParams {
  return new URLSearchParams(new URL(url).search);
}

describe('buildYunaWindowUrl', () => {
  it('把打开参数写入 query（search 段），hash 固定为 #/yuna', () => {
    const url = buildYunaWindowUrl('http://127.0.0.1:3000/packages/ide/ide.html', {
      yunaWinId: 'w-1',
      surface: 'agent',
      blank: true,
      bootAnim: '1',
      bootAnimParam: 'bootAnim',
      extraParams: { terminalWindow: '1', projectPath: 'D:\\work\\proj' },
    });
    const parsed = new URL(url);
    const search = searchOf(url);

    expect(parsed.hash).toBe('#/yuna');
    expect(search.get('yunaWinId')).toBe('w-1');
    expect(search.get('surface')).toBe('agent');
    expect(search.get('blank')).toBe('1');
    expect(search.get('bootAnim')).toBe('1');
    expect(search.get('terminalWindow')).toBe('1');
    // Windows 路径经 URL 编码写入 search 段，渲染层 URLSearchParams 解码后应还原原值
    expect(search.get('projectPath')).toBe('D:\\work\\proj');
  });

  it('省略可选参数时不写入对应 query，hash 仍固定', () => {
    const url = buildYunaWindowUrl('http://127.0.0.1:3000/packages/ide/ide.html', {
      yunaWinId: 'w-2',
      bootAnimParam: 'bootAnim',
    });
    const search = searchOf(url);

    expect(search.get('yunaWinId')).toBe('w-2');
    expect(search.has('surface')).toBe(false);
    expect(search.has('blank')).toBe(false);
    expect(search.has('bootAnim')).toBe(false);
    expect(new URL(url).hash).toBe('#/yuna');
  });

  it('支持本地 LLM 管理窗口的 hash 路由且不影响其他窗口', () => {
    const url = buildYunaWindowUrl('http://127.0.0.1:3000/packages/ide/ide.html', {
      yunaWinId: 'w-3',
      bootAnimParam: 'bootAnim',
      route: '/local-llm',
    });
    expect(new URL(url).hash).toBe('#/local-llm');
    expect(searchOf(url).get('yunaWinId')).toBe('w-3');
  });

  it('非法路由值回退既有布局路由', () => {
    const url = buildYunaWindowUrl('http://127.0.0.1:3000/packages/ide/ide.html', {
      yunaWinId: 'w-4',
      bootAnimParam: 'bootAnim',
      route: 'javascript:alert(1)',
    });
    expect(new URL(url).hash).toBe('#/yuna');
  });
});
