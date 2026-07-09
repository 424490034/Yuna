import * as path from 'node:path';
import { dynamicLogCreate } from '../../../logger';
import * as security from '../../security/pathScanner';

const policyBridgeLogger = dynamicLogCreate('policy-bridge');

type PathSecurityCheckResult = {
  safe: boolean;
  resolvedPath: string;
  errors: string[];
  warnings: string[];
};

async function performPathSecurityScan(
  filePath: string,
  operation: 'read' | 'write' | 'delete',
  basePath?: string,
): Promise<PathSecurityCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let resolvedPath = filePath;

  if (basePath) {
    const safePath = security.resolveSafePath(filePath, basePath);
    if (safePath === null) {
      errors.push(`路径遍历攻击检测: ${filePath} 尝试逃逸基础路径 ${basePath}`);
      policyBridgeLogger.warn(
        `[security] 路径遍历攻击检测: filePath=${filePath} basePath=${basePath} operation=${operation}`,
      );
    } else {
      resolvedPath = safePath;
      if (security.isPathTraversal(filePath, basePath)) {
        warnings.push(
          `路径包含遍历字符，已规范化为基础路径内: ${resolvedPath}`,
        );
        policyBridgeLogger.info(
          `[security] 路径规范化: original=${filePath} resolved=${resolvedPath}`,
        );
      }
    }
  }

  const allowedResult = security.isPathAllowed(resolvedPath);
  if (!allowedResult.allowed) {
    errors.push(allowedResult.reason ?? '路径不在允许列表中');
    policyBridgeLogger.warn(
      `[security] 路径访问被拒绝: path=${resolvedPath} reason=${allowedResult.reason} operation=${operation}`,
    );
  }

  if (security.hasDeniedExtension(resolvedPath)) {
    errors.push(`文件扩展名被禁止: ${path.extname(resolvedPath)}`);
    policyBridgeLogger.warn(
      `[security] 文件扩展名被拒绝: path=${resolvedPath} operation=${operation}`,
    );
  }

  try {
    const scanResult = await security.scanPath(resolvedPath);

    for (const issue of scanResult.issues) {
      if (issue.severity === 'critical') {
        errors.push(`[${issue.category}] ${issue.message}`);
      } else if (issue.severity === 'high') {
        if (operation !== 'read') {
          errors.push(`[${issue.category}] ${issue.message}`);
        } else {
          warnings.push(`[${issue.category}] ${issue.message}`);
        }
      } else {
        warnings.push(`[${issue.category}] ${issue.message}`);
      }
    }

    policyBridgeLogger.info(
      `[security] 路径扫描完成: path=${resolvedPath} operation=${operation} issues=${scanResult.issues.length} errors=${errors.length} warnings=${warnings.length}`,
    );
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    warnings.push(`路径扫描失败: ${errorMsg}`);
    policyBridgeLogger.warn(
      `[security] 路径扫描异常: path=${resolvedPath} error=${errorMsg}`,
    );
  }

  return {
    safe: errors.length === 0,
    resolvedPath,
    errors,
    warnings,
  };
}

export async function assertToolFilePathAllowed(
  filePath: string,
  operation: 'read' | 'write' | 'delete' = 'read',
  basePath?: string,
): Promise<string> {
  const securityResult = await performPathSecurityScan(
    filePath,
    operation,
    basePath,
  );

  if (!securityResult.safe) {
    const errorMessage = securityResult.errors.join('; ');
    throw new Error(`路径安全检查失败: ${errorMessage}`);
  }

  if (securityResult.warnings.length > 0) {
    policyBridgeLogger.info(
      `[security] 路径安全警告: ${securityResult.warnings.join('; ')}`,
    );
  }

  return securityResult.resolvedPath;
}

export function assertToolFilePathAllowedSync(filePath: string): void {
  const allowedResult = security.isPathAllowed(filePath);
  if (!allowedResult.allowed) {
    throw new Error(allowedResult.reason ?? '路径不在允许列表中');
  }

  if (security.hasDeniedExtension(filePath)) {
    throw new Error(`文件扩展名被禁止: ${path.extname(filePath)}`);
  }
}

export function assertToolBrowserUrlAllowed(_url: string): void {}

export function assertToolNetworkAllowed(_host: string, _port?: number): void {}
