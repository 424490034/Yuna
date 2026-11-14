import { buildTaskPrefill } from '../prefill';
import type { TaskRequestPrefill } from '../../../../../apis/aria2/query';

/** 构造预填数据 */
const createPrefill = (
  overrides: Partial<TaskRequestPrefill> = {},
): TaskRequestPrefill => ({
  url: 'https://example.com/demo.zip',
  dir: 'C:/downloads',
  filename: 'demo.zip',
  split: 8,
  header: [],
  proxy: null,
  userAgent: null,
  referer: null,
  ...overrides,
});

describe('buildTaskPrefill', () => {
  it('回填基础字段与代理', () => {
    const prefill = buildTaskPrefill(
      createPrefill({ proxy: 'http://127.0.0.1:7890' }),
    );

    expect(prefill).toMatchObject({
      url: 'https://example.com/demo.zip',
      dir: 'C:/downloads',
      filename: 'demo.zip',
      split: 8,
      allProxy: 'http://127.0.0.1:7890',
    });
  });

  it('从请求头拆分 Cookie 与 Authorization 并保留自定义头', () => {
    const prefill = buildTaskPrefill(
      createPrefill({
        header: [
          'Cookie: token=abc',
          'Authorization: Bearer xyz',
          'X-Token: value',
        ],
      }),
    );

    expect(prefill.cookie).toBe('token=abc');
    expect(prefill.authorization).toBe('Bearer xyz');
    expect(prefill.headers).toBe('X-Token: value');
  });

  it('独立字段缺失时从请求头读取 User-Agent 与 Referer', () => {
    const prefill = buildTaskPrefill(
      createPrefill({
        header: [
          'User-Agent: demo-agent',
          'Referer: https://example.com',
        ],
      }),
    );

    expect(prefill.userAgent).toBe('demo-agent');
    expect(prefill.referer).toBe('https://example.com');
    expect(prefill.headers).toBeUndefined();
  });

  it('优先使用独立字段中的 User-Agent 与 Referer', () => {
    const prefill = buildTaskPrefill(
      createPrefill({
        header: ['User-Agent: header-agent', 'Referer: header-referer'],
        userAgent: 'field-agent',
        referer: 'field-referer',
      }),
    );

    expect(prefill.userAgent).toBe('field-agent');
    expect(prefill.referer).toBe('field-referer');
  });

  it('空值不写入预填字段', () => {
    const prefill = buildTaskPrefill(
      createPrefill({ dir: '', filename: '', split: null }),
    );

    expect(prefill.dir).toBeUndefined();
    expect(prefill.filename).toBeUndefined();
    expect(prefill.split).toBeUndefined();
  });
});
