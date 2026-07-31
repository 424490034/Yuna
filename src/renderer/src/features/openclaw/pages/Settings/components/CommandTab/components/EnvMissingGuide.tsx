/**
 * 环境缺失引导组件
 * 当 OpenClaw 环境不可用时显示友好的引导界面
 */
import { Button, Card } from 'antd';
import {
  WarningOutlined,
  ReloadOutlined,
  QuestionCircleOutlined,
  CustomerServiceOutlined,
} from '@ant-design/icons';
import type { OpenClawEnvStatus } from '../../../../../types/cli-terminal';

interface EnvMissingGuideProps {
  /** 环境状态 */
  envStatus: OpenClawEnvStatus;
  /** 刷新回调 */
  onRefresh: () => void;
}

export function EnvMissingGuide({
  envStatus,
  onRefresh,
}: EnvMissingGuideProps) {
  return (
    <Card className="p-8">
      <div className="flex flex-col items-center text-center">
        {/* 警告图标 */}
        <div className="w-16 h-16 rounded-full bg-orange-500/10 flex items-center justify-center mb-4">
          <WarningOutlined className="text-3xl text-orange-500" />
        </div>

        {/* 标题 */}
        <h3 className="text-lg font-medium text-foreground mb-2">
          OpenClaw 环境未就绪
        </h3>

        {/* 错误信息 */}
        {envStatus.error && (
          <p className="text-sm text-red-500 mb-4 max-w-md">
            {envStatus.error}
          </p>
        )}

        {/* 解决方案 */}
        <div className="text-left w-full max-w-md mb-6">
          <h4 className="text-sm font-medium text-foreground mb-2">
            解决方案：
          </h4>
          <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
            <li>重新安装应用程序</li>
            <li>检查杀毒软件是否拦截了 OpenClaw 组件</li>
            <li>确保应用程序有足够的文件访问权限</li>
            <li>联系技术支持获取帮助</li>
          </ul>
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-3">
          <Button type="primary" onClick={onRefresh} className="rounded-full">
            <ReloadOutlined style={{ marginRight: 6 }} />
            重新检测
          </Button>
          <Button
            variant="outlined"
            onClick={() => {
              window.electron?.desktopApp.openInBrowser(
                'https://docs.openclaw.ai',
              );
            }}
            className="rounded-full"
          >
            <QuestionCircleOutlined style={{ marginRight: 6 }} />
            查看文档
          </Button>
          <Button
            variant="outlined"
            onClick={() => {
              // TODO: 打开支持页面
            }}
            className="rounded-full"
          >
            <CustomerServiceOutlined style={{ marginRight: 6 }} />
            联系支持
          </Button>
        </div>
      </div>
    </Card>
  );
}
