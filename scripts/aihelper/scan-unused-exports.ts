import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

interface ExportInfo {
  name: string;
  type: 'function' | 'const' | 'class' | 'type' | 'interface';
  filePath: string;
  line: number;
  isTypeExport: boolean;
  sourceModule: string;
}

interface UsageResult {
  exportInfo: ExportInfo;
  usageCount: number;
  usageFiles: string[];
  isUsed: boolean;
}

const AI_HELPER_V2_PATH = path.resolve(__dirname, '../../src/main/utils/aiHelper/v2');
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SRC_PATH = path.resolve(PROJECT_ROOT, 'src');

const _excludedPatterns = [
  /\.test\.ts$/,
  /\.spec\.ts$/,
  /__tests__/,
  /node_modules/,
];

function extractExportsFromIndexFile(indexPath: string): ExportInfo[] {
  const exports: ExportInfo[] = [];
  const content = fs.readFileSync(indexPath, 'utf-8');
  
  const multiLineExportRegex = /export\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gs;
  let match;
  
  while ((match = multiLineExportRegex.exec(content)) !== null) {
    const namesBlock = match[1];
    const sourceModule = match[2];
    
    const lines = namesBlock.split('\n');
    
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      
      const items = trimmed.split(',').map(s => s.trim()).filter(s => s);
      
      for (const item of items) {
        const isTypeExport = item.startsWith('type ');
        const name = isTypeExport ? item.substring(5).trim() : item;
        
        if (name && name !== 'type') {
          exports.push({
            name,
            type: isTypeExport ? 'type' : 'const',
            filePath: indexPath,
            line: 0,
            isTypeExport,
            sourceModule,
          });
        }
      }
    }
  }
  
  const exportTypeRegex = /export\s+type\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/gs;
  while ((match = exportTypeRegex.exec(content)) !== null) {
    const namesBlock = match[1];
    const sourceModule = match[2];
    
    const names = namesBlock.split(',').map(s => s.trim()).filter(s => s);
    
    for (const name of names) {
      if (name) {
        exports.push({
          name,
          type: 'type',
          filePath: indexPath,
          line: 0,
          isTypeExport: true,
          sourceModule,
        });
      }
    }
  }
  
  const exportStarRegex = /export\s+\*\s+from\s*['"]([^'"]+)['"]/g;
  while ((match = exportStarRegex.exec(content)) !== null) {
    const sourceModule = match[1];
    const resolvedPath = resolveModulePath(indexPath, sourceModule);
    
    if (resolvedPath && fs.existsSync(resolvedPath)) {
      const moduleExports = extractExportsFromSourceFile(resolvedPath);
      exports.push(...moduleExports);
    }
  }
  
  return exports;
}

