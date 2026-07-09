import { ReloadOutlined, RobotOutlined } from '@ant-design/icons';
import { Badge } from '../../../../../openclaw/components/ui/badge';
import { Button } from '../../../../../openclaw/components/ui/button';
import { Label } from '../../../../../openclaw/components/ui/label';
import { DeployStatus } from '../../../../../../apis/ai/aiKK';
import type { DeployStatusResponse } from '../../../../../../apis/ai/aiKK';

/** 部署状态属性 */
type AIKKDeployStatusCardProps = {
  /** 部署信息 */
  deployInfo: DeployStatusResponse | null;
  /** 重新部署 */
  onRedeploy: () => void;
};

/** 部署状态卡片 */
export function AIKKDeployStatusCard({
  deployInfo,
  onRedeploy,
}: AIKKDeployStatusCardProps) {
  /** 是否已部署 */
  const isDeployed = deployInfo != null && deployInfo.status === DeployStatus.DEPLOYED;

  return (
    <div className="space-y-6">
      <h3 className="text-xl font-serif text-foreground font-normal tracking-tight">
        部署状态
      </h3>
      <div className="rounded-xl border border-border p-5 bg-muted/30 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <RobotOutlined className="text-lg" />
            <span className="font-medium text-[14px]">当前状态</span>
          </div>
          <Badge variant={isDeployed ? 'success' : 'secondary'}>
            {isDeployed ? '已部署' : '未部署'}
          </Badge>
        </div>

        {deployInfo && (
          <div className="space-y-3">
            <Label className="text-[13px] font-medium text-foreground/70">
              文件状态
            </Label>
            <div className="flex flex-wrap gap-2">
              <Badge
                variant={deployInfo.hasAgentsMd ? 'success' : 'outline'}
                className="text-[12px]"
              >
                AGENTS.md
              </Badge>
              <Badge
                variant={deployInfo.hasSoulMd ? 'success' : 'outline'}
                className="text-[12px]"
              >
                SOUL.md
              </Badge>
              <Badge
                variant={deployInfo.hasUserMd ? 'success' : 'outline'}
                className="text-[12px]"
              >
                USER.md
              </Badge>
              <Badge
                variant={deployInfo.hasMemoryDir ? 'success' : 'outline'}
                className="text-[12px]"
              >
                memory/
              </Badge>
            </div>
          </div>
        )}

        <div className="pt-2">
          <Button
            variant="outline"
            onClick={(): void => onRedeploy()}
            className="rounded-xl h-9 px-4 bg-transparent border-border hover:bg-muted"
          >
            <ReloadOutlined style={{ fontSize: 14, marginRight: 6 }} />
            重新部署
          </Button>
        </div>
      </div>
    </div>
  );
}

export default AIKKDeployStatusCard;
