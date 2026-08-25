import { useCallback, useMemo, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { motion } from 'framer-motion';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';
import { FontWeight } from '../../styles/FontWeight';

/** TOTP 验证组件属性 */
type TotpVerifyProps = {
  /** 验证成功后回调 */
  onVerified: () => void;
  /** 验证函数（由外部 hook 提供） */
  onVerify: (token: string) => Promise<{ success: boolean; error?: string }>;
};

/** 验证码输入长度 */
const CODE_LENGTH = 6;

/** 抖动动画 */
const shake = keyframes`
  0%, 100% { transform: translateX(0); }
  10%, 30%, 50%, 70%, 90% { transform: translateX(-4px); }
  20%, 40%, 60%, 80% { transform: translateX(4px); }
`;

/** 输入框脉冲光标动画 */
const caretPulse = keyframes`
  0%, 100% { border-color: ${Color.TotpInputFocusBorder}; }
  50% { border-color: ${Color.TotpInputBorder}; }
`;

/** 氛围光晕浮动动画 */
const glowFloat = keyframes`
  0%, 100% { transform: translate(0, 0) scale(1); }
  33% { transform: translate(24px, -18px) scale(1.08); }
  66% { transform: translate(-18px, 14px) scale(0.95); }
`;

/** 登录页容器 */
const LoginShell = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 100vh;
  overflow: hidden;
  background:
    radial-gradient(ellipse 80% 60% at 20% 0%, ${Color.TotpBackgroundGlow}, transparent 60%),
    radial-gradient(ellipse 60% 50% at 100% 100%, ${Color.TotpBackgroundGlowSecondary}, transparent 60%),
    linear-gradient(160deg, ${Color.TotpBackground} 0%, ${Color.TotpBackgroundDeep} 100%);
`;

/** 氛围光晕 */
const GlowOrb = styled.div`
  position: absolute;
  width: 420px;
  height: 420px;
  border-radius: 50%;
  filter: blur(90px);
  opacity: 0.55;
  pointer-events: none;
  animation: ${glowFloat} 14s ease-in-out infinite;
`;

/** 主光晕（蓝） */
const GlowOrbPrimary = styled(GlowOrb)`
  top: -120px;
  left: -80px;
  background: ${Color.TotpPrimaryDark};
`;

/** 副光晕（紫） */
const GlowOrbSecondary = styled(GlowOrb)`
  bottom: -140px;
  right: -60px;
  background: ${Color.TotpAccent};
  animation-delay: -7s;
`;

/** 登录卡片 */
const LoginCard = styled(motion.div)`
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 420px;
  padding: 44px 40px 36px;
  border-radius: 24px;
  background: ${Color.TotpCardBackground};
  border: 1px solid ${Color.TotpCardBorder};
  box-shadow: 0 24px 64px ${Color.TotpCardShadow};
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);

  @media (max-width: 480px) {
    max-width: 100%;
    margin: 0 16px;
    padding: 36px 24px 28px;
    border-radius: 20px;
  }
`;

/** 品牌标识区 */
const BrandArea = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 32px;
`;

/** 盾牌图标容器 */
const IconBadge = styled(motion.div)`
  width: 64px;
  height: 64px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 20px;
  border-radius: 20px;
  background: linear-gradient(135deg, ${Color.TotpPrimary} 0%, ${Color.TotpAccent} 100%);
  box-shadow: 0 12px 32px rgba(44, 104, 255, 0.35);
`;

/** 盾牌图标 */
const ShieldIcon = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);

/** 标题 */
const Title = styled(motion.h1)`
  font-size: 24px;
  font-weight: ${FontWeight.Bold};
  color: ${Color.TotpTextPrimary};
  margin: 0;
  letter-spacing: -0.01em;

  @media (max-width: 480px) {
    font-size: 21px;
  }
`;

/** 说明 */
const Description = styled(motion.p)`
  font-size: ${FontSize.Medium};
  color: ${Color.TotpTextSecondary};
  margin: 8px 0 0;
  text-align: center;
  line-height: 1.6;
  max-width: 280px;
`;

