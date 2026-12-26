# AI Assistant and Desktop Capabilities

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/desktop-and-assistant.md)

Beyond coding agent, Super Agent, and the Local Models workbench, Yuna is also a complete desktop environment and a general-purpose AI assistant. This layer is the foundation for the other capabilities and the entry point used most often day to day.

![Yuna desktop: desktop icons, widgets, and windows](../assets/软件主界面演示图.png)

*Yuna's desktop environment: apps, file entry points, and everyday widgets sit together in one usable workspace.*

## Desktop environment

### A desktop inside one application

Yuna offers a Windows 11-style desktop experience: desktop icons, wallpaper, a Start menu, taskbar, side panel, widgets, and multi-window management.

The "desktop" here is an operating environment inside the app; it does not replace the Windows shell. Its value is concentrating files, app entry points, AI windows, and status panels in one place, reducing switching among many windows and browser tabs.

App windows support dragging, resizing, and snapping; desktop icons correspond to the file system and support everyday operations such as drag-and-drop, right-click, and rename. With multiple windows, each window can have its own task and context.

![Dynamic desktop wallpaper](../assets/桌面壁纸演示图.png)

*A dynamic wallpaper sits beneath desktop icons without blocking icons or normal interaction.*

### Dynamic wallpaper

A video can be used as desktop wallpaper and kept beneath icons and the mouse so it does not get in the way. The wallpaper system keeps watching its own state: if the wallpaper layer is lost, its stacking order is wrong, or display coverage changes, it tries to recover.

When a full-screen game or similar scenario is detected, the video wallpaper can pause automatically and resume after exit, so it does not compete for GPU resources. This is an example of the principle that "visual features also have to know when to step aside."

## AI Assistant

### A general conversation entry point

AI Assistant is the general assistant you can open at any time on the desktop:

- Connect multiple model providers and manage API credentials, model parameters, and the default model.
- Present answers as a stream, with multi-turn context and attachments.
- Call tools, retrieve knowledge, or switch models and modes when needed.
- Different agents have their own roles, Skills, and tool configurations.
- The session list is separate from the main view, so history can be kept and work resumed.

![AI Assistant interface](../assets/自研运行时ai演示图.png)

*AI Assistant: model conversation is the entry point; Skills, MCP, agents, channels, and the gateway can be configured and used in one place.*

### Configurable capabilities

AI Assistant's settings are not just "model selection." The interface gives several kinds of extensions a clear place:

| Capability | Problem it solves |
| --- | --- |
| **Skills** | Let the assistant complete a class of tasks by a fixed method without rewriting the prompt each time |
| **MCP** | Connect standardized external tools and data sources |
| **Agents** | Define roles, tools, and behavior for different positions or scenarios |
| **Features** | Switch and configure specific capabilities in a structured way |
| **Channels** | Connect the assistant to instant messaging or other message sources |
| **Gateway** | Manage traffic and lifecycle among model providers, channels, and agents |
| **Tracing** | See what a call went through, how long it took, and which step failed |

The design idea here is "composability": the model is the foundation, but what really affects usefulness is often which tools the assistant can reach, which rules it follows, and which channel it appears on. Configuring these separately means users do not have to rebuild a platform for each purpose.

### Content generation and multimodal input

With the corresponding model services configured, the assistant can be used for text, image, video, music, and other content generation, as well as speech synthesis and speech recognition. The models and services actually available depend on the current configuration; Yuna does not hard-code any one provider as the only choice.

## OpenClaw Gateway

OpenClaw is the AI gateway layer embedded in Yuna, bringing model capabilities to a wider range of scenarios. It is organized around three object types:

- **Provider**: configure model services and how they are accessed.
- **Channel**: connect external messaging channels such as Discord, QQ, WeCom, Feishu, DingTalk, and WhatsApp (actual support depends on plugins and configuration).
- **Agent**: decide who responds to a message and how.

The gateway has explicit runtime states and can be started, stopped, and inspected through runtime metrics. Each window is connected to the gateway through live state, so configuration is not merely "saved on a settings page" but has real running behavior and observability.

![OpenClaw gateway interface](../assets/内置openclaw操作界面演示图.png)

*OpenClaw gateway: manage providers, channels, and agents in one place and observe gateway status.*

### Why a gateway is needed

Connecting models to external channels involves more than "sending a request":

- Multiple messages may arrive concurrently and need queuing and routing.
- Different channels have different protocols, permissions, and message formats.
- Processes may stop or restart, requiring state and error recovery.
- Users need to know whether the gateway is running, whether connections are healthy, and where failures occur.

