import React, { useEffect, useState } from 'react';
import { usePageHandOut } from '../../hook/usePageHandOut';
import { BoardPage } from '../Board';
import { BootScreen } from '../../../../components/containers/background';
import { SystemInfoConfigProvider } from '../../../../providers/systemInfo';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { globalShortcut } from '../../../../utils/globalShortcut';
import { markBackendReady } from '../../../../utils/backendReady';

let removeFunc: () => void;

export const HomePage = () => {
  /** 后端服务是否已就绪（收到主进程 backend:ready 信号后为 true） */
  const [backendReady, setBackendReady] = useState(false);

  const Comp = usePageHandOut();

  useEffect(() => {
    // info 注册全局快捷键；后端未就绪导致查询失败时静默跳过，不阻断启动流程
    globalShortcut()
      .then((remove) => {
        removeFunc = remove;
      })
      .catch(() => {
        // 忽略快捷键注册失败，启动流程不受影响
      });

    return () => {
      removeFunc?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 监听主进程 backend:ready 信号，后端服务就绪后才显示真实界面
   *
   * 采用「订阅推送 + 主动查询」双通道，规避主进程推送早于渲染进程注册监听而丢失的竞态：
   * 1. 订阅 backend:ready 推送：覆盖后端在监听注册之后才就绪的场景；
   * 2. invokeMessage 查询就绪状态：覆盖后端在监听注册之前已就绪、推送已丢失的场景。
   */
  useEffect(() => {
    let cancelled = false;

    /** 标记后端就绪：隐藏静态开机动画 DOM 并切换为真实界面 */
    const markReady = () => {
      if (cancelled) return;
      setBackendReady(true);
      // 通知全局请求门控：后续 axios / IPC 请求可立即放行
      markBackendReady();

      // 移除 index.html 中的静态开机动画 DOM（已被 React BootScreen 或真实界面覆盖）
      const bootEl = document.getElementById('bootscreen');
      if (bootEl) {
        bootEl.classList.add('hidden');
        // 等待过渡动画完成后移除 DOM
        setTimeout(() => bootEl.remove(), 300);
      }
    };

    // 1. 订阅 backend:ready 推送（后端在监听注册后才就绪时由主进程触发）
    const cleanup = window.electron?.ipcRenderer.on(
      IpcMainKey.BackendReady,
      markReady,
    );

    // 2. 主动查询后端就绪状态（后端可能在监听注册前已就绪，推送已丢失）
    window.electron?.ipcRenderer
      .invokeMessage(IpcMainKey.BackendIsReady)
      .then((ready: boolean) => {
        if (ready) {
          markReady();
        }
      })
      .catch(() => {
        // 查询失败时仅依赖推送，不阻断启动流程
      });

    return () => {
      cancelled = true;
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (Comp) {
    // 其他窗口（壁纸、Chrome 等）直接渲染，不等待后端就绪
    return <Comp />;
  }

  // backend:ready 之前显示 React BootScreen（与静态开机动画无缝衔接）
  if (!backendReady) {
    return <BootScreen dir={1} />;
  }

  return (
    <SystemInfoConfigProvider>
      <BoardPage />
    </SystemInfoConfigProvider>
  );
};
