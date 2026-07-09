import React, { useContext, ReactNode, useMemo } from 'react';
import { DarkColor, WhiteColor } from '../styles/Color';
import { useGetCpuInfo } from '../apis/computer/cpu';
import { useGetGpuInfo } from '../apis/computer/gpu';
import { useGetMemoryInfo } from '../apis/computer/memory';
import { useDesktopLnk } from '../apis/desktop';
import { DesktopLnkQueryResponse } from '../../../main/utils/nodeServer/server/desktopLnk/query';
import { useGetNetworkInfo } from '../apis/computer/network';
import { SystemInformationNetwork } from '../consts/componter/network';

type GlobalConfigProviderProps = {
  children: ReactNode;
};

export type ThemeColor = typeof DarkColor | typeof WhiteColor;

type CustomCpuResponse = {
  brand: string;
};

type CustomMemoryResponse = {
  total: number;
};

type CustomGpuResponse = {
  controllers: {
    bus: string;
    model: string;
    subDeviceId: string;
    vendor: string;
    vram: number;
    vramDynamic: boolean;
    name?: string;
  }[];
};

type SystemInfoConfigConfig = {
  cpuInfo: string;
  gpuInfo: string;
  networkInfo?: SystemInformationNetwork;
  memoryInfo?: number;
  loading: boolean;
  desktopInfo: DesktopLnkQueryResponse;
};

const InitialSystemInfoConfigConfig: SystemInfoConfigConfig = {
  cpuInfo: '',
  gpuInfo: '',
  networkInfo: undefined,
  loading: false,
  desktopInfo: {} as DesktopLnkQueryResponse,
};

const SystemInfoConfigConfigContext = React.createContext(
  InitialSystemInfoConfigConfig,
);

export const SystemInfoConfigProvider = ({
  children,
}: GlobalConfigProviderProps) => {
  const [
    {
      data: desktopInfo = {} as DesktopLnkQueryResponse,
      loading: desktopLoading,
    },
  ] = useDesktopLnk();

  const [{ data: cpu, loading: cpuLoading }] = useGetCpuInfo<CustomCpuResponse>(
    {
      customConfig: 'brand',
    },
  );

  const [{ data: networkInfo }] = useGetNetworkInfo();

  const [{ data: gpu, loading: gpuLoading }] = useGetGpuInfo<CustomGpuResponse>(
    {
      customConfig: 'controllers',
    },
  );

  const [{ data: memory, loading: memoryLoading }] =
    useGetMemoryInfo<CustomMemoryResponse>({
      customConfig: 'total',
    });

  const gptBrand = useMemo(() => {
    if (gpu && Array.isArray(gpu?.controllers)) {
      const name = gpu.controllers.find((item) => !!item.name)?.name;
      const data = gpu.controllers.find((item) => item.bus === 'PCI');
      return (name ?? data?.model) || '';
    }

    return '';
  }, [gpu]);

  const memoryTotal = useMemo(() => {
    if (memory && memory.total) {
      return Math.ceil(memory.total / (1024 * 1024 * 1024));
    }

    return undefined;
  }, [memory]);

  return (
    <SystemInfoConfigConfigContext.Provider
      value={{
        cpuInfo: cpu?.brand || '',
        gpuInfo: gptBrand,
        memoryInfo: memoryTotal,
        loading: cpuLoading || gpuLoading || memoryLoading || desktopLoading,
        desktopInfo,
        networkInfo: networkInfo,
      }}
    >
      {children}
    </SystemInfoConfigConfigContext.Provider>
  );
};

export const useSystemInfoConfigContext = () =>
  useContext(SystemInfoConfigConfigContext);
