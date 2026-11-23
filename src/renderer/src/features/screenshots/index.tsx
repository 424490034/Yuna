import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Screenshots from '../../components/Screenshots';
import { Bounds, WindowRect } from '../../components/Screenshots/types';
import {
  useScreenshotSave,
  useScreenshotCancel,
  useScreenshotCopy,
  useScreenshotWindows,
} from './apis';
import { IpcMainKey } from '../../consts/ipcRenderer';

export const ScreenshotsPage = () => {
  const [screenShotImg, setScreenShotImg] = useState<string>('');
  const [displayId, setDisplayId] = useState<number | undefined>(undefined);
  const [windows, setWindows] = useState<WindowRect[] | undefined>(undefined);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const [, save] = useScreenshotSave();
  const [, cancel] = useScreenshotCancel();
  const [, copyImgReq] = useScreenshotCopy();
  const [, fetchWindows] = useScreenshotWindows();

  // 通过 IPC 接收主进程发送的截图数据
  useEffect(() => {
    const off = window.electron?.ipcRenderer.on(
      IpcMainKey.ShotScreenShowWin,
      (payload: unknown) => {
        setScreenShotImg('');
        setTimeout(() => {
          if (typeof payload === 'string') {
            if (payload.length > 0) setScreenShotImg(payload);
          } else if (
            payload &&
            typeof (payload as { img?: string }).img === 'string'
          ) {
            const p = payload as { img?: string; displayId?: number };
            if (p.img && p.img.length > 0) {
              setScreenShotImg(p.img);
              setDisplayId(p.displayId);
            }
          }
        });
      },
    );
    // info 通知主进程渲染层已挂载：按需建窗时首帧推送可能早于挂载，主进程据此补投当前截图
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.ShotScreenRendererReady);
    return () => {
      setScreenShotImg('');
      setDisplayId(undefined);
      setWindows(undefined);
      off?.();
    };
  }, []);

  useEffect(() => {
    const run = async () => {
      if (!screenShotImg || isDragging) return;
      const res = await fetchWindows({
        data: {
          displayId,
        },
      });
      if (res?.data?.windows) {
        setWindows(res.data.windows);
      }
    };
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenShotImg, displayId, isDragging]);

  const blobToBase64 = useCallback(
    (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      }),
    [],
  );

  // info 复制走主进程原生剪贴板：截图窗口默认不可聚焦，避免渲染层 clipboard API 的焦点/权限限制
  const copyImg = useCallback(
    async (blob: Blob) => {
      const fileData = await blobToBase64(blob);
      await copyImgReq({
        data: {
          fileData,
        },
      });
    },
    [copyImgReq, blobToBase64],
  );

  const onOk = useCallback(
    async (blob: Blob) => {
      await copyImg(blob);
      // 关闭截图窗口
      await cancel();
      setScreenShotImg('');
    },
    [cancel, copyImg],
  );

  const onSave = useCallback(
    async (blob: Blob, bounds: Bounds) => {
      await copyImg(blob);
      await cancel();
      setScreenShotImg('');
      const fileName = `yuna_${Date.now()}.png`;
      const base64Data = await blobToBase64(blob);
      // 显示保存对话框进行保存，不钉图
      await save({
        data: {
          fileData: base64Data,
          fileName,
          bounds,
          isShow: true,
          isPin: false,
        },
      });
    },
    [cancel, save, copyImg, blobToBase64],
  );

  const onPin = useCallback(
    async (blob: Blob, bounds: Bounds) => {
      await cancel();
      setScreenShotImg('');
      const fileName = `yuna_${Date.now()}.png`;
      const base64Data = await blobToBase64(blob);
      // 钉图，不展示保存对话框
      await save({
        data: {
          fileData: base64Data,
          fileName,
          bounds,
          isShow: false,
          isPin: true,
        },
      });
    },
    [cancel, save, blobToBase64],
  );

  const onCancel = useCallback(async () => {
    await cancel();
    setScreenShotImg('');
  }, [cancel]);

  const hasImage = useMemo(() => !!screenShotImg, [screenShotImg]);

  if (!screenShotImg) {
    return <></>;
  }

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        backgroundColor: 'transparent',
        position: 'fixed',
        top: 0,
        left: 0,
        zIndex: 9999,
      }}
    >
      {hasImage ? (
        <Screenshots
          url={screenShotImg}
          width={window.innerWidth}
          height={window.innerHeight}
          displayId={displayId}
          windows={windows}
          onDragStart={() => setIsDragging(true)}
          onDragEnd={() => setIsDragging(false)}
          onOk={onOk}
          onSave={onSave}
          onCancel={onCancel}
          onPin={onPin}
        />
      ) : (
        <></>
      )}
    </div>
  );
};
