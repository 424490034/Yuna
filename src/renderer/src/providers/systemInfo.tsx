import React, { useContext, ReactNode, useMemo, useEffect } from 'react';
import { DarkColor, WhiteColor } from '../styles/Color';
import { useGetCpuInfo } from '../apis/computer/cpu';
import { useGetGpuInfo } from '../apis/computer/gpu';
import { useGetMemoryInfo } from '../apis/computer/memory';
import { useDesktopLnk } from '../apis/desktop';
import { DesktopLnkQueryResponse } from '../../../main/utils/nodeServer/server/desktopLnk/query';
import { useHolidays } from '../apis/fileTools';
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
  const [, fetchHolidays] = useHolidays();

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

  useEffect(() => {
    fetchHolidays().then(({ data }) => {
      const holidays = data.data;
      holidays.nextHolidays.forEach((holiday) =>
        // eslint-disable-next-line no-console
        console.log(
          `节日: ${holiday.name}, 开始日期: ${holiday.startDate}, 结束日期: ${holiday.endDate}, 放假天数: ${holiday.totalDays} 天, 还有 ${holiday.daysLeft} 天, 剩余工作日: ${holiday.workdaysLeft} 天`,
        ),
      );

      if (holidays.closestWeekend) {
        // eslint-disable-next-line no-console
        console.log(
          `最近的周末是 ${holidays.closestWeekend.day}, 日期: ${holidays.closestWeekend.date}, 还有 ${holidays.closestWeekend.daysLeft} 天, 距离下一个周末还剩 ${holidays.closestWeekend.workdaysLeft} 个工作日`,
        );
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