/** 单个数字输入框 */
const DigitInput = styled.input<{ $hasError?: boolean }>`
  width: 48px;
  height: 60px;
  border: 1.5px solid
    ${(props) => (props.$hasError ? Color.TotpError : Color.TotpInputBorder)};
  border-radius: 14px;
  text-align: center;
  font-size: 26px;
  font-weight: ${FontWeight.SemiBold};
  color: ${Color.TotpTextPrimary};
  background: ${(props) =>
    props.$hasError ? Color.TotpErrorBackground : Color.TotpInputBackground};
  outline: none;
  transition: all 0.2s ease;
  -moz-appearance: textfield;

  &::-webkit-outer-spin-button,
  &::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  &::placeholder {
    color: ${Color.TotpTextMuted};
  }

  &:focus {
    border-color: ${Color.TotpInputFocusBorder};
    box-shadow: 0 0 0 4px ${Color.TotpInputFocusGlow};
    animation: ${caretPulse} 1.6s ease infinite;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  @media (max-width: 480px) {
    width: 40px;
    height: 52px;
    font-size: 22px;
    border-radius: 12px;
  }

  @media (max-width: 380px) {
    width: 34px;
    height: 46px;
    font-size: 19px;
    border-radius: 10px;
  }
`;

/** 验证码输入行 */
const DigitRow = styled.div<{ $shaking?: boolean }>`
  display: flex;
  gap: 10px;
  justify-content: center;
  animation: ${(props) => (props.$shaking ? shake : 'none')} 0.4s ease;

  @media (max-width: 480px) {
    gap: 7px;
  }

  @media (max-width: 380px) {
    gap: 5px;
  }
`;

/** 错误提示 */
const ErrorText = styled(motion.div)`
  font-size: ${FontSize.Small};
  color: ${Color.TotpError};
  margin-top: 16px;
  text-align: center;
  min-height: 20px;
`;

/** 验证按钮 */
const SubmitButton = styled(motion.button)<{ $loading?: boolean }>`
  width: 100%;
  height: 48px;
  border: none;
  border-radius: 14px;
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Medium};
  cursor: ${(props) => (props.$loading ? 'not-allowed' : 'pointer')};
  transition: all 0.2s ease;
  margin-top: 28px;
  background: linear-gradient(135deg, ${Color.TotpPrimary} 0%, ${Color.TotpPrimaryDark} 100%);
  color: ${Color.TotpTextPrimary};
  box-shadow: 0 8px 24px rgba(44, 104, 255, 0.3);

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 12px 32px rgba(44, 104, 255, 0.4);
  }

  &:active:not(:disabled) {
    transform: translateY(0);
  }

  &:disabled {
    opacity: 0.5;
  }

  @media (max-width: 480px) {
    height: 46px;
    font-size: ${FontSize.Medium};
  }
`;

/** 辅助提示 */
const Hint = styled(motion.div)`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 20px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TotpTextMuted};
`;

/** 品牌脚注 */
const BrandFooter = styled(motion.div)`
  margin-top: 28px;
  text-align: center;
  font-size: ${FontSize.XSmall};
  color: ${Color.TotpTextMuted};
  letter-spacing: 0.12em;
  text-transform: uppercase;
`;

/**
 * TOTP 验证组件（登录页风格）
 * 以全屏深色安全氛围呈现验证卡片，支持 6 位验证码输入
 * 键盘操作、粘贴、自动验证、移动端适配
 */
