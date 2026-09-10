import yunaLogoSvg from '../../../../assets/logo.svg';

// 新版品牌 logo 资源地址（SVG 内嵌位图，无法内联为矢量路径，故以 <img> 渲染）
const YUNA_LOGO_URL = yunaLogoSvg as string;

/**
 * Yuna 品牌标：统一渲染 assets/logo.svg，供菜单栏、关于页、欢迎页等处复用。
 */
export function BrandLogo({
  className,
  size = 22,
  'aria-label': ariaLabel,
}: {
  className?: string;
  size?: number;
  'aria-label'?: string;
}) {
  return (
    <img
      className={className}
      src={YUNA_LOGO_URL}
      width={size}
      height={size}
      role={ariaLabel ? 'img' : undefined}
      aria-hidden={ariaLabel ? undefined : true}
      alt={ariaLabel ?? ''}
      draggable={false}
    />
  );
}
