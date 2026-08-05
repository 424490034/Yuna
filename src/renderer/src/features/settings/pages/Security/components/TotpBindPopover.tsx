import { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Button, Popover } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpCreateBind, useTotpVerifyBind } from '../../../../../apis/totp';
import { Input } from '../../../../../components/Form/Input';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/** 新增绑定 Popover 属性 */
type TotpBindPopoverProps = {
  onBound: () => void;
};

/** 新增绑定 Popover — 输入标签 → 展示二维码 → 输入验证码确认 */
export const TotpBindPopover = ({ onBound }: TotpBindPopoverProps) => {
  const { success, error } = useMessage();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'label' | 'qr' | 'verify'>('label');
  const [bindId, setBindId] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [label, setLabel] = useState('');
  const [code, setCode] = useState('');

  const [{ loading: createLoading }, createFetch] = useTotpCreateBind();
  const [{ loading: verifyLoading }, verifyFetch] = useTotpVerifyBind();

  /** 重置状态 */
  const handleReset = useCallback(() => {
    setStep('label');
    setBindId('');
    setQrCode('');
    setLabel('');
    setCode('');
  }, []);

  /** 关闭 Popover */
  const handleClose = useCallback(() => {
    setOpen(false);
    handleReset();
  }, [handleReset]);

  /** 第一步：创建绑定生成二维码 */
  const handleCreate = useCallback(async () => {
    if (!label.trim()) {
      error('请输入绑定标签');
      return;
    }

    try {
      const res = await createFetch({ data: { label: label.trim() } });
      setBindId(res.data.bind.id);
      setQrCode(res.data.qrCode);
      setStep('qr');
    } catch {
      error('创建绑定失败');
    }
  }, [createFetch, error, label]);

  /** 第二步：输入验证码确认激活 */
  const handleConfirm = useCallback(async () => {
    if (code.length !== 6) {
      error('请输入 6 位验证码');
      return;
    }

    try {
      await verifyFetch({ data: { bindId, token: code } });
      success('绑定成功');
      handleClose();
      onBound();
    } catch {
      error('验证码无效，请重试');
    }
  }, [bindId, code, error, handleClose, onBound, success, verifyFetch]);

  /** Popover 内容 */
  const content = (
    <ContentWrapper>
      {step === 'label' && (
        <>
          <StepText>请输入该绑定的用户标签（如&ldquo;张三&rdquo;、&ldquo;手机&rdquo;）</StepText>
          <StyledInput
            placeholder="绑定标签"
            value={label}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLabel(e.target.value)}
            onPressEnter={() => void handleCreate()}
          />
          <Button type="primary" block loading={createLoading} onClick={() => void handleCreate()}>
            生成二维码
          </Button>
        </>
      )}
      {step === 'qr' && (
        <>
          <StepText>请使用 Google Authenticator 扫描以下二维码</StepText>
          <QrImage src={qrCode} alt="TOTP 绑定二维码" />
          <StepText>
            扫码后输入验证码完成绑定（label: {label}）
          </StepText>
          <StyledInput
            placeholder="6 位验证码"
            maxLength={6}
            inputMode="numeric"
            value={code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value.replace(/\D/g, ''))}
            onPressEnter={() => void handleConfirm()}
          />
          <Button type="primary" block loading={verifyLoading} disabled={code.length !== 6} onClick={() => void handleConfirm()}>
            确认绑定
          </Button>
        </>
      )}
      {step === 'verify' && <div />}
    </ContentWrapper>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          handleReset();
        }
      }}
      placement="bottomLeft"
      destroyTooltipOnHide
    >
      <Button size="small" icon={<PlusOutlined />}>
        新增绑定
      </Button>
    </Popover>
  );
};

const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 260px;
  padding: 4px;
`;

const StepText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  line-height: 1.5;
`;

const StyledInput = styled(Input)`
  width: 100%;
`;

const QrImage = styled.img`
  width: 180px;
  height: 180px;
  margin: 0 auto;
  border-radius: 8px;
  border: 1px solid ${Color.BorderColor};
`;