Collecting these common needs in a gateway lets channels and agents focus on their own jobs; users can also manage everything through one interface instead of deploying a separate script for each platform.

## Everyday tools

Beyond the AI workspace, Yuna provides a set of tools for everyday desktop use:

| Tool | Purpose |
| --- | --- |
| **Browser** | A built-in web browsing entry point for looking things up or working with pages without leaving the work environment |
| **Files and resources** | Browse directories, open files, and manage desktop and shared content |
| **Downloads** | Handle ordinary downloads and BitTorrent/magnet tasks through a built-in download engine, with progress visible |
| **Screenshot and recording** | Capture screen content for keeping, sharing, or feeding to AI |
| **Audio/video conversion** | Convert formats with common multimedia engines, keeping media processing local |
| **System monitoring** | View real-time CPU, GPU, memory, disk, and network metrics |
| **Clipboard and file sharing** | Manage temporary content and sharing entry points, reducing repetitive steps |
| **DLNA casting** | Discover devices and push media, and serve as a remote control entry point |
| **Desktop widgets and sidebar** | View common information and quick actions without opening a large window |

The organizing principle for tools is "can be done in one desktop," rather than asking users to install a separate app for each small task. Whether something is enabled or available depends on the platform and configuration.

## Terminal: a real, long-running command line

Yuna's terminal is backed by a real pseudo-terminal, not simulated output. It serves both the desktop terminal and the terminal experience in coding agent.

![Yuna integrated terminal](../assets/集成终端演示图.png)

*Integrated terminal: the desktop terminal and coding agent share real command-line session capability.*

The design focuses on three things:

1. **Sessions outlive windows.** The UI is a view; the terminal process is the work itself. After closing the interface, the session can keep running, and reattaching replays earlier output.
2. **Usable under heavy output.** Large numbers of small output chunks are batched for sending and updating, reducing lag and fragmented messages.
3. **Clean termination.** Destroying a session also ends its descendant processes, so no orphan processes are left behind without management.

It is therefore suited to ongoing tasks such as builds, services, and log watching. But you should still be clear: commands run in the terminal have the corresponding system permissions, and an agent cannot bypass that.

## Extensions and composability

Yuna's extension system takes more than one form:

- **Skills** invoke methods and change how the assistant does things.
- **Plugins** extend application features.
- **MCP** connects external services and tools.
- **Model providers** extend the models available.
- **Modules** carry larger independent runtimes, such as the local model engine and Super Agent.

Different extensions have different loading and trust requirements. The more an extension can execute code, access files, or connect to external services, the more it needs explicit enablement and authorization; ordinary prompts or reference material carry lower risk.

## Design approach

### The desktop carries workflows; it is not decoration

If windows, the taskbar, sidebar, and widgets are just a fresh coat of paint, they do not improve efficiency. Yuna's design treats the desktop as a container for multitasking: AI conversations, files, terminals, and web pages can be switched between in one environment, working in parallel while each keeps its own context.

### AI is not one fixed window; multiple entry points share capabilities

The general assistant, coding agent, Super Agent, and Local Models have different interfaces but can share models, tools, Skills, and local data. Users do not have to reconfigure everything just because they move from one scenario to another.

### Make background work persistent and the foreground experience simple

The gateway, terminals, downloads, and wallpaper all need to keep running behind their windows. A good product gives each its own state and recovery mechanism while reducing what the user needs to do to a few clear controls. Persistence is borne by the system; complexity should not be passed on to the user.

### Local first and layered risk

- Local file management, terminals, media processing, and local models are handled on the machine wherever possible.
- Using cloud models, connecting external channels, and uploading or sharing content are external actions the user explicitly chooses.
- The closer a capability is to "execution" and "external impact," the more it needs visible boundaries.

## Limits

- **The desktop is an in-app environment.** It changes how you work inside Yuna and does not replace the operating system.
- **Tools depend on platform capabilities and third-party services.** Some native features are complete only on certain systems; DLNA, messaging channels, and similar features also depend on the network and the other device.
- **The gateway is not automatic hosting.** Using external channels requires valid credentials, network access, and platform permissions, and must follow the corresponding terms of service.
- **AI generation is not guaranteed to be correct.** Information such as news, data, code, and high-stakes legal or medical material should be verified yourself.

Continue reading: [Design Overview](design.md) · [coding agent](coding-agent.md) · [Frequently Asked Questions](faq.md)
