/**
 * @jest-environment node
 */
// info AI 浏览器启动开关测试：环境变量开关、DevToolsActivePort 端口读取、启动参数注入

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// info mock electron：app.getPath 指向临时目录，commandLine 记录注入的开关
const userDataDir = mkdtempSync(path.join(tmpdir(), "yuna-ai-browser-flag-"));
const appendSwitch = jest.fn();

jest.mock("electron", () => ({
  app: {
    getPath: jest.fn(() => userDataDir),
    commandLine: {
      appendSwitch,
    },
  },
}));

import {
  applyAiBrowserStartupSwitches,
  isAiBrowserEnabledForThisLaunch,
  readDevToolsActivePort,
} from "../aiBrowserFlag";

describe("aiBrowserFlag", () => {
  afterEach(() => {
    appendSwitch.mockClear();
    delete process.env.YUNA_AI_BROWSER;
  });

  afterAll(() => {
    rmSync(userDataDir, { recursive: true, force: true });
  });

  describe("isAiBrowserEnabledForThisLaunch", () => {
    it("默认启用", () => {
      expect(isAiBrowserEnabledForThisLaunch()).toBe(true);
    });

    it("YUNA_AI_BROWSER=0 时禁用", () => {
      process.env.YUNA_AI_BROWSER = "0";
      expect(isAiBrowserEnabledForThisLaunch()).toBe(false);
    });
  });

  describe("applyAiBrowserStartupSwitches", () => {
    afterEach(() => {
      delete process.env.YUNA_DEBUG_CDP_PORT;
    });

    it("默认注入调试端口与反指纹开关并返回 true", () => {
      expect(applyAiBrowserStartupSwitches()).toBe(true);
      expect(appendSwitch).toHaveBeenCalledWith("disable-blink-features", "AutomationControlled");
      expect(appendSwitch).toHaveBeenCalledWith("remote-debugging-port", "0");
      expect(appendSwitch).toHaveBeenCalledWith(
        "remote-allow-origins",
        "http://127.0.0.1,http://localhost",
      );
    });

    it("调试会话（YUNA_DEBUG_CDP_PORT）不覆盖命令行注入的固定 CDP 端口", () => {
      process.env.YUNA_DEBUG_CDP_PORT = "9223";
      expect(applyAiBrowserStartupSwitches()).toBe(true);
      expect(appendSwitch).toHaveBeenCalledWith("disable-blink-features", "AutomationControlled");
      expect(appendSwitch).not.toHaveBeenCalledWith("remote-debugging-port", "0");
      expect(appendSwitch).toHaveBeenCalledWith(
        "remote-allow-origins",
        "http://127.0.0.1,http://localhost",
      );
    });

    it("禁用时仅注入反指纹开关并返回 false", () => {
      process.env.YUNA_AI_BROWSER = "0";
      expect(applyAiBrowserStartupSwitches()).toBe(false);
      expect(appendSwitch).toHaveBeenCalledWith("disable-blink-features", "AutomationControlled");
      expect(appendSwitch).not.toHaveBeenCalledWith("remote-debugging-port", "0");
    });
  });

  describe("readDevToolsActivePort", () => {
    it("端口文件存在时返回首行端口号", () => {
      writeFileSync(path.join(userDataDir, "DevToolsActivePort"), "54321\nws/path\n", "utf8");
      expect(readDevToolsActivePort()).toBe(54321);
    });

    it("端口文件不存在时返回 null", () => {
      rmSync(path.join(userDataDir, "DevToolsActivePort"), { force: true });
      expect(readDevToolsActivePort()).toBeNull();
    });

    it("端口文件内容非法时返回 null", () => {
      writeFileSync(path.join(userDataDir, "DevToolsActivePort"), "not-a-port\n", "utf8");
      expect(readDevToolsActivePort()).toBeNull();
    });
  });
});
