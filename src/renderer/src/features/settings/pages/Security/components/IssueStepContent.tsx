import { Button } from 'antd';
import styled from 'styled-components';
import { CheckCircleFilled } from '@ant-design/icons';
import { Input } from '../../../../../components/Form/Input';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

/** 签发流程步骤 */
export type IssueStep = 'label' | 'qr' | 'verify';

/** 步骤内容属性 */
type IssueStepContentProps = {
  step: IssueStep;
  label: string;
  code: string;
  qrCode: string;
  createLoading: boolean;
  verifyLoading: boolean;
  onLabelChange: (value: string) => void;
  onCodeChange: (value: string) => void;
  onCreate: () => void;
  onConfirm: () => void;
};

/** 步骤序号映射 */
const STEP_INDEX: Record<IssueStep, number> = { label: 1, qr: 2, verify: 3 };

/** 步骤名称映射 */
const STEP_NAME: Record<IssueStep, string> = {
  label: '填写标签',
  qr: '扫描二维码',
  verify: '签发完成',
};

/** 签发向导内容 — 按当前步骤渲染 标签 / 二维码 / 完成态 */
export const IssueStepContent = ({
  step,
  label,
  code,
  qrCode,
  createLoading,
  verifyLoading,
  onLabelChange,
  onCodeChange,
  onCreate,
  onConfirm,
}: IssueStepContentProps) => {
  return (
    <ContentWrapper>
      <StepHeader>
        <StepBadge>步骤 {STEP_INDEX[step]}/3</StepBadge>
        <StepTitle>{STEP_NAME[step]}</StepTitle>
      </StepHeader>
      {step === 'label' && (
        <>
          <StepText>
            请输入该档案的标签（如“手机远程访问”、“办公电脑”）
          </StepText>
          <StyledInput
            placeholder="档案标签"
            aria-label="档案标签"
            value={label}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              onLabelChange(e.target.value)
            }
            onPressEnter={onCreate}
          />
          <Button
            type="primary"
            block
            loading={createLoading}
            disabled={createLoading}
            onClick={onCreate}
          >
            生成二维码
          </Button>
        </>
      )}
      {step === 'qr' && (
        <>
          <StepText>请使用 Google Authenticator 扫描以下二维码</StepText>
          <QrSticker src={qrCode} alt="TOTP 档案二维码" />
          <StepText>扫码后输入 6 位验证码完成签发（档案：{label}）</StepText>
          <StyledInput
            placeholder="6 位验证码"
            aria-label="6 位验证码"
            maxLength={6}
            inputMode="numeric"
            value={code}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              onCodeChange(e.target.value.replace(/\D/g, ''))
            }
            onPressEnter={onConfirm}
          />
          <Button
            type="primary"
            block
            loading={verifyLoading}
            disabled={code.length !== 6 || verifyLoading}
            onClick={onConfirm}
          >
            确认签发
          </Button>
        </>
      )}
      {step === 'verify' && (
        <VerifyWrap>
          <SuccessIcon aria-hidden="true" />
          <VerifyTitle>签发完成</VerifyTitle>
          <VerifyDesc>档案 {label} 已成功签发</VerifyDesc>
        </VerifyWrap>
      )}
    </ContentWrapper>
  );
};

/** 内容容器 — Popover 内部留白，避免文字与边框紧挨 */
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 320px;
  padding: 20px;
`;

/** 步骤标题行 */
const StepHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 步骤进度标识 */
const StepBadge = styled.span`
  padding: 2px 8px;
  border-radius: 999px;
  background: ${Color.SettingsPrimaryTint};
  color: ${Color.Primary};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
  line-height: 1.5;
`;

/** 当前步骤名称 */
const StepTitle = styled.span`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/** 步骤说明文本 */
const StepText = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  line-height: 1.65;
`;

/** 表单输入 — 覆盖通用输入底色以适配设置页主题 */
const StyledInput = styled(Input)`
  width: 100%;

  && {
    color: ${Color.TextPrimary};
    background: ${Color.SettingsSurfaceMuted};
    border-color: ${Color.SettingsBorder};
  }

  &&:hover,
  &&:focus,
  &&.ant-input-focused {
    background: ${Color.SettingsSurfaceMuted};
    border-color: ${Color.Primary};
  }

  &&::placeholder {
    color: ${Color.SettingsTextSecondary};
  }
`;

/** 二维码贴纸 — 中性纸面与轻阴影 */
const QrSticker = styled.img`
  width: 184px;
  height: 184px;
  margin: 0 auto;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid ${Color.SettingsBorder};
  background: ${Color.SettingsSurface};
  box-shadow: 0 1px 2px ${Color.CardShadow};
`;

/** 签发完成态容器 */
const VerifyWrap = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 0 8px;
  text-align: center;
`;

/** 签发完成图标 */
const SuccessIcon = styled(CheckCircleFilled)`
  font-size: 44px;
  color: ${Color.SettingsSuccess};
`;

/** 签发完成标题 */
const VerifyTitle = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TextPrimary};
`;

/** 签发完成说明 */
const VerifyDesc = styled.div`
  font-size: ${FontSize.Small};
  color: ${Color.SettingsTextSecondary};
  line-height: 1.6;
`;