export const TotpVerify = ({ onVerified, onVerify }: TotpVerifyProps) => {
  /** 6 位数字输入值 */
  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(''));
  /** 验证中 */
  const [verifying, setVerifying] = useState(false);
  /** 错误信息 */
  const [error, setError] = useState('');
  /** 是否需要抖动 */
  const [shaking, setShaking] = useState(false);

  /** 输入框引用 */
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  /** 是否已填充全部数字 */
  const isComplete = useMemo(() => digits.every((d) => d !== ''), [digits]);

  /** 卡片入场动画 */
  const cardVariants = useMemo(
    () => ({
      hidden: { opacity: 0, y: 24, scale: 0.97 },
      visible: {
        opacity: 1,
        y: 0,
        scale: 1,
        transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
      },
    }),
    [],
  );

  /** 元素级联入场动画 */
  const staggerContainer = useMemo(
    () => ({
      hidden: {},
      visible: { transition: { staggerChildren: 0.07, delayChildren: 0.15 } },
    }),
    [],
  );

  /** 元素入场动画 */
  const itemVariants = useMemo(
    () => ({
      hidden: { opacity: 0, y: 12 },
      visible: {
        opacity: 1,
        y: 0,
        transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const },
      },
    }),
    [],
  );

  /** 执行验证 */
  const handleVerify = useCallback(
    async (code: string) => {
      if (code.length !== CODE_LENGTH) return;

      setVerifying(true);
      setError('');

      try {
        const result = await onVerify(code);

        if (result.success) {
          onVerified();
          return;
        }

        setError(result.error || '验证码无效');
        setShaking(true);
        setTimeout(() => setShaking(false), 500);
        // 清空输入
        setDigits(Array(CODE_LENGTH).fill(''));
        inputRefs.current[0]?.focus();
      } catch {
        setError('验证失败，请重试');
        setShaking(true);
        setTimeout(() => setShaking(false), 500);
      } finally {
        setVerifying(false);
      }
    },
    [onVerify, onVerified],
  );

  /** 处理单个数字输入 */
  const handleDigitChange = useCallback(
    (index: number, value: string) => {
      // 只允许数字
      if (!/^\d*$/.test(value)) return;

      const newDigits = [...digits];
      // 取最后一位（粘贴时可能有多个字符）
      const digit = value.slice(-1);
      newDigits[index] = digit;
      setDigits(newDigits);
      setError('');

      // 自动跳转到下一个输入框
      if (digit && index < CODE_LENGTH - 1) {
        inputRefs.current[index + 1]?.focus();
      }

      // 全部填满时自动验证
      if (digit && index === CODE_LENGTH - 1 && newDigits.every((d) => d !== '')) {
        void handleVerify(newDigits.join(''));
      }
    },
    [digits, handleVerify],
  );

  /** 处理退格键 */
  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent) => {
      if (e.key === 'Backspace' && !digits[index] && index > 0) {
        const newDigits = [...digits];
        newDigits[index - 1] = '';
        setDigits(newDigits);
        inputRefs.current[index - 1]?.focus();
      }
    },
    [digits],
  );

  /** 处理粘贴 */
  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      e.preventDefault();
      const pasted = e.clipboardData
        .getData('text')
        .replace(/\D/g, '')
        .slice(0, CODE_LENGTH);
      if (!pasted) return;

      const newDigits = Array(CODE_LENGTH).fill('');
      for (let i = 0; i < pasted.length; i++) {
        newDigits[i] = pasted[i];
      }
      setDigits(newDigits);
      setError('');

      // 聚焦到最后一个填入的位置
      const lastIndex = Math.min(pasted.length - 1, CODE_LENGTH - 1);
      inputRefs.current[lastIndex]?.focus();

      // 如果粘贴后已填满，自动验证
      if (pasted.length === CODE_LENGTH) {
        void handleVerify(pasted);
      }
    },
    [handleVerify],
  );

  /** 点击验证按钮 */
  const handleButtonClick = useCallback(() => {
    const code = digits.join('');
    if (code.length === CODE_LENGTH) {
      void handleVerify(code);
    }
  }, [digits, handleVerify]);

  return (
    <LoginShell>
      <GlowOrbPrimary />
      <GlowOrbSecondary />
      <LoginCard
        variants={cardVariants}
        initial="hidden"
        animate="visible"
      >
        <motion.div variants={staggerContainer} initial="hidden" animate="visible">
          <BrandArea>
            <IconBadge variants={itemVariants}>
              <ShieldIcon />
            </IconBadge>
            <Title variants={itemVariants}>安全验证</Title>
            <Description variants={itemVariants}>
              请输入 Google Authenticator 中的 6 位验证码以继续
            </Description>
          </BrandArea>

          <DigitRow $shaking={shaking}>
            {digits.map((digit, index) => (
              <DigitInput
                key={index}
                ref={(el) => { inputRefs.current[index] = el; }}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={1}
                value={digit}
                $hasError={!!error}
                disabled={verifying}
                autoFocus={index === 0}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={index === 0 ? handlePaste : undefined}
              />
            ))}
          </DigitRow>

          <ErrorText
            animate={error ? { opacity: 1, x: 0 } : { opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            {error}
          </ErrorText>

          <SubmitButton
            variants={itemVariants}
            $loading={verifying}
            disabled={!isComplete || verifying}
            whileTap={{ scale: 0.98 }}
            onClick={handleButtonClick}
          >
            {verifying ? '验证中...' : '验证'}
          </SubmitButton>

          <Hint variants={itemVariants}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 6v6l4 2" />
            </svg>
            输入完成将自动验证
          </Hint>

          <BrandFooter variants={itemVariants}>Yuna Secure</BrandFooter>
        </motion.div>
      </LoginCard>
    </LoginShell>
  );
};