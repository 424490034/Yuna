/**
 * OpenClaw 引导页组件
 * 用于展示欢迎页面和功能亮点
 */
import { useMemo, useCallback, useEffect, useState, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  RobotOutlined,
  CloudOutlined,
  MessageOutlined,
  RocketOutlined,
  SettingOutlined,
  LoadingOutlined,
} from '@ant-design/icons';
import { Color } from '../../../styles/Color';
import { useGatewayStore } from '../stores/gateway';
import { useGatewayStart } from '../apis/gateway';
import {
  LogoContainer,
  Title,
  Description,
  FeatureItemWrapper,
  FeatureIconWrapper,
  FeatureContent,
  FeatureTitle,
  FeatureDesc,
  ButtonContainer,
  PrimaryButton,
  SecondaryButton,
  AnimatedCard,
  CardHeaderWrapper,
  CardContentWrapper,
  FeatureListContainer,
} from './WelcomeGuide.styled';

/**
 * 功能亮点项接口定义
 */
interface FeatureItem {
  key: string;
  icon: React.ReactNode;
  title: string;
  description: string;
}

/**
 * WelcomeGuide 组件 Props 接口
 */
interface WelcomeGuideProps {
  onComplete: () => void;
  onStartSetup: () => void;
}

/**
 * 获取功能亮点列表
 * @returns 功能亮点项数组
 */
const useFeatureItems = (): FeatureItem[] => {
  return useMemo(
    () => [
      {
        key: 'ai-aggregation',
        icon: <RobotOutlined />,
        title: 'AI 聚合',
        description: '整合多个 AI 模型，一站式体验',
      },
      {
        key: 'multi-model',
        icon: <CloudOutlined />,
        title: '多模型支持',
        description: '支持 OpenAI、Claude、Gemini 等主流模型',
      },
      {
        key: 'smart-chat',
        icon: <MessageOutlined />,
        title: '智能对话',
        description: '流畅的对话体验，支持上下文记忆',
      },
    ],
    [],
  );
};

/**
 * 功能亮点项组件 Props 接口
 */
interface FeatureItemProps {
  item: FeatureItem;
  index: number;
  shouldAnimate: boolean;
}

/**
 * 功能亮点项组件
 * @param props - 组件属性
 * @returns 功能亮点项组件
 */
function FeatureItemRow({ item, index, shouldAnimate }: FeatureItemProps) {
  return (
    <FeatureItemWrapper $index={index} $animate={shouldAnimate}>
      <FeatureIconWrapper>{item.icon}</FeatureIconWrapper>
      <FeatureContent>
        <FeatureTitle>{item.title}</FeatureTitle>
        <FeatureDesc>{item.description}</FeatureDesc>
      </FeatureContent>
    </FeatureItemWrapper>
  );
}

/**
 * 动画配置常量
 */
const ANIMATION_CONFIG = {
  /** 卡片入场动画配置 */
  card: {
    initial: { opacity: 0, scale: 0.95, y: 20 },
    animate: { opacity: 1, scale: 1, y: 0 },
    exit: { opacity: 0, scale: 0.95, y: -20 },
    transition: { duration: 0.5, ease: [0.4, 0, 0.2, 1] as const },
  },
  /** Logo 入场动画配置 */
  logo: {
    initial: { opacity: 0, scale: 0.8 },
    animate: { opacity: 1, scale: 1 },
    transition: { duration: 0.5, delay: 0.1, ease: [0.4, 0, 0.2, 1] as const },
  },
  /** 标题入场动画配置 */
  title: {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, delay: 0.2, ease: [0.4, 0, 0.2, 1] as const },
  },
  /** 描述入场动画配置 */
  description: {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, delay: 0.3, ease: [0.4, 0, 0.2, 1] as const },
  },
  /** 功能项容器入场动画配置 */
  featureContainer: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.3, delay: 0.4 },
  },
  /** 按钮容器入场动画配置 */
  buttonContainer: {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, delay: 0.7, ease: [0.4, 0, 0.2, 1] as const },
  },
} as const;

/**
 * 主按钮悬停动画配置
 */
