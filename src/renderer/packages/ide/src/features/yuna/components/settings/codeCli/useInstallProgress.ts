// info 安装/升级模拟进度 hook（本窗口发起的进度条反馈：0→90% 封顶，完成收尾 100%，失败复位）
import { useEffect, useRef, useState } from 'react';

// info 安装/升级模拟进度 hook 返回值
export interface InstallProgressResult {
  // info 当前模拟进度百分比
  installPercent: number;
  // info 安装完成短暂停留标记（进度走到 100% 后延时消失）
  justCompleted: boolean;
  // info 最近一次操作模式（完成态文案区分安装/升级）
  lastOpModeRef: React.MutableRefObject<'install' | 'upgrade'>;
}

/**
 * 安装/升级模拟进度 hook
 * @param busy 安装/升级忙态
 * @param isUpgrading 是否升级中
 * @param installError 最近一次操作错误信息（存在视为失败复位）
 */
export function useInstallProgress(
  busy: boolean,
  isUpgrading: boolean,
  installError?: string,
): InstallProgressResult {
  // info 安装中模拟进度（本窗口发起；0→90% 封顶）；完成瞬间收尾到 100% 短暂停留，失败复位
  const [installPercent, setInstallPercent] = useState(0);
  // info 安装完成短暂停留标记（成功时进度条走到 100% 后延时消失）
  const [justCompleted, setJustCompleted] = useState(false);
  // info 上一次 busy 值（识别安装/升级从进行到结束的边界）
  const prevBusyRef = useRef(busy);
  // info 最近一次操作模式（完成态文案区分安装/升级）
  const lastOpModeRef = useRef<'install' | 'upgrade'>('install');

  useEffect(() => {
    // info 读取并更新上一次 busy 值
    const prevBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (busy) {
      if (!prevBusy) {
        // info 本次安装/升级开始：记录操作模式并初始化进度
        lastOpModeRef.current = isUpgrading ? 'upgrade' : 'install';
        setInstallPercent(8);
        setJustCompleted(false);
      }
      // info 周期推进模拟进度（封顶 90%）
      const timer = setInterval(() => {
        setInstallPercent((prev) =>
          prev >= 90 ? 90 : Math.min(90, prev + 4 + Math.random() * 8),
        );
      }, 1200);
      // info 卸载周期定时器
      return () => clearInterval(timer);
    }
    if (prevBusy) {
      if (installError) {
        // info 本次操作失败：进度复位，由错误行展示失败信息
        setInstallPercent(0);
        setJustCompleted(false);
      } else {
        // info 本次操作成功：进度收尾到 100%，短暂停留后复位
        setInstallPercent(100);
        setJustCompleted(true);
        // info 完成态 1.5s 后复位进度
        const resetTimer = setTimeout(() => {
          setInstallPercent(0);
          setJustCompleted(false);
        }, 1500);
        // info 卸载复位定时器
        return () => clearTimeout(resetTimer);
      }
    }
    return undefined;
  }, [busy, isUpgrading, installError]);

  // info 对外暴露进度状态
  return { installPercent, justCompleted, lastOpModeRef };
}
