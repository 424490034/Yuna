import { useProviderList } from '../../../../../../../features/openclaw/apis/provider';
import { toProvider, type AdapterProvider } from './types';

// info Provider 列表 hook（从后端 provider 接口实时拉取，注入参数已移除，避免误导）
export function useProviders(): { providers: AdapterProvider[]; isLoading: boolean } {
  const [res] = useProviderList();
  const data = res?.data ?? [];
  const providers = (Array.isArray(data) ? data : []).map(toProvider);
  return { providers, isLoading: res?.loading ?? false };
}