import { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Modal, InputNumber, message } from 'antd';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpValidate } from '../../../../../apis/totp';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { TotpBind } from './types';

/** 验证弹窗属性 */
type TotpVerifyModalProps = {
  open: boolean;
  bind: TotpBind | null;
  onClose: () => void;
};

/** 验证弹窗 — 输入验证码测试工具是否正常 */
export const TotpVerifyModal = ({ open, bind, onClose }: TotpVerifyModalProps) => {
  const { success, error } = useMessage();
  const [code, setCode] = useState<string>();

  const [{ loading }, validateFetch] = useTotpValidate();

  /** 执行验证 */
  const handleVerify = useCallback(async () => {
    if (!code || code.length !== 6) {
      error('请输入 6 位验证码');
      return;
    }

    try {
      await validateFetch({ data: { token: code } });
      success(`验证成功，工具正常 (${bind?.label})`);
      onClose();
      setCode(undefined);
    } catch (e) {
      const err = e as { response?: { status?: number; data?: { message?: string } } };
      if (err.response?.status === 401) {
        message.error(err.response.data?.message || '验证码无效');
      } else {
        message.error('验证失败，请重试');
      }
    }
  }, [bind?.label, code, error, onClose, success, validateFetch]);

  return (
    <Modal
      title={`验证绑定：${bind?.label ?? ''}`}
      open={open}
      onCancel={() => {
        onClose();
        setCode(undefined);
      }}
      onOk={handleVerify}
      okText="验证"
      cancelText="取消"
      confirmLoading={loading}
      okButtonProps={{ disabled: !code || code.length !== 6 }}
    >
      <TipText>
        请输入该绑定在 Google Authenticator 中显示的 6 位验证码，用于确认工具运行正常。
      </TipText>
      <CodeInput
        min={0}
        max={999999}
        maxLength={6}
        controls={false}
        placeholder="000000"
        value={code}
        onChange={(value) => setCode(String(value ?? ''))}
        onPressEnter={() => void handleVerify()}
      />
    </Modal>
  );
};

const TipText = styled.p`
  margin: 0 0 16px;
  font-size: ${FontSize.Small};
  color: ${Color.TextDesc};
  line-height: 1.6;
`;

const CodeInput = styled(InputNumber)`
  width: 100%;
  font-size: 24px;
  text-align: center;
  letter-spacing: 8px;

  input {
    text-align: center;
  }
`;
