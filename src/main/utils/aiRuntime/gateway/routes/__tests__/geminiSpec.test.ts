// info /v1beta gemini 路由解析纯函数测试（antigravity 地址归一化 + 方法合法性 + 哨兵防线）

import { buildGeminiRequestSpec, parseModelMethod } from '../geminiSpec';

describe('parseModelMethod', () => {
  it('按最后一个冒号拆分 model 与 method', () => {
    expect(parseModelMethod('p1:gemini-2.5-flash:generateContent')).toEqual({
      model: 'p1:gemini-2.5-flash',
      method: 'generateContent',
    });
  });

  it('无冒号分隔返回 null', () => {
    expect(parseModelMethod('just-a-model')).toBeNull();
  });

  it('model 段携带哨兵后缀时剥离', () => {
    expect(parseModelMethod('p1:m@yuan:generateContent')).toEqual({
      model: 'p1:m',
      method: 'generateContent',
    });
  });
});

describe('buildGeminiRequestSpec - antigravity 地址归一化', () => {
  it('gemini-api 自定义路径（providerId/models/model）还原为 providerId:model 地址', () => {
    // info antigravity 以 --model gemini-api://<providerId>/models/<model> 启动，
    // info SDK 请求路径为 /v1beta/models/<providerId>/models/<model>:<method>
    const spec = buildGeminiRequestSpec('p1/models/gemini-2.5-flash:generateContent');
    expect(spec).toEqual({
      model: 'p1:gemini-2.5-flash',
      method: 'generateContent',
      streaming: false,
    });
  });

  it('流式方法标记 streaming', () => {
    const spec = buildGeminiRequestSpec('p1/models/m:streamGenerateContent');
    expect(spec?.streaming).toBe(true);
  });

  it('不支持的方法返回 null', () => {
    expect(buildGeminiRequestSpec('p1/models/m:embedContent')).toBeNull();
  });

  it('无 /models/ 分隔的普通地址原样路由', () => {
    expect(buildGeminiRequestSpec('p1:m:generateContent')).toEqual({
      model: 'p1:m',
      method: 'generateContent',
      streaming: false,
    });
  });

  it('嵌套模型 id 含 /models/ 时仅按首个分隔拆分', () => {
    const spec = buildGeminiRequestSpec('p1/models/x/models/y:generateContent');
    expect(spec?.model).toBe('p1:x/models/y');
  });

  it('providerId 段含冒号时保持原样（后续路由拒绝）', () => {
    const spec = buildGeminiRequestSpec('a:b/models/m:generateContent');
    // info providerId "a:b" 含冒号无法唯一拆分，归一化原样保留交由路由侧处理
    expect(spec?.model).toBe('a:b/models/m');
  });
});
