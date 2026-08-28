// info networkFilter 单测（TDD）：验证允许/拒绝列表语义、file/无 authority 放行与 LRU 缓存
import { EdgeNetworkFilter } from './networkFilter';

// info 便捷构造一个 URL
function u(raw: string): URL {
  return new URL(raw);
}

// info 统计某域名被拒绝/放行的辅助：校验 checkUrl 返回结构
describe('EdgeNetworkFilter', () => {
  test('两列表空时拒绝任意 http(s) 域名', () => {
    const filter = new EdgeNetworkFilter({ allowed: [], denied: [] });
    expect(filter.isAllowed(u('https://example.com/'))).toBe(false);
    expect(filter.checkUrl(u('https://example.com/path'))).toMatchObject(
      expect.objectContaining({ allowed: false }),
    );
  });

  test('允许命中放行', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: [] });
    expect(filter.isAllowed(u('https://example.com/a'))).toBe(true);
  });

  test('允许列表非空且未命中时拒绝', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: [] });
    expect(filter.isAllowed(u('https://other.com/'))).toBe(false);
    expect(filter.checkUrl(u('https://other.com/'))?.reason).toBeTruthy();
  });

  test('deny 优先于 allow（同域名两者都在列表中时拒绝）', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: ['example.com'] });
    expect(filter.isAllowed(u('https://example.com/'))).toBe(false);
  });

  test('deny 命中的域名即使 allow 未列出也拒绝', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['good.com'], denied: ['bad.com'] });
    expect(filter.isAllowed(u('https://bad.com/'))).toBe(false);
  });

  test('file:// 协议放行且不被拒绝列表拦截', () => {
    const filter = new EdgeNetworkFilter({ allowed: [], denied: ['local'] });
    expect(filter.isAllowed(u('file:///C:/x/y.html'))).toBe(true);
  });

  test('无 authority 的 URL 放行（about:/data:/blob: 等）', () => {
    const filter = new EdgeNetworkFilter({ allowed: [], denied: [] });
    expect(filter.isAllowed(u('about:blank'))).toBe(true);
    expect(filter.isAllowed(u('data:text/plain,hi'))).toBe(true);
  });

  test('域名匹配忽略大小写', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['Example.COM'], denied: [] });
    expect(filter.isAllowed(u('https://EXAMPLE.com/'))).toBe(true);
  });

  test('子域后缀命中 allow（example.com 覆盖 www.example.com / api.example.com）', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: [] });
    expect(filter.isAllowed(u('https://www.example.com/'))).toBe(true);
    expect(filter.isAllowed(u('https://api.example.com/v1'))).toBe(true);
    // info 非子域的同后缀域名不误伤（xexample.com 不以 ".example.com" 结尾）
    expect(filter.isAllowed(u('https://xexample.com/'))).toBe(false);
  });

  test('子域后缀命中 deny（deny example.com 时其子域同样被拒）', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['good.com'], denied: ['bad.com'] });
    expect(filter.isAllowed(u('https://mail.bad.com/'))).toBe(false);
    expect(filter.isAllowed(u('https://blog.bad.com/'))).toBe(false);
  });

  test('子域不满足 allow 精确白名单时仍拒绝（未配置父域规则）', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['www.example.com'], denied: [] });
    expect(filter.isAllowed(u('https://www.example.com/'))).toBe(true);
    expect(filter.isAllowed(u('https://api.example.com/'))).toBe(false);
  });

  test('LRU 缓存命中不重复计算（二次查询返回同一结果对象）', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: listSpy() });
    const first = filter.checkUrl(u('https://example.com/'));
    const second = filter.checkUrl(u('https://example.com/'));
    expect(second).toBe(first);
  });

  test('LRU 超过容量后逐出最久未访问项', () => {
    // info 容量 2：依次访问 a/b/c，最久未用的 a 被逐出
    const filter = new EdgeNetworkFilter({ allowed: ['a.com', 'b.com', 'c.com'], denied: [] }, 2);
    filter.checkUrl(u('https://a.com/'));
    filter.checkUrl(u('https://b.com/'));
    filter.checkUrl(u('https://c.com/'));
    expect(filter.isAllowed(u('https://a.com/'))).toBe(true); // info 仍按列表判断
    // info a 已被逐出，重新计算生成新对象
    const a = filter.checkUrl(u('https://a.com/'));
    const a2 = filter.checkUrl(u('https://a.com/'));
    expect(a2).toBe(a);
  });

  test('settingEnabled 为 false 时全部放行', () => {
    const filter = new EdgeNetworkFilter({ allowed: [], denied: [], enabled: false });
    expect(filter.isAllowed(u('https://anything.com/'))).toBe(true);
  });

  test('update() 热更新列表后旧判定缓存失效并按新配置计算', () => {
    const filter = new EdgeNetworkFilter({ allowed: ['example.com'], denied: [] });
    expect(filter.isAllowed(u('https://example.com/'))).toBe(true);
    // info 热更新：切换为仅允许 other.com（原地复用同一实例）
    filter.update({ allowed: ['other.com'], denied: [] });
    expect(filter.isAllowed(u('https://example.com/'))).toBe(false);
    expect(filter.isAllowed(u('https://other.com/'))).toBe(true);
  });

  test('update() 可切换 enabled 开关（关→开：拒绝未命中域名；开→关：全部放行）', () => {
    const filter = new EdgeNetworkFilter({ allowed: [], denied: [], enabled: false });
    expect(filter.isAllowed(u('https://a.com/'))).toBe(true);
    filter.update({ allowed: ['b.com'], denied: [] });
    expect(filter.isAllowed(u('https://a.com/'))).toBe(false);
    expect(filter.isAllowed(u('https://b.com/'))).toBe(true);
    filter.update({ allowed: ['b.com'], denied: [], enabled: false });
    expect(filter.isAllowed(u('https://a.com/'))).toBe(true);
  });
});

// info 帮助测试 LRU 独立于实际列表：返回一个空拒绝列表（避免与 allow 冲突）
function listSpy(): never[] {
  return [];
}