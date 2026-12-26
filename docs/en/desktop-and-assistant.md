# Desktop, Terminal, and Ambient AI

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/desktop-and-assistant.md)

Beyond coding agent, Super Agent, and the Local Models workbench, Yuna is also a complete desktop environment. The desktop, integrated terminal, wallpaper, and ambient AI sidebars together carry everyday operations, so files, commands, web pages, and settings do not have to scatter across many windows.

![Yuna desktop main interface: desktop icons, widgets, and windows](../assets/软件主界面演示图.png)

*Yuna's desktop environment: applications, file entry points, and common widgets organized in one operable workspace.*

## Desktop environment

### A desktop inside one application

Yuna provides a Windows 11-style desktop experience: desktop icons, wallpaper, Start menu, taskbar, side panel, widgets, and multi-window management.

This "desktop" is an operating environment inside the app; it does not replace the Windows system shell. Its value is bringing files, application entry points, and status panels together in one place, reducing switching among windows and browser tabs.

Windows support drag, resize, and snapping; desktop icons correspond to the file system and support everyday actions such as drag, right-click, and rename. With multiple windows, each window can have its own task and context.

![Dynamic desktop wallpaper](../assets/桌面壁纸演示图.png)

*Dynamic wallpaper sits beneath desktop icons without blocking icons or normal interaction.*

### Dynamic wallpaper

Video can serve as desktop wallpaper while staying beneath icons and the mouse without interfering with normal use. The wallpaper system keeps watching its own health: if the layer disappears, its ordering becomes wrong, or monitor coverage changes, it attempts to recover.

When a full-screen game or similar scenario is detected, video wallpaper can pause automatically and resume on exit, avoiding unnecessary contention for graphics resources. It is a design example of "visual features also need to know when to step aside."

## Everyday tools

Beyond the AI workspace, Yuna provides a set of tools for desktop use:

| Tool | Purpose |
| --- | --- |
| **Browser** | A built-in web browsing entry point for checking material or operating pages without leaving the work environment |
| **Files and resource management** | Browse directories, open files, and manage desktop and shared content |
| **Downloads** | Handle ordinary downloads and BT/magnet tasks with a built-in download engine and progress view |
| **Screen capture and recording** | Capture screen content for records, sharing, or AI input |
| **Audio/video conversion** | Convert formats with common multimedia engines, keeping media processing local |
| **System monitor** | View real-time CPU, GPU, memory, disk, and network metrics |
| **Clipboard and file sharing** | Manage temporary content and sharing entry points to reduce repetitive operations |
| **DLNA casting** | Discover devices and push media, also usable as a remote-control entry point |
| **Desktop widgets and sidebars** | View common information and quick actions without opening a large window |

Tools are organized around "finishing work in one desktop" rather than requiring a separate app for each small task. Availability and enablement depend on the platform and configuration.

## Terminal: a real, long-lived command line

Yuna's terminal is backed by a real pseudo-terminal, not simulated output. It serves both the desktop terminal and the terminal experience in coding agent.

![Yuna integrated terminal](../assets/集成终端演示图.png)

*Integrated terminal: the desktop terminal and coding agent share real command-line session capability.*

The design focuses on three things:

1. **Sessions outlive windows.** The UI is a view; the terminal process is the work itself. After closing the interface, the session can keep running, and reattaching replays historical output.
2. **Heavy output must stay usable.** Many small output chunks are combined for sending and updates, reducing jank and fragmented messages.
3. **Closing should be clean.** Destroying a session also ends descendant processes, avoiding orphan processes no one can manage.

It therefore suits long-running work such as builds, servers, and log watching. You should still know clearly: commands run in a terminal have corresponding system permissions, and an agent cannot bypass that.

## Ambient AI sidebars

The integrated terminal, browser, and wallpaper window can each open an AI sidebar on the right. They share the assistant capabilities of coding agent but automatically carry the context of their window: terminal output and working directory, the current page and selected page elements, or wallpaper settings and action entry points. Beyond explaining current content and managing settings, sidebars can analyze code within permissions; commands and setting changes still follow confirmation policy. See [Ambient AI sidebars](sidebar-ai.md).

## Extensions and composability

Yuna's extension system is not one single form:

- **Skills** supply methods that change how the assistant works.
- **Plugins** extend application capabilities.
- **MCP** connects external services and tools.
- **Model providers** extend available models.
- **Modules** carry larger independent runtimes, such as the local model engine and Super Agent.

Different extensions have different loading and trust requirements. The more an extension can execute code, access files, or connect to external services, the more it needs explicit enablement and authorization; ordinary prompt material or reference knowledge carries lower risk.

## Design thinking

### The desktop carries workflows; it is not decoration

Windows, taskbars, sidebars, and widgets do not improve efficiency if they are only a new skin. Yuna treats the desktop as a container for multiple tasks: coding agent, files, terminals, and web pages can switch within one environment, working in parallel while keeping their own context.

### Shared capabilities, clear entry points

coding agent, Super Agent, and Local Models have different interfaces but can share models, tools, Skills, and local data. Users do not need to reconfigure everything just because they move between scenarios; at the same time, each entry point remains organized around its own work object rather than being forced into one chat box.

### Make background work durable and foreground work simple

Terminals, downloads, and wallpaper need to keep running behind windows. A good product gives each visible state and recovery mechanisms while compressing what the user must do into a few clear controls. Persistence belongs to the system; complexity should not be shifted onto the user.

### Local first and risk layering

- Local file management, terminals, media processing, and local models stay on this machine where possible.
- Using cloud models, uploading, or sharing content are explicit user choices with external effects.
- The closer a capability comes to execution or outside impact, the more it needs visible boundaries.

## Boundaries

- **The desktop is an in-app environment.** It changes how you operate within Yuna, not the operating system.
- **Tools depend on platform capabilities and third-party services.** Some native features have complete experiences only on certain systems; DLNA and similar features also depend on the network and peer devices.
- **AI generation is not guaranteed correct.** High-risk information in particular—news, data, code, legal or medical material—needs your own verification.

Continue reading: [Design Overview](design.md) · [coding agent](coding-agent.md) · [Ambient AI sidebars](sidebar-ai.md) · [Frequently Asked Questions](faq.md)
