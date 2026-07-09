# Visual Studio 2022 Build Tools — Required Individual Components (中/EN)

本项目包含 Electron 39 与多项原生模块（如 `better-sqlite3`），在 Windows 环境下需要 Visual Studio 2022 Build Tools 的“单个组件（Individual components）”正确安装，以确保 `node-gyp`/MSBuild 能顺利编译。

This project uses Electron 39 and native modules (e.g., `better-sqlite3`). On Windows, you must install the correct Visual Studio 2022 Build Tools “Individual components” so that `node-gyp`/MSBuild can compile successfully.

---

## 目标环境 / Target Environment
- Windows 10/11 x64
- Node.js `22.x`（本仓库使用） / Electron `39.x`
- Visual Studio 2022 Build Tools

---

## 必选组件 / Required Components
以下项在“单个组件（Individual components）”页中勾选为必选。
The following items must be checked on the “Individual components” page.

- MSVC v143 — VS 2022 C++ x64/x86 build tools（最新版）
  - 中文：C++ 编译工具链（v143）。必须。
  - English: C++ toolset (v143). Required.

- MSBuild
  - 中文：构建系统，`node-gyp` 调用它进行编译。必须。
  - English: Build system used by `node-gyp`. Required.

- Windows 11 SDK (10.0.22621.0) 或 Windows 10 SDK (10.0.22000.0 及以上)
  - 中文：Windows 头文件与库。至少安装其中一个版本。必须。
  - English: Windows headers and libs. Install at least one of these versions. Required.

- C++ Core Features（若显示为单项）
  - 中文：基础 C++ 支持组件。必须。
  - English: Base C++ support. Required.

---

## 推荐组件 / Recommended Components
这些组件不是绝对必需，但能显著提升兼容性与编译成功率，建议一并安装。
These components are not strictly required, but recommended for better compatibility.

- C++ CMake tools for Windows
  - 中文：用于部分依赖或备用构建链路。建议。
  - English: Used by some dependencies or fallback build paths. Recommended.

- C++ ATL for v143 build tools（x86 & x64）
  - 中文：ATL 支持，部分原生库可能需要。建议。
  - English: ATL support; some native libs may rely on it. Recommended.

- C++ MFC for v143 build tools（x86 & x64）
  - 中文：MFC 支持，若依赖到图形/旧模块时有用。可选/建议。
  - English: MFC support; useful for certain graphics/legacy deps. Optional/Recommended.

- .NET Framework 4.8 SDK / Targeting Pack（如在你的环境中显示）
  - 中文：部分构建工具链会引用。可选。
  - English: Sometimes referenced by build tools. Optional.

---

## 安装步骤 / Install Steps
- 中文：
  - 打开 “Visual Studio Installer” → 找到 “Visual Studio Build Tools 2022” → 点击 “修改（Modify）”。
  - 进入 “单个组件（Individual components）”页，勾选“必选组件”与“推荐组件”。
  - 应用修改并等待安装完成。

- English:
  - Open “Visual Studio Installer” → locate “Visual Studio Build Tools 2022” → click “Modify”.
  - Go to “Individual components” tab, check the Required and Recommended items.
  - Apply changes and wait for installation to complete.

---

## 验证 / Verify
- 中文：
  - 在终端运行：`"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\MSBuild\Current\Bin\MSBuild.exe" /?` 应能显示帮助。
  - 运行：`vswhere.exe -latest -products * -requires Microsoft.Component.MSBuild -property installationPath`
  - 重新执行：`npm run install:all`，日志中应出现 `✔ Rebuild Complete`。

- English:
  - Run: `"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\MSBuild\Current\Bin\MSBuild.exe" /?` to see help output.
  - Run: `vswhere.exe -latest -products * -requires Microsoft.Component.MSBuild -property installationPath`
  - Re-run: `npm run install:all`; the logs should include `✔ Rebuild Complete`.

---

## 备注 / Notes
- 中文：如果你安装了多个 Windows SDK，`node-gyp` 会选择与 Electron 版本兼容的头文件；保持 v143 工具链与 MSBuild 最新版能降低编译失败概率。
- English: If multiple Windows SDKs are installed, `node-gyp` uses headers compatible with your Electron version. Keep v143 toolset and MSBuild up-to-date to avoid build failures.