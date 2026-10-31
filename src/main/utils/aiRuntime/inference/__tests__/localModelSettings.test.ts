// info 本地模型设置读写测试
import {
  DEFAULT_LOCAL_MODELS_SETTINGS,
  getLocalModelsSettings,
  normalizeHfMirror,
  resolveHfRemoteHost,
  updateLocalModelsSettings,
} from '../localModelSettings';

describe('localModelSettings', () => {
  beforeEach(() => {
    updateLocalModelsSettings({ hfMirror: '' });
  });

  it('默认下载源为空', () => {
    expect(getLocalModelsSettings()).toEqual(DEFAULT_LOCAL_MODELS_SETTINGS);
    expect(resolveHfRemoteHost()).toBe('https://huggingface.co');
  });

  it('保存镜像地址并去除末尾斜杠', () => {
    const next = updateLocalModelsSettings({ hfMirror: ' https://hf-mirror.com/// ' });
    expect(next.hfMirror).toBe('https://hf-mirror.com');
    expect(getLocalModelsSettings().hfMirror).toBe('https://hf-mirror.com');
    expect(resolveHfRemoteHost()).toBe('https://hf-mirror.com');
  });

  it('按域合并保留未修改字段', () => {
    updateLocalModelsSettings({ hfMirror: 'https://mirror.example.com' });
    const next = updateLocalModelsSettings({});
    expect(next.hfMirror).toBe('https://mirror.example.com');
  });

  it('拒绝非 http(s) 地址', () => {
    expect(() => normalizeHfMirror('ftp://mirror.example.com')).toThrow();
  });
});
