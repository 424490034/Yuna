// info 各厂商 Provider 扩展注册测试

import { extensionRegistry } from '../ExtensionRegistry';

// info 导入所有扩展（触发注册，仅执行一次）
import '../amazonBedrock';
import '../googleVertex';
import '../groq';
import '../perplexity';
import '../together';
import '../mistral';
import '../huggingface';
import '../cerebras';
import '../bytedance';

describe('Provider Extensions Registration', () => {
  // info 注意：side-effect import 只在模块首次加载时执行一次
  // info 因此不在 beforeEach 中清空注册表，而是直接验证导入后的状态

  // info 所有厂商扩展应正确注册
  it('should register all vendor extensions', () => {
    const names = extensionRegistry.getAllPrimaryNames();
    expect(names).toContain('amazon-bedrock');
    expect(names).toContain('google-vertex');
    expect(names).toContain('groq');
    expect(names).toContain('perplexity');
    expect(names).toContain('together');
    expect(names).toContain('mistral');
    expect(names).toContain('huggingface');
    expect(names).toContain('cerebras');
    expect(names).toContain('bytedance');
    expect(names.length).toBeGreaterThanOrEqual(9);
  });

  // info 可通过别名查找扩展
  it('should resolve extensions by alias', () => {
    expect(extensionRegistry.has('bedrock')).toBe(true);
    expect(extensionRegistry.has('vertex')).toBe(true);
    expect(extensionRegistry.has('hf')).toBe(true);
    expect(extensionRegistry.has('pplx')).toBe(true);
    expect(extensionRegistry.has('volcengine')).toBe(true);
  });

  // info 每个扩展的 create 工厂函数应返回正确的配置
  it('should create provider configs via factory functions', () => {
    const bedrock = extensionRegistry.get('amazon-bedrock');
    expect(bedrock).toBeDefined();
    const bedrockConfig = bedrock!.create({ region: 'us-west-2' });
    expect(bedrockConfig).toHaveProperty('name', 'amazon-bedrock');
    expect(bedrockConfig).toHaveProperty('region', 'us-west-2');

    const vertex = extensionRegistry.get('google-vertex');
    expect(vertex).toBeDefined();
    const vertexConfig = vertex!.create({ projectId: 'my-project' });
    expect(vertexConfig).toHaveProperty('name', 'google-vertex');
    expect(vertexConfig).toHaveProperty('projectId', 'my-project');
  });

  // info Google Vertex 应标记为支持图像生成
  it('should mark google-vertex as supporting image generation', () => {
    const vertex = extensionRegistry.get('google-vertex');
    expect(vertex).toBeDefined();
    expect(vertex!.supportsImageGeneration).toBe(true);
  });

  // info 其他扩展默认不支持图像生成
  it('should not mark other extensions as supporting image generation', () => {
    const providers = ['groq', 'perplexity', 'together', 'mistral', 'huggingface', 'cerebras', 'bytedance'];
    for (const name of providers) {
      const ext = extensionRegistry.get(name);
      expect(ext).toBeDefined();
      expect(ext!.supportsImageGeneration).toBeUndefined();
    }
  });

  // info 所有扩展的 baseURL 应使用默认值
  it('should use default baseURL for each provider', () => {
    const groq = extensionRegistry.get('groq');
    const groqConfig = groq!.create({});
    expect(groqConfig).toHaveProperty('baseURL', 'https://api.groq.com/openai/v1');

    const perplexity = extensionRegistry.get('perplexity');
    const perplexityConfig = perplexity!.create({});
    expect(perplexityConfig).toHaveProperty('baseURL', 'https://api.perplexity.ai');

    const bytedance = extensionRegistry.get('bytedance');
    const bytedanceConfig = bytedance!.create({});
    expect(bytedanceConfig).toHaveProperty('baseURL', 'https://ark.cn-beijing.volces.com/api/v3');
  });

  // info 扩展应支持通过 settings 覆盖 baseURL
  it('should override baseURL via settings', () => {
    const groq = extensionRegistry.get('groq');
    const groqConfig = groq!.create({ baseURL: 'https://custom.groq.com/v1' });
    expect(groqConfig).toHaveProperty('baseURL', 'https://custom.groq.com/v1');
  });

  // info 重复注册不应增加数量
  it('should deduplicate on re-registration', () => {
    const countBefore = extensionRegistry.getAllPrimaryNames().length;
    // 手动再次注册不应增加
    extensionRegistry.register({
      name: 'groq',
      create: () => ({ name: 'groq' }),
    });
    expect(extensionRegistry.getAllPrimaryNames().length).toBe(countBefore);
  });
});