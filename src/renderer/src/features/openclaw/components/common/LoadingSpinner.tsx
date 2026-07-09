/**
 * Loading Spinner Component
 * Displays a spinning loader animation
 */
import { LoadingOutlined } from '@ant-design/icons';
import { cn } from '../../lib/utils';

/** 加载动画尺寸映射 */
const sizeStyles: Record<string, { fontSize: number }> = {
  sm: { fontSize: 16 },
  md: { fontSize: 32 },
  lg: { fontSize: 48 },
};

interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** 加载旋转动画组件 */
export function LoadingSpinner({ size = 'md', className }: LoadingSpinnerProps) {
  return (
    <div className={cn('flex items-center justify-center', className)}>
      <LoadingOutlined style={sizeStyles[size]} className="text-primary" />
    </div>
  );
}

/**
 * Full page loading spinner
 */
export function PageLoader() {
  return (
    <div className="flex h-full items-center justify-center">
      <LoadingSpinner size="lg" />
    </div>
  );
}
