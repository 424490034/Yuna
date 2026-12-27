import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Popover } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpCreateBind, useTotpVerifyBind } from '../../../../../apis/totp';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { IssueStepContent, IssueStep } from './IssueStepContent';

/** 新增绑定 Popover 属性 */
type TotpBindPopoverProps = {
  onBound: () => void;
};

/** 新增绑定 Popover — 填写档案标签 → 扫描二维码 → 确认签发 → 盖章完成 */
export const TotpBindPopover = ({ onBound }: TotpBindPopoverProps) => {
  const { success, error } = useMessage();
  /** Popover 开关 */
  const [open, setOpen] = useState(false);
  /** 当前签发步骤 */
  const [step, setStep] = useState<IssueStep>('label');
  /** 创建绑定返回的 bindId */
  const [bindId, setBindId] = useState('');
  /** 二维码 DataURL */
  const [qrCode, setQrCode] = useState('');
  /** 档案标签 */
  const [label, setLabel] = useState('');
  /** 6 位验证码 */
  const [code, setCode] = useState('');

  const [{ loading: createLoading }, createFetch] = useTotpCreateBind();
  const [{ loading: verifyLoading }, verifyFetch] = useTotpVerifyBind();

  /** 当前窗口容器 id，用于 Popover 挂载 */
  const { containerId } = useWindowWrapperConfigContext();

  /** 签发完成后的关闭定时器，便于手动关闭时清理 */
  const closeTimerRef = useRef<number | null>(null);

  /** 重置签发状态 */
  const handleReset = useCallback(() => {
    setStep('label');
    setBindId('');
    setQrCode('');
    setLabel('');
    setCode('');
  }, []);

  /** 清理关闭定时器 */
  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  /** 组件卸载时清理关闭定时器，避免悬挂 timer */
  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  /** 关闭 Popover 并重置状态 */
  const handleClose = useCallback(() => {
    clearCloseTimer();
    setOpen(false);
    handleReset();
  }, [clearCloseTimer, handleReset]);

  /** 第一步：创建绑定生成二维码 */
  const handleCreate = useCallback(async () => {
    if (createLoading) {
      return;
    }
    if (!label.trim()) {
      error('请输入档案标签');
      return;
    }
    try {
      const res = await createFetch({ data: { label: label.trim() } });
      setBindId(res.data.bind.id);
      setQrCode(res.data.qrCode);
      setStep('qr');
    } catch {
      error('生成二维码失败');
    }
  }, [createFetch, createLoading, error, label]);

  /** 第二步：输入验证码完成签发，进入盖章完成态后延迟关闭并刷新 */
  const handleConfirm = useCallback(async () => {
    if (verifyLoading) {
      return;
    }
    if (code.length !== 6) {
      error('请输入 6 位验证码');
      return;
    }
    try {
      await verifyFetch({ data: { bindId, token: code } });
      success('签发成功');
      setStep('verify');
      onBound();
      clearCloseTimer();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        handleClose();
      }, 1300);
    } catch {
      error('验证码无效，请重试');
    }
  }, [
    bindId,
    code,
    clearCloseTimer,
    error,
    handleClose,
    onBound,
    success,
    verifyFetch,
    verifyLoading,
  ]);

  return (
    <Popover
      content={
        <IssueStepContent
          step={step}
          label={label}
          code={code}
          qrCode={qrCode}
          createLoading={createLoading}
          verifyLoading={verifyLoading}
          onLabelChange={setLabel}
          onCodeChange={setCode}
          onCreate={() => void handleCreate()}
          onConfirm={() => void handleConfirm()}
        />
      }
      trigger="click"
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          handleClose();
        }
      }}
      placement="bottomLeft"
      getPopupContainer={() =>
        document.getElementById(containerId) ?? document.body
      }
      destroyOnHidden
      styles={{ content: { padding: 0 } }}
    >
      <Button type="primary" icon={<PlusOutlined />}>
        签发新档案
      </Button>
    </Popover>
  );
};