function extractExportsFromSourceFile(filePath: string): ExportInfo[] {
  const exports: ExportInfo[] = [];
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNum = i + 1;
    
    const exportFunctionMatch = line.match(/export\s+(async\s+)?function\s+(\w+)/);
    if (exportFunctionMatch) {
      exports.push({
        name: exportFunctionMatch[2],
        type: 'function',
        filePath,
        line: lineNum,
        isTypeExport: false,
        sourceModule: '',
      });
      continue;
    }
    
    const exportConstMatch = line.match(/export\s+(const|let|var)\s+(\w+)/);
    if (exportConstMatch) {
      const isFunction = /=>\s*[({]/.test(line) || /function/.test(line);
      exports.push({
        name: exportConstMatch[2],
        type: isFunction ? 'function' : 'const',
        filePath,
        line: lineNum,
        isTypeExport: false,
        sourceModule: '',
      });
      continue;
    }
    
    const exportClassMatch = line.match(/export\s+class\s+(\w+)/);
    if (exportClassMatch) {
      exports.push({
        name: exportClassMatch[1],
        type: 'class',
        filePath,
        line: lineNum,
        isTypeExport: false,
        sourceModule: '',
      });
      continue;
    }
    
    const exportTypeMatch = line.match(/export\s+(type|interface)\s+(\w+)/);
    if (exportTypeMatch) {
      exports.push({
        name: exportTypeMatch[2],
        type: exportTypeMatch[1] as 'type' | 'interface',
        filePath,
        line: lineNum,
        isTypeExport: true,
        sourceModule: '',
      });
      continue;
    }
  }
  
  return exports;
}

function resolveModulePath(fromFile: string, modulePath: string): string | null {
  const dir = path.dirname(fromFile);
  
  if (modulePath.startsWith('.')) {
    const resolved = path.resolve(dir, modulePath);
    
    if (!path.extname(resolved)) {
      const extensions = ['.ts', '.tsx', '.js', '.jsx'];
      for (const ext of extensions) {
        const withExt = resolved + ext;
        if (fs.existsSync(withExt)) {
          return withExt;
        }
      }
      
      const indexPath = path.join(resolved, 'index.ts');
      if (fs.existsSync(indexPath)) {
        return indexPath;
      }
    }
    
    return resolved;
  }
  
  return null;
}

function searchUsage(exportName: string, _indexFilePath: string): { count: number; files: string[] } {
  try {
    const ripgrepPath = path.resolve(PROJECT_ROOT, 'node_modules/@vscode/ripgrep/bin/rg');
    let grepCommand: string;
    
    if (fs.existsSync(ripgrepPath)) {
      grepCommand = `"${ripgrepPath}" -l --type ts --type tsx "${exportName}" "${SRC_PATH}" 2>nul`;
    } else {
      grepCommand = `findstr /s /m /c:"${exportName}" "${SRC_PATH}\\*.ts" "${SRC_PATH}\\*.tsx" 2>nul`;
    }
    
    const result = execSync(grepCommand, {
      encoding: 'utf-8',
      maxBuffer: 50 * 1024 * 1024,
      cwd: PROJECT_ROOT,
    }).toString();
    
    if (!result.trim()) {
      return { count: 0, files: [] };
    }
    
    const files = [...new Set(result.split('\n')
      .filter(line => line.trim())
      .map(line => line.trim()))];
    
    const definitionPattern = new RegExp(`(export\\s+(const|let|var|function|class|type|interface)\\s+${exportName}\\b)|(export\\s+\\{[^}]*\\b${exportName}\\b[^}]*\\})`, 'i');
    
    const actualUsageFiles: string[] = [];
    
    for (const file of files) {
      if (!fs.existsSync(file)) continue;
      
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      
      let hasUsage = false;
      for (const line of lines) {
        if (definitionPattern.test(line)) continue;
        if (line.trim().startsWith('//')) continue;
        if (line.includes(`type ${exportName}`)) continue;
        
        const usagePattern = new RegExp(`\\b${exportName}\\b`);
        if (usagePattern.test(line)) {
          hasUsage = true;
          break;
        }
      }
      
      if (hasUsage) {
        actualUsageFiles.push(file);
      }
    }
    
    return {
      count: actualUsageFiles.length,
      files: actualUsageFiles,
    };
  } catch {
    return { count: 0, files: [] };
  }
}

function analyzeModule(modulePath: string): UsageResult[] {
  const results: UsageResult[] = [];
  const indexPath = path.join(modulePath, 'index.ts');
  
  if (!fs.existsSync(indexPath)) {
    console.log(`  警告: ${modulePath} 没有 index.ts 文件`);
    return results;
  }
  
  const exports = extractExportsFromIndexFile(indexPath);
  
  for (const exportInfo of exports) {
    const usage = searchUsage(exportInfo.name, exportInfo.filePath);
    
    results.push({
      exportInfo,
      usageCount: usage.count,
      usageFiles: usage.files,
      isUsed: usage.count > 0,
    });
  }
  
  return results;
}

function generateReport(results: Map<string, UsageResult[]>): void {
  console.log('\n' + '='.repeat(100));
  console.log('未使用导出函数扫描报告');
  console.log('='.repeat(100));
  console.log(`扫描目录: ${AI_HELPER_V2_PATH}`);
  console.log(`扫描时间: ${new Date().toLocaleString('zh-CN')}`);
  console.log('='.repeat(100) + '\n');
  
  let totalExports = 0;
  let unusedExports = 0;
  const unusedByType: Record<string, number> = {};
  const usedByType: Record<string, number> = {};
  
  const unusedResults: UsageResult[] = [];
  const usedResults: UsageResult[] = [];
  
  for (const [_module, moduleResults] of results) {
    totalExports += moduleResults.length;
    
    for (const result of moduleResults) {
      if (!result.isUsed) {
        unusedExports++;
        unusedResults.push(result);
        
        const type = result.exportInfo.isTypeExport ? 'type' : result.exportInfo.type;
        unusedByType[type] = (unusedByType[type] || 0) + 1;
      } else {
        usedResults.push(result);
        const type = result.exportInfo.isTypeExport ? 'type' : result.exportInfo.type;
        usedByType[type] = (usedByType[type] || 0) + 1;
      }
    }
  }
  
  console.log('## 统计摘要\n');
  console.log(`- 总导出数量: ${totalExports}`);
  console.log(`- 已使用导出数量: ${totalExports - unusedExports}`);
  console.log(`- 未使用导出数量: ${unusedExports}`);
  console.log(`- 使用率: ${((totalExports - unusedExports) / totalExports * 100).toFixed(2)}%`);
  
  console.log('\n### 已使用导出按类型统计\n');
  for (const [type, count] of Object.entries(usedByType).sort((a, b) => b[1] - a[1])) {
    console.log(`- ${type}: ${count}`);
  }
  
  console.log('\n### 未使用导出按类型统计\n');
  for (const [type, count] of Object.entries(unusedByType).sort((a, b) => b[1] - a[1])) {
    console.log(`- ${type}: ${count}`);
  }
  
  console.log('\n' + '='.repeat(100));
  console.log('## 未使用导出详细列表\n');
  
  const sortedResults = unusedResults.sort((a, b) => {
    const moduleA = path.basename(path.dirname(a.exportInfo.filePath));
    const moduleB = path.basename(path.dirname(b.exportInfo.filePath));
    return moduleA.localeCompare(moduleB);
  });
  
  let currentModule = '';
  
  for (const result of sortedResults) {
    const module = path.basename(path.dirname(result.exportInfo.filePath));
    
    if (module !== currentModule) {
      currentModule = module;
      console.log(`\n### ${module}\n`);
    }
    
    const relativePath = path.relative(PROJECT_ROOT, result.exportInfo.filePath);
    const typeLabel = result.exportInfo.isTypeExport ? '[TYPE]' : `[${result.exportInfo.type.toUpperCase()}]`;
    
    console.log(`- ${typeLabel} \`${result.exportInfo.name}\``);
    console.log(`  - 文件: ${relativePath}`);
    if (result.exportInfo.sourceModule) {
      console.log(`  - 来源: ${result.exportInfo.sourceModule}`);
    }
  }
  
  console.log('\n' + '='.repeat(100));
  console.log('## 已使用导出详细列表\n');
  
  const sortedUsedResults = usedResults.sort((a, b) => {
    const moduleA = path.basename(path.dirname(a.exportInfo.filePath));
    const moduleB = path.basename(path.dirname(b.exportInfo.filePath));
    return moduleA.localeCompare(moduleB);
  });
  
  currentModule = '';
  
  for (const result of sortedUsedResults) {
    const module = path.basename(path.dirname(result.exportInfo.filePath));
    
    if (module !== currentModule) {
      currentModule = module;
      console.log(`\n### ${module}\n`);
    }
    
    const typeLabel = result.exportInfo.isTypeExport ? '[TYPE]' : `[${result.exportInfo.type.toUpperCase()}]`;
    
    console.log(`- ${typeLabel} \`${result.exportInfo.name}\` (使用次数: ${result.usageCount})`);
  }
  
  console.log('\n' + '='.repeat(100));
  console.log('## 可能的误报说明\n');
  console.log('- 某些导出可能通过动态导入或反射使用');
  console.log('- 某些类型导出可能仅用于类型声明');
  console.log('- 某些函数可能作为回调或事件处理器使用');
  console.log('- 某些常量可能作为配置项使用');
  console.log('- 建议人工复核后再决定是否删除');
  console.log('='.repeat(100) + '\n');
}

function main(): void {
  console.log('开始扫描 aiHelper/v2 目录下的导出函数...\n');
  
  const modules = fs.readdirSync(AI_HELPER_V2_PATH, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(AI_HELPER_V2_PATH, entry.name));
  
  const results = new Map<string, UsageResult[]>();
  
  for (const modulePath of modules) {
    const moduleName = path.basename(modulePath);
    console.log(`正在分析模块: ${moduleName}`);
    
    const moduleResults = analyzeModule(modulePath);
    results.set(moduleName, moduleResults);
    
    const unusedCount = moduleResults.filter(r => !r.isUsed).length;
    console.log(`  - 导出总数: ${moduleResults.length}, 已使用: ${moduleResults.length - unusedCount}, 未使用: ${unusedCount}`);
  }
  
  generateReport(results);
  
  const outputPath = path.resolve(__dirname, 'unused-exports-report.txt');
  const writeStream = fs.createWriteStream(outputPath);
  
  const originalLog = console.log;
  console.log = (...args) => {
    writeStream.write(args.join(' ') + '\n');
    originalLog(...args);
  };
  
  generateReport(results);
  
  console.log = originalLog;
  writeStream.end();
  
  console.log(`\n报告已保存到: ${outputPath}`);
}

main();
