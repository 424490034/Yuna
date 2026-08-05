import { ReactNode } from 'react';
import styled, { keyframes } from 'styled-components';
import { AnimatePresence, motion } from 'framer-motion';
import { useTotpAuth } from '../../hooks/useTotpAuth';
import { TotpVerify } from './index';
import { Color } from '../../styles/Color';
import { FontSize } from '../../styles/FontSize';

/** TOTP 验证门组件属性 */
type TotpVerifyGateProps = {
  /** 验证通过后渲染的内容 */
  children: ReactNode;
};

/** 旋转动画 */
const spin = keyframes`
  to { transform: rotate(360deg); }
`;

/** 检测中全屏遮罩 */
const CheckingOverlay = styled(motion.div)`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: linear-gradient(160deg, ${Color.TotpBackground} 0%, ${Color.TotpBackgroundDeep} 100%);
  z-index: 10;
`;

/** 检测中转圈 */
const CheckingSpinner = styled.div`
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255, 255, 255, 0.12);
  border-top-color: ${Color.TotpPrimary};
  border-radius: 50%;
  animation: ${spin} 0.8s linear infinite;
`;

/** 检测中文本 */
const CheckingText = styled.div`
  font-size: ${FontSize.Medium};
  color: ${Color.TotpTextSecondary};
`;

/** 内容进入动画容器 */
const ContentStage = styled(motion.div)`
  width: 100%;
  height: 100%;
`;

/** 验证页面退出 / 内容进入过渡参数 */
const contentVariants = {
  initial: { opacity: 0, scale: 0.985, y: 12 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const },
  },
  exit: {
    opacity: 0,
    scale: 1.01,
    y: -8,
    transition: { duration: 0.3, ease: 'easeIn' as const },
  },
};

/**
 * TOTP 验证门组件
 * 以登录页形式展示验证流程，验证通过后以动效过渡到实际内容
 * - 未配置 TOTP 时：默认通过，直接渲染 children
 * - 已配置 TOTP 且已验证：直接渲染 children
 * - 已配置 TOTP 但未验证：全屏展示 TotpVerify 登录页，验证成功后过渡进入内容
 */
export const TotpVerifyGate = ({ children }: TotpVerifyGateProps) => {
  const { isChecking, isVerified, verify } = useTotpAuth();

  // 检测中，显示加载遮罩
  if (isChecking) {
    return (
      <CheckingOverlay
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      >
        <CheckingSpinner />
        <CheckingText>正在检测安全状态...</CheckingText>
      </CheckingOverlay>
    );
  }

  // 未配置 TOTP 或已验证通过：直接渲染内容（无验证页时不做过渡，避免闪烁）
  if (isVerified) {
    return <>{children}</>;
  }

  // 已配置 TOTP 但未验证：登录页 → 验证成功 → 过渡进入内容
  // onVerified 为空操作：hook 的 verify 成功后已直接将 isVerified 置为 true，
  // AnimatePresence 据此自动切换并触发退出/进入动效
  return (
    <AnimatePresence mode="wait">
      {!isVerified ? (
        <motion.div
          key="verify"
          style={{ width: '100%', height: '100%' }}
          exit={{ opacity: 0, scale: 1.03, filter: 'blur(6px)' }}
          transition={{ duration: 0.35, ease: 'easeIn' }}
        >
          <TotpVerify onVerified={() => undefined} onVerify={verify} />
        </motion.div>
      ) : (
        <ContentStage
          key="content"
          variants={contentVariants}
          initial="initial"
          animate="animate"
          exit="exit"
        >
          {children}
        </ContentStage>
      )}
    </AnimatePresence>
  );
};