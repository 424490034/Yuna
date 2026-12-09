import { motion, AnimatePresence } from 'framer-motion';
import React, { useEffect, useMemo, useCallback, useRef } from 'react';
import { useMenubarPopupMutex } from '../../../hooks/useMenubarPopupMutex';
import {
  usePerformanceCpu,
  usePerformanceMemory,
  usePerformanceNetwork,
  usePerformanceDisk,
  usePerformanceGpu,
} from '../../../../../../../apis/performance';
import { useMacOSSettings } from '../../../hooks/useMacOSSettings';
import { isMenuBarVerticalPosition } from '../../../consts/menuBar';
import { useMenuBarPopupLayout } from '../useMenuBarPopupLayout';
import { IconPack } from '../../../../../../../components/Icon';
import {
  Cpu,
  MemoryOne,
  NetworkDrive,
  ArrowUp,
  ArrowDown,
  HardDisk,
  GraphicDesign,
} from '@icon-park/react';
import { AxiosPromise } from 'axios';
import {
  CpuUsageResult,
  DiskUsageResult,
  GpuUsageResult,
  MemoryUsageResult,
  NetworkSpeedResult,
} from '../../../../../../../../../main/utils/native/performance';
import { useTickTimer } from '../../../providers/TickTimerProvider';

export const PerformanceMonitor = () => {
  const { menuBarPosition } = useMacOSSettings();
  const isVertical = isMenuBarVerticalPosition(menuBarPosition);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close, popupRef } = useMenubarPopupMutex(
    'performance-monitor',
  );

  // Hooks with manual=true so we can control refresh
  const [{ data: cpuUsage }, refreshCpu] = usePerformanceCpu(true);
  const [{ data: memUsage }, refreshMem] = usePerformanceMemory(true);
  const [{ data: netSpeed }, refreshNet] = usePerformanceNetwork(true);
  const [{ data: diskUsage }, refreshDisk] = usePerformanceDisk(true);
  const [{ data: gpuUsage }, refreshGpu] = usePerformanceGpu(true);

  /* 注册到统一定时器注册机，每秒刷新性能数据 */
  const { register } = useTickTimer();

  /* 性能数据刷新回调 */
  const fetchPerformanceData = useCallback(async () => {
    const tasks: (
      | AxiosPromise<NetworkSpeedResult>
      | AxiosPromise<CpuUsageResult>
      | AxiosPromise<GpuUsageResult[]>
      | AxiosPromise<MemoryUsageResult>
      | AxiosPromise<DiskUsageResult[]>
    )[] = [
      refreshNet(),
      refreshCpu(),
      refreshGpu(),
      refreshMem(),
      refreshDisk(),
    ];
    await Promise.all(tasks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNet, refreshCpu, refreshGpu, refreshMem, refreshDisk]);

  /* 挂载时注册，卸载时自动取消 */
  useEffect(() => {
    const unregister = register('performance-monitor', fetchPerformanceData, 1);
    return unregister;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formatSpeed = useCallback((speed: number = 0) => {
    if (speed < 1024) return `${speed.toFixed(0)} B/s`;
    if (speed < 1024 * 1024) return `${(speed / 1024).toFixed(0)} KB/s`;
    return `${(speed / 1024 / 1024).toFixed(1)} MB/s`;
  }, []);

  const cpuText = useMemo(
    () => `${(cpuUsage?.usage || 0).toFixed(0)}%`,
    [cpuUsage],
  );
  const upText = useMemo(
    () => formatSpeed(netSpeed?.upload),
    [netSpeed, formatSpeed],
  );
  const downText = useMemo(
    () => formatSpeed(netSpeed?.download),
    [netSpeed, formatSpeed],
  );

  const buttonClassName = useMemo(
    () =>
      isVertical
        ? 'flex w-full flex-col items-center justify-center gap-1 rounded px-1 py-1 text-[10px] font-medium leading-none'
        : 'h-full flex items-center gap-3 rounded px-2 text-xs font-medium',
    [isVertical],
  );

  const primaryGroupClassName = useMemo(
    () =>
      isVertical
        ? 'flex flex-col items-center gap-0.5'
        : 'flex items-center gap-1',
    [isVertical],
  );

  const secondaryGroupClassName = useMemo(
    () =>
      isVertical
        ? 'flex flex-col items-center gap-0.5'
        : 'flex items-center gap-2',
    [isVertical],
  );

  const dividerClassName = useMemo(
    () =>
      isVertical
        ? 'h-px w-8 bg-[var(--theme-component-divider)]'
        : 'h-3 w-[1px] bg-[var(--theme-component-divider)] mx-1',
    [isVertical],
  );

  // Color logic
  const getCpuColor = useCallback((usage: number) => {
    if (usage > 80) return 'var(--theme-status-danger)';
    if (usage > 50) return 'var(--theme-status-warning)';
    return 'inherit';
  }, []);

  return (
    <div className="relative" ref={popupRef}>
      {/* Menu Button */}
      <button
        ref={anchorRef}
        onClick={() => {
          popupLayout.updateAnchorRect();
          toggle();
        }}
        className={buttonClassName}
        style={{ color: 'var(--theme-text-secondary)', minWidth: 0 }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--theme-text-primary)';
          e.currentTarget.style.backgroundColor =
            'var(--theme-component-hover)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = 'var(--theme-text-secondary)';
          e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        <div className={primaryGroupClassName} style={{ minWidth: 0 }}>
          <IconPack Comp={Cpu} size={isVertical ? 14 : 16} />
          <span
            className={
              isVertical
                ? 'block w-full truncate text-[10px] leading-none text-center'
                : ''
            }
            style={{ color: getCpuColor(cpuUsage?.usage || 0) }}
          >
            {cpuUsage?.speed?.toFixed(2)}GHz
          </span>
        </div>
        <div className={dividerClassName} />
        <div className={secondaryGroupClassName} style={{ minWidth: 0 }}>
          <div
            className="flex items-center gap-0.5"
            style={{ color: 'var(--theme-status-upload)' }}
          >
            <IconPack Comp={ArrowUp} size={10} />
            <span
              className={
                isVertical
                  ? 'block w-full truncate text-[10px] leading-none text-center'
                  : ''
              }
            >
              {upText}
            </span>
          </div>
          <div
            className="flex items-center gap-0.5"
            style={{ color: 'var(--theme-status-download)' }}
          >
            <IconPack Comp={ArrowDown} size={10} />
            <span
              className={
                isVertical
                  ? 'block w-full truncate text-[10px] leading-none text-center'
                  : ''
              }
            >
              {downText}
            </span>
          </div>
        </div>
      </button>

      {/* Popup */}
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            {/* Content */}
            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-64 backdrop-blur-2xl shadow-2xl border p-4 flex flex-col gap-3`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* CPU Section */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <IconPack Comp={Cpu} size={16} />
                  <span>处理器</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span>使用率</span>
                  <span>{cpuText}</span>
                </div>
                {/* Simple Progress Bar */}
                <div
                  className="h-1.5 w-full rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--theme-progress-bg)' }}
                >
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, cpuUsage?.usage || 0)}%`,
                      backgroundColor: 'var(--theme-status-upload)',
                    }}
                  />
                </div>
              </div>

              <div
                className="h-[1px] w-full"
                style={{ backgroundColor: 'var(--theme-component-divider)' }}
              />

              {/* Memory Section */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <IconPack Comp={MemoryOne} size={16} />
                  <span>内存</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span>已用</span>
                  <span>
                    {((memUsage?.used || 0) / 1024 / 1024 / 1024).toFixed(1)} GB
                    / {((memUsage?.total || 0) / 1024 / 1024 / 1024).toFixed(1)}{' '}
                    GB
                  </span>
                </div>
                <div
                  className="h-1.5 w-full rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--theme-progress-bg)' }}
                >
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${memUsage?.load || 0}%`,
                      backgroundColor: 'var(--theme-status-download)',
                    }}
                  />
                </div>
              </div>

              <div
                className="h-[1px] w-full"
                style={{ backgroundColor: 'var(--theme-component-divider)' }}
              />

              {/* Disk Section */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <IconPack Comp={HardDisk} size={16} />
                  <span>磁盘</span>
                </div>
                {diskUsage?.map((disk, index) => (
                  <div key={index} className="flex flex-col gap-1">
                    <div className="flex justify-between text-xs">
                      <span
                        className="truncate max-w-[120px]"
                        title={disk.name}
                      >
                        磁盘 {disk.name}
                      </span>
                      <span>{disk.load.toFixed(0)}%</span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--theme-progress-bg)' }}
                    >
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${disk.load}%`,
                          backgroundColor: 'var(--theme-status-warning)',
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-xs ">
                      <span>
                        <span>读:</span>
                        <span
                          className="ml-1"
                          style={{ color: 'var(--theme-text-tertiary)' }}
                        >
                          {formatSpeed(disk.read)}
                        </span>
                      </span>
                      <span>
                        <span>写:</span>
                        <span
                          className="ml-1"
                          style={{ color: 'var(--theme-text-tertiary)' }}
                        >
                          {formatSpeed(disk.write)}
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div
                className="h-[1px] w-full"
                style={{ backgroundColor: 'var(--theme-component-divider)' }}
              />

              {/* GPU Section */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <IconPack Comp={GraphicDesign} size={16} />
                  <span>显卡</span>
                </div>
                {gpuUsage?.map((gpu, index) => {
                  const memPercent =
                    gpu.memoryTotal > 0
                      ? (gpu.memoryUsed / gpu.memoryTotal) * 100
                      : 0;
                  return (
                    <div key={index} className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs">
                        <span
                          className="truncate max-w-[120px]"
                          title={gpu.name}
                        >
                          {gpu.name}
                        </span>
                        <span>{memPercent.toFixed(0)}%</span>
                      </div>
                      <div
                        className="h-1.5 w-full rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--theme-progress-bg)' }}
                      >
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${memPercent}%`,
                            backgroundColor: 'var(--theme-status-purple)',
                          }}
                        />
                      </div>
                      <div
                        className="flex justify-end text-xs"
                        style={{ color: 'var(--theme-text-tertiary)' }}
                      >
                        <span>
                          {(gpu.memoryUsed / 1024 / 1024 / 1024).toFixed(1)} GB
                          / {(gpu.memoryTotal / 1024 / 1024 / 1024).toFixed(1)}{' '}
                          GB
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="h-[1px] w-full"
                style={{ backgroundColor: 'var(--theme-component-divider)' }}
              />

              {/* Network Section */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <IconPack Comp={NetworkDrive} size={16} />
                  <span>网络</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div
                    className="rounded p-2 flex flex-col items-center"
                    style={{ backgroundColor: 'var(--theme-component-bg)' }}
                  >
                    <div
                      className="flex items-center gap-1 text-xs mb-1"
                      style={{ color: 'var(--theme-status-upload)' }}
                    >
                      <IconPack Comp={ArrowUp} size={12} />
                      <span>上传</span>
                    </div>
                    <span className="font-mono text-sm">{upText}</span>
                  </div>
                  <div
                    className="rounded p-2 flex flex-col items-center"
                    style={{ backgroundColor: 'var(--theme-component-bg)' }}
                  >
                    <div
                      className="flex items-center gap-1 text-xs mb-1"
                      style={{ color: 'var(--theme-status-download)' }}
                    >
                      <IconPack Comp={ArrowDown} size={12} />
                      <span>下载</span>
                    </div>
                    <span className="font-mono text-sm">{downText}</span>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
