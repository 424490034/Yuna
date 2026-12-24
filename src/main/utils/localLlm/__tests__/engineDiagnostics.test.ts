/**
 * 引擎诊断与链接解析纯函数测试。
 */
import { diagnoseEngineFailure } from '../engineDiagnostics';
import { isValidRepoId, parseRepoTargetInput } from '../repoInputParser';

describe('diagnoseEngineFailure', () => {
  it('模型未找到给出专属指引', () => {
    const r = diagnoseEngineFailure({ code: 'model_not_found', detail: null });
    expect(r.kind).toBe('model_not_found');
    expect(r.steps[0]).toContain('扫描');
  });

  it('识别 Smart App Control / os error 4551 拦截', () => {
    const r = diagnoseEngineFailure({ code: 'engine_spawn_failed', detail: { stderr: 'An error occurred: os error 4551' } });
    expect(r.kind).toBe('windows_policy_block');
    expect(r.steps.length).toBeGreaterThan(2);
  });

  it('识别 CUDA 显存不足', () => {
    const r = diagnoseEngineFailure({ code: 'model_insufficient_memory', detail: { message: 'CUDA out of memory' } });
    expect(r.kind).toBe('out_of_memory');
  });

  it('识别端口冲突、缺 DLL、模型损坏与超时', () => {
    expect(diagnoseEngineFailure({ code: 'x', detail: { stderr: 'bind: address already in use' } }).kind).toBe('port_conflict');
    expect(diagnoseEngineFailure({ code: 'x', detail: { stderr: 'cudart64_12.dll missing' } }).kind).toBe('missing_runtime_dll');
    expect(diagnoseEngineFailure({ code: 'x', detail: { stderr: 'gguf magic mismatch invalid file' } }).kind).toBe('model_corrupted');
    expect(diagnoseEngineFailure({ code: 'engine_timeout', detail: null }).kind).toBe('start_timeout');
  });

  it('未知错误回落通用诊断', () => {
    expect(diagnoseEngineFailure({ code: 'model_unsupported', detail: null }).kind).toBe('model_corrupted');
    expect(diagnoseEngineFailure(null).kind).toBe('generic');
    expect(diagnoseEngineFailure({ code: 'unknown_fault' }).title).toBeTruthy();
  });
});

describe('parseRepoTargetInput', () => {
  it('解析 HF / 镜像 / ModelScope 完整链接', () => {
    expect(parseRepoTargetInput('https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF')).toEqual({
      source: 'huggingface',
      repoId: 'bartowski/SmolLM2-135M-Instruct-GGUF',
    });
    expect(parseRepoTargetInput('https://huggingface.co/owner/repo/tree/main/gguf')).toEqual({
      source: 'huggingface',
      repoId: 'owner/repo',
    });
    expect(parseRepoTargetInput('https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-GGUF/files')).toEqual({
      source: 'modelscope',
      repoId: 'Qwen/Qwen2.5-0.5B-GGUF',
    });
  });

  it('解析 modelscope: 前缀与裸 owner/repo', () => {
    expect(parseRepoTargetInput('modelscope:Qwen/Qwen2.5-GGUF')).toEqual({
      source: 'modelscope',
      repoId: 'Qwen/Qwen2.5-GGUF',
    });
    expect(parseRepoTargetInput('bartowski/Qwen2.5-GGUF')).toEqual({
      source: 'huggingface',
      repoId: 'bartowski/Qwen2.5-GGUF',
    });
  });

  it('普通搜索词、API 路径与非法路径不当作直达链接', () => {
    expect(parseRepoTargetInput('smollm2 gguf')).toBeNull();
    expect(parseRepoTargetInput('https://huggingface.co/api/models?search=x')).toBeNull();
    expect(parseRepoTargetInput('../escape')).toBeNull();
    expect(isValidRepoId('a/b/c')).toBe(false);
  });
});
