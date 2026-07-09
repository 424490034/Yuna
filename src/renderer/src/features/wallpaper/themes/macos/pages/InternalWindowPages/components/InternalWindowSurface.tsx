import { HTMLAttributes, ReactNode, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useDockMetrics } from '../../../providers';
import {
  getInternalWindowTransition,
  InternalWindowSurfaceVariants,
} from './internalWindowMotion';
import {
  InternalWindowSurfaceVariant,
  SurfaceBody,
  SurfaceContent,
  SurfaceFooter,
  SurfaceGlow,
  SurfaceHeader,
  SurfaceRoot,
} from './InternalWindowSurface.styles';

// info 内部窗口视觉壳参数
export type InternalWindowSurfaceProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  footer?: ReactNode;
  header?: ReactNode;
  variant?: InternalWindowSurfaceVariant;
};

// info 内部窗口统一视觉壳
export const InternalWindowSurface = ({
  children,
  className,
  footer,
  header,
  variant = 'launchpad',
  ...rootProps
}: InternalWindowSurfaceProps) => {
  const shouldReduceMotion = useReducedMotion();
  const { safeArea } = useDockMetrics();

  // info 延迟启用重视觉层，避免首帧 GPU 压力
  const [motionReady, setMotionReady] = useState(false);

  useEffect(() => {
    if (shouldReduceMotion) {
      setMotionReady(true);
      return;
    }

    if (typeof requestIdleCallback !== 'undefined') {
      const timer = requestIdleCallback(() => setMotionReady(true), {
        timeout: 360,
      });
      return () => {
        cancelIdleCallback(timer);
      };
    }

    const timer = window.setTimeout(() => setMotionReady(true), 220);
    return () => {
      window.clearTimeout(timer);
    };
  }, [shouldReduceMotion]);

  return (
    <SurfaceRoot
      {...rootProps}
      className={className}
      $variant={variant}
      $motionReady={motionReady}
    >
      {motionReady ? <SurfaceGlow $variant={variant} /> : null}
      <SurfaceContent
        as={motion.div}
        variants={InternalWindowSurfaceVariants}
        initial={shouldReduceMotion ? false : 'initial'}
        animate="animate"
        exit="exit"
        transition={getInternalWindowTransition(!!shouldReduceMotion)}
        $safeAreaBottom={safeArea.bottom}
      >
        {header ? <SurfaceHeader>{header}</SurfaceHeader> : null}
        <SurfaceBody>{children}</SurfaceBody>
        {footer ? <SurfaceFooter>{footer}</SurfaceFooter> : null}
      </SurfaceContent>
    </SurfaceRoot>
  );
};
