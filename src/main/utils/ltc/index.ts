import { spawn } from 'child_process';
import { LTC_CONFIG_TOOL_PATH } from '../../config/config';
import { openFileInFolder } from '../../ipcRenderer';

/**
 * LTC工具支持的转换格式
 */
export type LTCFormat = 'ass' | 'srt';

/**
 * LTC工具支持的平台
 */
export type LTCPlatform = '163' | 'qq';

/**
 * LTC工具支持的合并模式
 */
export type LTCMergeMode = 1 | 2 | 3;

/**
 * LTC工具调用参数接口
 */
export interface LTCOptions {
  /** 必填：输出文件路径 */
  outputFile: string;
  /** 必填：歌词来源，可以是歌曲id或歌词文件路径 */
  input: string;
  /** 选填：是否只下载歌词，不转换，默认false */
  downloadOnly?: boolean;
  /** 选填：转换格式，默认'ass' */
  format?: LTCFormat;
  /** 选填：合并模式，默认1 */
  mergeMode?: LTCMergeMode;
  /** 选填：选择平台，默认'163' */
  platform?: LTCPlatform;
  /** 选填：文件名，如果传入则使用文件名+字幕格式，未传入则使用歌曲ID+对应的字幕格式 */
  fileName?: string;
}

/**
 * LTC工具调用结果接口
 */
export interface LTCResult {
  /** 是否成功 */
  success: boolean;
  /** 输出信息 */
  output: string;
  /** 错误信息 */
  error?: string;
  /** 退出码 */
  exitCode?: number;
}

/**
 * 调用LTC工具进行歌词转换
 * @param options LTC工具调用参数
 * @returns Promise<LTCResult> 调用结果
 */
export function callLTCTool(options: LTCOptions): Promise<LTCResult> {
  return new Promise((resolve) => {
    try {
      // 验证必填参数
      if (!options.outputFile) {
        resolve({
          success: false,
          output: '',
          error: '输出文件路径不能为空',
        });
        return;
      }

      if (!options.input) {
        resolve({
          success: false,
          output: '',
          error: '歌词来源不能为空',
        });
        return;
      }

      // 构建命令行参数
      const args: string[] = [];

      // 添加选填参数
      if (options.downloadOnly) {
        args.push('-d');
      }

      // 添加格式参数（默认为srt，与示例一致）
      const format = options.format || 'srt';
      args.push('-f', format);

      if (options.input) {
        args.push('-i', options.input);
      }

      if (options.mergeMode && options.mergeMode !== 1) {
        args.push('-m', options.mergeMode.toString());
      }

      if (options.platform && options.platform !== '163') {
        args.push('-s', options.platform);
      }

      // 处理输出文件路径：如果是文件夹路径，则添加文件名和格式扩展名
      let outputFilePath = options.outputFile;
      if (!outputFilePath.includes('.')) {
        // 如果输出路径没有扩展名，说明是文件夹路径，需要添加文件名
        // 优先使用传入的fileName，如果没有则使用歌曲ID
        const baseFileName = options.fileName || options.input;
        const fileName = `${baseFileName}.${format}`;
        outputFilePath =
          outputFilePath.endsWith('\\') || outputFilePath.endsWith('/')
            ? `${outputFilePath}${fileName}`
            : `${outputFilePath}\\${fileName}`;
      }

      // 添加输出文件（必须是最后一个参数）
      args.push(outputFilePath);

      console.log('LTC工具调用参数:', args);

      // 执行LTC工具
      const ltcProcess = spawn(LTC_CONFIG_TOOL_PATH, args);

      let output = '';
      let errorOutput = '';

      // 收集标准输出
      ltcProcess.stdout.on('data', (data: Buffer) => {
        output += data.toString();
      });

      // 收集错误输出
      ltcProcess.stderr.on('data', (data: Buffer) => {
        errorOutput += data.toString();
      });

      // 处理进程结束
      ltcProcess.on('close', (code: number) => {
        console.log(`LTC工具进程结束，退出码: ${code}`);

        if (code === 0) {
          openFileInFolder(outputFilePath, true);
          resolve({
            success: true,
            output: output.trim(),
            exitCode: code,
          });
        } else {
          resolve({
            success: false,
            output: output.trim(),
            error: errorOutput.trim() || `LTC工具执行失败，退出码: ${code}`,
            exitCode: code,
          });
        }
      });

      // 处理进程错误
      ltcProcess.on('error', (error: Error) => {
        console.error('LTC工具进程错误:', error);
        resolve({
          success: false,
          output: '',
          error: `LTC工具启动失败: ${error.message}`,
        });
      });
    } catch (error) {
      console.error('LTC工具调用异常:', error);
      resolve({
        success: false,
        output: '',
        error: `LTC工具调用异常: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  });
}

/**
 * 获取LTC工具版本信息
 * @returns Promise<LTCResult> 版本信息
 */
export function getLTCVersion(): Promise<LTCResult> {
  return new Promise((resolve) => {
    try {
      const ltcProcess = spawn(LTC_CONFIG_TOOL_PATH, ['-v']);

      let output = '';
      let errorOutput = '';

      ltcProcess.stdout.on('data', (data: Buffer) => {
        output += data.toString();
      });

      ltcProcess.stderr.on('data', (data: Buffer) => {
        errorOutput += data.toString();
      });

      ltcProcess.on('close', (code: number) => {
        if (code === 0) {
          resolve({
            success: true,
            output: output.trim(),
            exitCode: code,
          });
        } else {
          resolve({
            success: false,
            output: output.trim(),
            error: errorOutput.trim() || `获取版本信息失败，退出码: ${code}`,
            exitCode: code,
          });
        }
      });

      ltcProcess.on('error', (error: Error) => {
        resolve({
          success: false,
          output: '',
          error: `获取版本信息失败: ${error.message}`,
        });
      });
    } catch (error) {
      resolve({
        success: false,
        output: '',
        error: `获取版本信息异常: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  });
}

/**
 * 获取LTC工具帮助信息
 * @returns Promise<LTCResult> 帮助信息
 */
export function getLTCHelp(): Promise<LTCResult> {
  return new Promise((resolve) => {
    try {
      const ltcProcess = spawn(LTC_CONFIG_TOOL_PATH, ['-h']);

      let output = '';
      let errorOutput = '';

      ltcProcess.stdout.on('data', (data: Buffer) => {
        output += data.toString();
      });

      ltcProcess.stderr.on('data', (data: Buffer) => {
        errorOutput += data.toString();
      });

      ltcProcess.on('close', (code: number) => {
        // 帮助信息通常返回非0退出码，这是正常的
        resolve({
          success: true,
          output: output.trim() || errorOutput.trim(),
          exitCode: code,
        });
      });

      ltcProcess.on('error', (error: Error) => {
        resolve({
          success: false,
          output: '',
          error: `获取帮助信息失败: ${error.message}`,
        });
      });
    } catch (error) {
      resolve({
        success: false,
        output: '',
        error: `获取帮助信息异常: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  });
}

// 导出默认函数
export default callLTCTool;
