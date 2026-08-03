import { useProviderList } from '../../../../../../../features/openclaw/apis/provider';
import { toProvider, type AdapterProvider } from './types';

export function useProviders(
  _providers?: AdapterProvider[] | undefined,
  _options?: { enabled?: boolean },
): { providers: AdapterProvider[]; isLoading: boolean } {
  const [res] = useProviderList();
  const data = res?.data ?? [];
  const providers = (Array.isArray(data) ? data : []).map(toProvider);
  return { providers, isLoading: res?.loading ?? false };
}