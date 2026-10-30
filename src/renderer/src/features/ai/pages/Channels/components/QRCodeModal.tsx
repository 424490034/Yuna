/**
 * QR 扫码登录弹窗
 * 用于飞书/微信扫码登录，通过 IPC 监听后端二维码事件
 */
import { useState, useEffect, useCallback } from 'react';
import { Modal } from 'antd';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';

/* QR 登录状态 */
type QrStatus = 'pending' | 'confirmed' | 'expired';

/* QR 弹窗属性 */
interface QRCodeModalProps {
  open: boolean;
  channelType: 'feishu' | 'wechat';
  onClose: () => void;
  onCredentials: (_credentials: Record<string, string>) => void;
}

/* QR 码事件负载 */
interface QrEventPayload {
  type: 'qr_url' | 'confirmed' | 'expired';
  url?: string;
  credentials?: Record<string, string>;
}

/**
 * QR 扫码登录弹窗
 * 显示二维码并通过 IPC 监听后端登录状态
 */
export function QRCodeModal({ open, channelType, onClose, onCredentials }: QRCodeModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [status, setStatus] = useState<QrStatus>('pending');
  const [qrError, setQrError] = useState<string>('');

  /* 监听后端 QR 码事件 */
  useEffect(() => {
    if (!open) return;

    /* 事件名格式：channel:{channelType}-qr_login */
    const eventName = `channel:${channelType}-qr_login` as unknown as 'connect' | 'disconnect';

    const cleanup = window.electron?.ipcRenderer.on(eventName, (payload: unknown) => {
      const event = payload as QrEventPayload;
      if (event.type === 'qr_url' && event.url) {
        setQrUrl(event.url);
        setStatus('pending');
      } else if (event.type === 'confirmed') {
        setStatus('confirmed');
        if (event.credentials) {
          onCredentials(event.credentials);
        }
      } else if (event.type === 'expired') {
        setStatus('expired');
      }
    });

    return () => {
      cleanup?.();
    };
  }, [open, channelType, onCredentials]);

  /* 获取 QR 码 URL（备用：后端未推送时使用模拟码） */
  const fetchQrUrl = useCallback(async () => {
    setQrUrl('');
    setStatus('pending');
    setQrError('');

    try {
      /* 模拟 QR 码获取（实际集成时通过 API 获取） */
      const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${channelType}-login-${Date.now()}`;
      setQrUrl(qrCodeUrl);
    } catch {
      setQrError('获取二维码失败');
    }
  }, [channelType]);

  useEffect(() => {
    if (open) {
      void fetchQrUrl();
    }
  }, [open, fetchQrUrl]);

  /* 关闭处理 */
  const handleClose = useCallback(() => {
    setStatus('pending');
    setQrUrl('');
    setQrError('');
    onClose();
  }, [onClose]);

  return (
    <Modal
      title={channelType === 'feishu' ? '飞书扫码登录' : '微信扫码登录'}
      open={open}
      onCancel={handleClose}
      footer={null}
      destroyOnHidden
      getContainer={() => getAiWindowContainer()}
    >
      <div style={{ textAlign: 'center', padding: 24 }}>
        {status === 'pending' && qrUrl && (
          <>
            <img
              src={qrUrl}
              alt="QR Code"
              style={{ width: 200, height: 200, borderRadius: 8 }}
            />
            <p style={{ marginTop: 16, color: '#666' }}>
              请使用{channelType === 'feishu' ? '飞书' : '微信'}扫描二维码登录
            </p>
          </>
        )}
        {status === 'pending' && qrError && (
          <p style={{ color: '#ff4d4f' }}>{qrError}</p>
        )}
        {status === 'confirmed' && (
          <div>
            <p style={{ color: '#21c990', fontSize: 18, fontWeight: 600 }}>登录成功</p>
            <p style={{ color: '#666', marginTop: 8 }}>正在获取凭据...</p>
          </div>
        )}
        {status === 'expired' && (
          <div>
            <p style={{ color: '#faad14' }}>二维码已过期</p>
            <p
              style={{ color: '#2c68ff', cursor: 'pointer', marginTop: 8 }}
              onClick={() => { void fetchQrUrl(); }}
            >
              点击重新获取
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}