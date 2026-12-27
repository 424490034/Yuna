import { useCallback, useState } from 'react';
import styled from 'styled-components';
import { Modal } from 'antd';
import { useMessage } from '../../../../../hooks/useMessage';
import { useTotpValidate } from '../../../../../apis/totp';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { Input } from '../../../../../components/Form/Input';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { TotpBind } from './types';

/** 验证弹窗属性 */
type TotpVerifyModalProps = {
  open: boolean;
  bind: TotpBind | null;
  onClose: () => void;
};

/** 验证弹窗 — 输入验证码核验档案工具是否正常 */
export const TotpVerifyModal = ({
  open,
  bind,
  onClose,
}: TotpVerifyModalProps) => {
  const { success, error } = useMessage();
  /** 当前输入验证码 */
  const [code, setCode] = useState<string>();

  const [{ loading }, validateFetch] = useTotpValidate();

  /** 当前窗口容器 id，用于 Modal 挂载 */
  const { containerId } = useWindowWrapperConfigContext();

  /** 执行核验 */
  const handleVerify = useCallback(async () => {
    if (loading) {
      return;
    }
    if (!code || code.length !== 6) {
      error('请输入 6 位验证码');
      return;
    }

    try {
      await validateFetch({ data: { token: code } });
      success(`核验成功，档案正常 (${bind?.label})`);
      onClose();
      setCode(undefined);
    } catch (e) {
      const err = e as {
        response?: { status?: number; data?: { message?: string } };
      };
      if (err.response?.status === 401) {
        error(err.response.data?.message || '验证码无效');
      } else {
        error('核验失败，请重试');
      }
    }
  }, [bind?.label, code, error, loading, onClose, success, validateFetch]);

  return (
    <Modal
      title={`核验档案：${bind?.label ?? ''}`}
      open={open}
      onCancel={() => {
        onClose();
        setCode(undefined);
      }}
      onOk={handleVerify}
      okText="核验"
      cancelText="取消"
      confirmLoading={loading}
      okButtonProps={{ disabled: !code || code.length !== 6 }}
      getContainer={() => document.getElementById(containerId) ?? document.body}
    >
      <TipText>
        请输入该档案在 Google Authenticator 中显示的 6
        位验证码，用于确认核验工具运行正常。
      </TipText>
      <CodeInput
        placeholder="000000"
        aria-label="6 位验证码"
        maxLength={6}
        inputMode="numeric"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        onPressEnter={() => void handleVerify()}
      />
    </Modal>
  );
};

/** 核验提示文本 */
const TipText = styled.p`
  margin: 0 0 14px;
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  line-height: 1.65;
`;

/** 6 位验证码输入 — 文本输入以保留前导零 */
const CodeInput = styled(Input)`
  width: 100%;

  && {
    height: 52px;
    color: ${Color.TextPrimary};
    background: ${Color.SettingsSurfaceMuted};
    border-color: ${Color.SettingsBorder};
    font-size: ${FontSize.XXXLarge};
    font-weight: ${FontWeight.SemiBold};
    text-align: center;
    letter-spacing: 8px;
    font-variant-numeric: tabular-nums;
  }

  &&:hover,
  &&:focus,
  &&.ant-input-focused {
    background: ${Color.SettingsSurfaceMuted};
    border-color: ${Color.Primary};
  }

  &&::placeholder {
    color: ${Color.SettingsTextSecondary};
    letter-spacing: 8px;
  }
`;