const PRIMARY_BUTTON_HOVER = {
  scale: 1.02,
  y: -2,
  boxShadow: '0 8px 16px rgba(44, 104, 255, 0.3)',
  transition: { duration: 0.3, ease: [0.4, 0, 0.2, 1] as const },
};

/**
 * 主按钮点击动画配置
 */
const PRIMARY_BUTTON_TAP = {
  scale: 0.98,
  y: 0,
  boxShadow: '0 2px 8px rgba(44, 104, 255, 0.3)',
};

/**
 * 次要按钮悬停动画配置
 */
const SECONDARY_BUTTON_HOVER = {
  scale: 1.01,
  y: -1,
  transition: { duration: 0.3, ease: [0.4, 0, 0.2, 1] as const },
};

/**
 * 次要按钮点击动画配置
 */
const SECONDARY_BUTTON_TAP = {
  scale: 0.99,
  y: 0,
};

/**
 * OpenClaw 引导页组件
 * 展示欢迎信息和功能亮点，提供开始使用和开始引导按钮
 * @param props - 组件属性
 * @param props.onComplete - 跳过引导直接完成的回调函数
 * @param props.onStartSetup - 开始引导配置的回调函数
 * @returns 引导页组件
 */
export function WelcomeGuide({ onComplete, onStartSetup }: WelcomeGuideProps) {
  const featureItems = useFeatureItems();

  /* 使用 framer-motion 的 useReducedMotion hook 检测用户是否偏好减少动画 */
  const prefersReducedMotion = useReducedMotion();

  /* 是否启用动画，支持减少动画偏好 */
  const [shouldAnimate, setShouldAnimate] = useState(false);

  /* Gateway 状态和启动方法 */
  const gatewayStatus = useGatewayStore((state) => state.status);
  const setGatewayStatus = useGatewayStore((state) => state.setStatus);
  const setGatewayLastError = useGatewayStore((state) => state.setLastError);
  const [, gatewayStartFetch] = useGatewayStart();

  /* 是否正在启动 Gateway */
  const [isStartingGateway, setIsStartingGateway] = useState(false);

  /* 是否需要等待 Gateway 启动后再开始引导 */
  const pendingStartSetupRef = useRef(false);

  /* 检测用户是否偏好减少动画 */
  useEffect(() => {
    /* 如果用户偏好减少动画，则禁用复杂动画 */
    setShouldAnimate(!prefersReducedMotion);
  }, [prefersReducedMotion]);

  /* 监听 Gateway 状态变化，启动完成后开始引导 */
  useEffect(() => {
    if (gatewayStatus.state === 'running' && pendingStartSetupRef.current) {
      pendingStartSetupRef.current = false;
      setIsStartingGateway(false);
      onStartSetup();
    }
  }, [gatewayStatus.state, onStartSetup]);

  /* 处理跳过引导，直接开始使用 */
  const handleStartClick = useCallback(() => {
    onComplete();
  }, [onComplete]);

  /* 处理开始引导配置 */
  const handleSetupClick = useCallback(async () => {
    /* 如果 Gateway 已经在运行，直接开始引导 */
    if (gatewayStatus.state === 'running') {
      onStartSetup();
      return;
    }

    /* 如果 Gateway 正在启动，等待启动完成 */
    if (
      gatewayStatus.state === 'starting' ||
      gatewayStatus.state === 'reconnecting'
    ) {
      setIsStartingGateway(true);
      pendingStartSetupRef.current = true;
      return;
    }

    /* Gateway 未运行，启动 Gateway */
    setIsStartingGateway(true);
    pendingStartSetupRef.current = true;

    try {
      const result = await gatewayStartFetch();
      if (result.data && !result.data.success) {
        setGatewayStatus({
          ...gatewayStatus,
          state: 'error',
          error: result.data.error,
        });
        setGatewayLastError(result.data.error || 'Failed to start Gateway');
      } else {
        setGatewayStatus({ ...gatewayStatus, state: 'starting' });
      }
    } catch (error) {
      console.error('Failed to start Gateway:', error);
      setGatewayStatus({
        ...gatewayStatus,
        state: 'error',
        error: String(error),
      });
      setGatewayLastError(String(error));
      setIsStartingGateway(false);
      pendingStartSetupRef.current = false;
    }
  }, [
    gatewayStatus,
    gatewayStartFetch,
    setGatewayStatus,
    setGatewayLastError,
    onStartSetup,
  ]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        minHeight: '400px',
        minWidth: '320px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        boxSizing: 'border-box',
        background: `linear-gradient(135deg, ${Color.Background} 0%, ${Color.CardBg} 100%)`,
      }}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key="welcome-card"
          initial={ANIMATION_CONFIG.card.initial}
          animate={ANIMATION_CONFIG.card.animate}
          exit={ANIMATION_CONFIG.card.exit}
          transition={ANIMATION_CONFIG.card.transition}
        >
          <AnimatedCard $animate={shouldAnimate}>
            <CardHeaderWrapper>
              {/* Logo 区域 */}
              <motion.div
                initial={ANIMATION_CONFIG.logo.initial}
                animate={ANIMATION_CONFIG.logo.animate}
                transition={ANIMATION_CONFIG.logo.transition}
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  marginBottom: '16px',
                }}
              >
                <LogoContainer>
                  <RobotOutlined
                    style={{ fontSize: '32px', color: Color.Primary }}
                  />
                </LogoContainer>
              </motion.div>

              {/* 标题 */}
              <motion.div
                initial={ANIMATION_CONFIG.title.initial}
                animate={ANIMATION_CONFIG.title.animate}
                transition={ANIMATION_CONFIG.title.transition}
              >
                <Title>欢迎使用 Yuna Claw</Title>
              </motion.div>

              {/* 描述 */}
              <motion.div
                initial={ANIMATION_CONFIG.description.initial}
                animate={ANIMATION_CONFIG.description.animate}
                transition={ANIMATION_CONFIG.description.transition}
              >
                <Description>
                  Yuna Claw 是一个强大的 AI 聚合桌面应用
                </Description>
              </motion.div>
            </CardHeaderWrapper>

            <CardContentWrapper>
              {/* 功能亮点列表 */}
              <motion.div
                initial={ANIMATION_CONFIG.featureContainer.initial}
                animate={ANIMATION_CONFIG.featureContainer.animate}
                transition={ANIMATION_CONFIG.featureContainer.transition}
              >
                <FeatureListContainer>
                  {featureItems.map((item, index) => (
                    <FeatureItemRow
                      key={item.key}
                      item={item}
                      index={index}
                      shouldAnimate={shouldAnimate}
                    />
                  ))}
                </FeatureListContainer>
              </motion.div>

              {/* 按钮区域 */}
              <motion.div
                initial={ANIMATION_CONFIG.buttonContainer.initial}
                animate={ANIMATION_CONFIG.buttonContainer.animate}
                transition={ANIMATION_CONFIG.buttonContainer.transition}
              >
                <ButtonContainer>
                  <PrimaryButton
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    as={motion.button as any}
                    $loading={isStartingGateway}
                    whileHover={
                      isStartingGateway
                        ? undefined
                        : shouldAnimate
                          ? PRIMARY_BUTTON_HOVER
                          : undefined
                    }
                    whileTap={
                      isStartingGateway
                        ? undefined
                        : shouldAnimate
                          ? PRIMARY_BUTTON_TAP
                          : undefined
                    }
                    onClick={handleSetupClick}
                    disabled={isStartingGateway}
                  >
                    {isStartingGateway ? (
                      <LoadingOutlined style={{ fontSize: '16px' }} />
                    ) : (
                      <SettingOutlined />
                    )}
                    {isStartingGateway ? '正在启动...' : '开始引导'}
                  </PrimaryButton>

                  <SecondaryButton
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    as={motion.button as any}
                    $disabled={isStartingGateway}
                    whileHover={
                      shouldAnimate ? SECONDARY_BUTTON_HOVER : undefined
                    }
                    whileTap={shouldAnimate ? SECONDARY_BUTTON_TAP : undefined}
                    onClick={handleStartClick}
                    disabled={isStartingGateway}
                  >
                    <RocketOutlined />
                    跳过引导
                  </SecondaryButton>
                </ButtonContainer>
              </motion.div>
            </CardContentWrapper>
          </AnimatedCard>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export default WelcomeGuide;
