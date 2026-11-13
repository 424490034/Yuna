/** 压缩请求头合并：大小写不敏感覆盖与凭据头互斥 */
import { mergeCompactionHeaders } from '../compactionHeaderMergeCore';

describe('compactionHeaderMergeCore', () => {
  it('同名头大小写不敏感覆盖，自定义值优先', () => {
    const merged = mergeCompactionHeaders(
      { 'content-type': 'application/json', 'x-scope': 'default' },
      { 'Content-Type': 'application/json; charset=utf-8', 'X-Scope': 'custom' },
    );
    expect(merged['Content-Type']).toBe('application/json; charset=utf-8');
    expect(merged['X-Scope']).toBe('custom');
    expect(Object.keys(merged).filter((key) => key.toLowerCase() === 'content-type')).toHaveLength(1);
    expect(Object.keys(merged).filter((key) => key.toLowerCase() === 'x-scope')).toHaveLength(1);
  });

  it('自定义 Authorization 替换默认凭据头且不与 bearer 并存', () => {
    const merged = mergeCompactionHeaders(
      { authorization: 'Bearer default-token', 'x-api-key': 'sk-default' },
      { Authorization: 'Bearer gateway-token' },
    );
    expect(merged.Authorization).toBe('Bearer gateway-token');
    expect(merged.authorization).toBeUndefined();
    expect(merged['x-api-key']).toBeUndefined();
  });

  it('自定义 x-api-key 替换默认 bearer', () => {
    const merged = mergeCompactionHeaders(
      { authorization: 'Bearer default-token' },
      { 'X-API-Key': 'sk-custom' },
    );
    expect(merged['X-API-Key']).toBe('sk-custom');
    expect(merged.authorization).toBeUndefined();
  });

  it('未提供自定义头时保留默认头', () => {
    const merged = mergeCompactionHeaders({ 'x-a': '1', 'x-b': '2' });
    expect(merged).toEqual({ 'x-a': '1', 'x-b': '2' });
  });
});
