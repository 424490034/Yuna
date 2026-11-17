/**
 * @jest-environment node
 */
// info MCP 请求头合并策略单元测试
// info 覆盖大小写不敏感覆盖、三级来源优先级、凭据头互斥与日志安全

import {
  describeMcpHeaderNames,
  isCredentialHeaderName,
  mergeMcpHeaders,
  splitConfiguredHeaders,
} from '../mcpHttpHeadersCore';

// info 判断头名是否属于凭据族
describe('isCredentialHeaderName', () => {
  it('识别常见凭据头且大小写不敏感', () => {
    expect(isCredentialHeaderName('Authorization')).toBe(true);
    expect(isCredentialHeaderName('x-api-key')).toBe(true);
    expect(isCredentialHeaderName('X-API-KEY')).toBe(true);
    expect(isCredentialHeaderName('proxy-authorization')).toBe(true);
  });

  it('普通业务头不视为凭据头', () => {
    expect(isCredentialHeaderName('X-Tenant')).toBe(false);
    expect(isCredentialHeaderName('Content-Type')).toBe(false);
  });
});

// info 拆分用户配置头：凭据类进入认证桶，其余进入静态桶
describe('splitConfiguredHeaders', () => {
  it('分离静态头与认证头并保留原始大小写', () => {
    const result = splitConfiguredHeaders({
      Authorization: 'Bearer token',
      'x-api-key': 'key-1',
      'X-Tenant': 'tenant-1',
    });
    expect(result.authHeaders).toEqual({
      Authorization: 'Bearer token',
      'x-api-key': 'key-1',
    });
    expect(result.staticHeaders).toEqual({ 'X-Tenant': 'tenant-1' });
  });

  it('空输入返回两个空对象', () => {
    expect(splitConfiguredHeaders()).toEqual({ staticHeaders: {}, authHeaders: {} });
  });
});

// info 三级来源优先级：请求级 > 认证级 > 静态级
describe('mergeMcpHeaders 优先级', () => {
  it('请求级头大小写不敏感覆盖静态与认证头', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { 'Content-Type': 'text/plain', 'X-Tenant': 'static' },
      authHeaders: { Authorization: 'Bearer auth' },
      requestHeaders: { 'CONTENT-TYPE': 'application/json', 'Mcp-Session-Id': 's-1' },
    });
    expect(result.headers['CONTENT-TYPE']).toBe('application/json');
    expect(result.headers['Content-Type']).toBeUndefined();
    expect(result.headers['X-Tenant']).toBe('static');
    expect(result.headers.Authorization).toBe('Bearer auth');
    expect(result.headers['Mcp-Session-Id']).toBe('s-1');
    expect(result.droppedCredentialHeaders).toEqual([]);
  });

  it('认证级凭据头覆盖同名静态凭据头', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { authorization: 'Bearer static' },
      authHeaders: { Authorization: 'Bearer auth' },
    });
    expect(result.headers.Authorization).toBe('Bearer auth');
    expect(result.headers.authorization).toBeUndefined();
  });

  it('同级同名头后者覆盖前者', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { 'X-Tenant': 'first', 'x-tenant': 'second' },
    });
    expect(result.headers['x-tenant']).toBe('second');
  });
});

// info 凭据头互斥：同一目标域只保留最高优先级的单个凭据头，代理域独立保留
describe('mergeMcpHeaders 凭据互斥', () => {
  it('认证级凭据覆盖并丢弃静态级的不同凭据头', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { Authorization: 'Bearer static' },
      authHeaders: { 'X-API-Key': 'auth-key' },
    });
    expect(result.headers['X-API-Key']).toBe('auth-key');
    expect(result.headers.Authorization).toBeUndefined();
    expect(result.droppedCredentialHeaders).toEqual(['Authorization']);
  });

  it('代理凭据与目标域凭据独立保留，仅同一目标域内互斥', () => {
    const result = mergeMcpHeaders({
      authHeaders: {
        Authorization: 'Bearer auth',
        'Proxy-Authorization': 'Basic proxy',
        'X-Api-Key': 'key-1',
      },
    });
    expect(result.headers.Authorization).toBe('Bearer auth');
    expect(result.headers['Proxy-Authorization']).toBe('Basic proxy');
    expect(result.headers['X-Api-Key']).toBeUndefined();
    expect(result.droppedCredentialHeaders).toEqual(['X-Api-Key']);
  });

  it('请求级目标域凭据不淘汰独立的代理凭据', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { 'Proxy-Authorization': 'Basic proxy' },
      requestHeaders: { Authorization: 'Bearer request', 'X-Api-Key': 'request-key' },
    });
    expect(result.headers.Authorization).toBe('Bearer request');
    expect(result.headers['Proxy-Authorization']).toBe('Basic proxy');
    expect(result.headers['X-Api-Key']).toBeUndefined();
    expect(result.droppedCredentialHeaders).toEqual(['X-Api-Key']);
  });

  it('代理域凭据不参与目标域优先级比较', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { 'Proxy-Authorization': 'Basic static-proxy' },
      authHeaders: { 'Proxy-Authorization': 'Basic auth-proxy' },
      requestHeaders: { Authorization: 'Bearer request' },
    });
    expect(result.headers['Proxy-Authorization']).toBe('Basic auth-proxy');
    expect(result.headers.Authorization).toBe('Bearer request');
    expect(result.droppedCredentialHeaders).toEqual([]);
  });

  it('请求级凭据覆盖并丢弃认证级与静态级凭据头', () => {
    const result = mergeMcpHeaders({
      staticHeaders: { 'X-API-Key': 'static-key' },
      authHeaders: { Authorization: 'Bearer auth' },
      requestHeaders: { 'x-api-key': 'request-key' },
    });
    expect(result.headers).toEqual({ 'x-api-key': 'request-key' });
    expect(result.droppedCredentialHeaders).toEqual(['Authorization']);
  });

  it('同一来源出现多个凭据头时按固定顺序保留一个', () => {
    const result = mergeMcpHeaders({
      authHeaders: { 'x-api-key': 'key', Authorization: 'Bearer auth' },
    });
    expect(result.headers.Authorization).toBe('Bearer auth');
    expect(result.headers['x-api-key']).toBeUndefined();
    expect(result.droppedCredentialHeaders).toEqual(['x-api-key']);
  });
});

// info 日志只输出头名，不携带密钥值
describe('describeMcpHeaderNames', () => {
  it('仅返回排序后的头名', () => {
    const names = describeMcpHeaderNames({
      'X-Tenant': 'tenant',
      Authorization: 'Bearer super-secret-token',
      'x-api-key': 'secret-key',
    });
    expect(names).toEqual(['Authorization', 'x-api-key', 'X-Tenant']);
    expect(names.join(',')).not.toContain('super-secret-token');
    expect(names.join(',')).not.toContain('secret-key');
  });
});
