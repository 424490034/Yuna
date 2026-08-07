import { Button } from 'antd';
import styled from 'styled-components';
import { CheckCircleFilled } from '@ant-design/icons';
import { Input } from '../../../../../components/Form/Input';
import { ThemeColor } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';
import { FontFamily } from '../../../../../styles/FontFamily';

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

/** 签发向导内容 — 按当前步骤渲染 标签 / 二维码 / 完成盖章 */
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
      <StepHeader>步骤 {STEP_INDEX[step]}/3 · {STEP_NAME[step]}</StepHeader>
      {step === 'label' && (
        <>
          <StepText>请输入该档案的标签（如&ldquo;手机远程访问&rdquo;、&ldquo;办公电脑&rdquo;）</StepText>
          <StyledInput
            placeholder="档案标签"
            value={label}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => onLabelChange(e.target.value)}
            onPressEnter={onCreate}
          />
          <Button type="primary" block loading={createLoading} onClick={onCreate}>
            生成二维码
          </Button>
        </>
      )}
      {step === 'qr' && (
        <>
          <StepText>请使用 Google Authenticator 扫描以下二维码贴纸</StepText>
          <QrSticker src={qrCode} alt="TOTP 档案二维码" />
          <StepText>扫码后输入 6 位验证码完成签发（档案：{label}）</StepText>
          <StyledInput
            placeholder="6 位验证码"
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
            disabled={code.length !== 6}
            onClick={onConfirm}
          >
            确认签发
          </Button>
        </>
      )}
      {step === 'verify' && (
        <VerifyWrap>
          <StampSeal>
            <SealIcon />
            已批准
          </StampSeal>
          <StepText>档案 {label} 签发完成</StepText>
        </VerifyWrap>
      )}
    </ContentWrapper>
  );
};

/** 内容容器 — Popover 内部留白，避免文字与边框紧挨 */
const ContentWrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 280px;
  padding: 12px 16px;
`;

/** 步骤头 — 等宽档案签发进度 */
const StepHeader = styled.div`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.SemiBold};
  color: ${ThemeColor.DossierInk};
  letter-spacing: 0.5px;
`;

/** 步骤说明文本 */
const StepText = styled.div`
  font-size: ${FontSize.Small};
  color: ${ThemeColor.TextDesc};
  line-height: 1.5;
`;

/** 表单输入 */
const StyledInput = styled(Input)`
  width: 100%;
`;

/** 二维码贴纸 — 纸面贴纸感（边框 + 轻微旋转） */
const QrSticker = styled.img`
  width: 180px;
  height: 180px;
  margin: 0 auto;
  padding: 6px;
  border-radius: 4px;
  border: 1px solid ${ThemeColor.DossierBorder};
  background: ${ThemeColor.DossierBackground};
  transform: rotate(-1deg);
`;

/** 盖章完成态容器 */
const VerifyWrap = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
`;

/** 完成印章 — 已批准绿章 */
const StampSeal = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 3px;
  border: 1.5px solid ${ThemeColor.Success};
  background: ${ThemeColor.StampApprovedBg};
  color: ${ThemeColor.Success};
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  letter-spacing: 1px;
  transform: rotate(-3deg);
`;

/** 完成印章图标 — 继承印章文字色 */
const SealIcon = styled(CheckCircleFilled)`
  font-size: ${FontSize.XLarge};
`;
