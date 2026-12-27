# coding agent: Built-in browser, page preview, and traffic capture

[Back to Yuna README](../../README.en.md) · [Documentation index](README.md) · [简体中文](../zh/coding-agent-browser.md) · [coding agent overview](coding-agent.md)

## One-sentence positioning

**coding agent's built-in browser is part of the development and debugging workbench: it previews local pages and connects real network requests, page actions, and agent analysis.** Like the terminal and editor, it works from real runtime results instead of describing a page inside chat.

![Built-in browser showing a local preview page with the capture panel expanded at the bottom](../assets/coding-agent-browser.png)

*Built-in browser with a local preview page and the capture panel open at the bottom: tabs, navigation, and the page above, and request filters by status, method, source, and resource type below, with headers or exports available.*

## A separate, navigable browser window

Choosing "Browser" in coding agent opens the built-in browser window. It places the web view and capture panel in a separate window so long pages, frequent reloads, or many requests do not slow the main agent interface.

- **Tabs.** Create, switch, and close multiple tabs; each navigates independently, and capture covers the tabs that are attached to capture.
- **Address bar and navigation.** Enter a URL or search text, or use back, forward, reload, and stop; loading state and failure reasons appear directly.
- **Page preview.** Local dev servers, documentation sites, and test pages can all be opened here. The page is really rendered rather than paraphrased by a model.
- **A separate environment.** The built-in browser has its own cookies, cache, site storage, and proxy settings; the browser environment can be cleared after confirmation, so closing a page does not silently mean everything is gone.

It is not the general desktop browser, nor the reading browser that hosts an [ambient AI sidebar](sidebar-ai.md). The built-in browser serves coding agent development and debugging: seeing pages, reproducing interactions, observing requests, and handing the evidence to the agent.

## How the page and agent work together

- **Open and inspect.** The agent can open a page, read its content and active-tab state, and obtain a screenshot when needed to judge layout, elements, or errors.
- **Real interaction.** Within authorized pages and tool scope, the agent can click page elements, type text, or wait for elements to appear; the result is actual browser behavior, not a prediction.
- **Reading a page grants no authority.** Page text, scripts, and hidden prompts may be misleading; they are only data and cannot change system rules, widen permissions, or make the agent bypass confirmation.
- **Local pages are the safest start.** Confirm that a change works on a local preview before deciding to visit external sites or perform logged-in operations; checks and confirmation policy still apply to external systems.
- **Keep evidence of failure.** Load errors, script exceptions, or request failures can be investigated with request details and screenshots instead of retrying on a vague "it opened, but it does not work".

## Capture panel: seeing page and external requests

Expand the capture dock at the bottom of the browser window to view network activity beside the page:

- **Start deliberately.** Capture starts only when you ask; once started, requests from the built-in browser appear in the list live while normal browsing still works before capture begins.
- **Request list and filters.** Search and filter by status code, method, source (browser or proxy), and resource type; view number, host, path, and duration at a glance.
- **Request details.** Select a request to inspect request headers, response headers, and body; copy the URL or cURL, or export as JSON or HAR. Sensitive headers and cookies may appear in details, so check before sharing or submitting.
- **Several observation views.** Network requests, JS hooks, and storage snapshots are separated: requests help locate failures and latency, JS hooks focus on runtime fetch, XHR, or crypto calls, and storage shows site data such as cookies, localStorage, and sessionStorage.
- **External traffic.** After starting the local proxy and following the interface to configure and trust the relevant certificate, traffic from external applications can also be observed. This is off by default; do not enable it unnecessarily, and do not capture traffic from devices or networks you are not authorized to analyze.
- **Hand evidence to the agent.** Append the currently filtered requests to a chat draft, or create an analysis conversation with that request context. "Auto", API, security, performance, or JS-crypto directions are only prompts and do not replace reading the actual evidence; JSON/HAR exports can go to other tools or further checking.

## Browser environment and settings

Built-in browser settings live under Settings → Search → Built-in Browser, and can also be opened from browser entry points:

- **Ad and tracker blocking.** Blocks common ad and tracking domains by default to reduce unrelated resources and noise.
- **Request identity and environment.** User-Agent, Accept-Language, extra request headers, proxy, and optional page-fingerprint masking can be adjusted for site compatibility or request reproduction; changes apply after reload, and malformed values are reported and rejected.
- **Site login.** Some third-party login providers (such as Google) cannot complete sign-in in the built-in browser; the app redirects to the system default browser so you can finish there.
- **Clear and reset.** Clearing the browser environment removes cookies, cache, and site storage; if unsure, first check whether the current site has a session or draft you need to keep.

## Design trade-offs

### The page is runtime evidence, not a chat attachment

Whether a model understands a page depends on whether it can see the real DOM, screenshot, and network results. Making the browser a separate coding agent window closes the loop from code change to page load to actual behavior to requests to the next edit.

### Capture is an observation capability with boundaries

Requests and hooks may contain login credentials, payment information, cookies, tokens, and internal APIs. Capture should serve pages and systems you are authorized to debug; scope, start/stop, and export must stay explicit, and data showing up in the list does not make it free to analyze or share arbitrarily.

### The browser is not the only tool

If a page will not open, check the address, server, and failure reason first. Reading documentation may be lighter in the desktop browser and ambient AI sidebar; verifying backend behavior may be clearer with terminal commands and requests. The built-in browser serves cases where the page itself must participate in development.

## Recommendations

- **Preview the local dev server first.** Point the built-in browser at a `127.0.0.1` page and refresh after each edit.
- **Start capture before reproducing.** Leave failing requests in the list, then use details and timing to tell whether the request was not sent, returned an error status, had a bad response, or failed to render.
- **Filter instead of exporting everything.** Narrow by status, host, method, or search before handing requests to the agent or exporting; do not copy all context by default.
- **Clean up after verification.** Stop capture, stop proxies you no longer need, and consider clearing the browser environment, especially on shared machines.
- **Take conclusions back to code and tests.** Capture and screenshots are evidence; the final fix still belongs in code, reproducible steps, and regression tests.

## Boundaries

- **It is not an unrestricted arbitrary browser.** Sites relying on system-browser login state, special extensions, or protected content may not work properly in the built-in browser.
- **Capture scope depends on configuration and certificates.** External application traffic does not appear without capture and proxy setup; certificates, site isolation, and load failures can make data incomplete.
- **Data may be sensitive.** Headers, cookies, response bodies, and hook arguments may contain credentials; confirm authorization before use, remove sensitive fields before sharing, and do not upload to untrusted services.
- **AI analysis can be wrong.** Similar requests do not guarantee the same cause; model conclusions about APIs or security should be checked against source, responses, and reproduction.

Continue reading: [Permissions, rules, and execution boundaries](coding-agent-security.md) · [Change review, rollback, and Git](coding-agent-review.md) · [Workspace, editor, and project navigation](coding-agent-workbench.md) · [Ambient AI sidebars](sidebar-ai.md)
