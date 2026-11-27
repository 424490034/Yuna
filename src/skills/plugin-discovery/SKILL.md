---
name: plugin-discovery
description: "Discover and recommend suitable plugins when the user's task needs an external app, service, or capability unavailable through built-in or already connected tools. Searches plugin marketplaces via the searchPlugins tool and reports candidates with installation status."
---

# Plugin discovery

## Scope

This skill discovers and recommends plugins. It does not install, enable, disable, or uninstall plugins. Installation and lifecycle management are user actions in the plugin settings panel; this skill only reports what the `searchPlugins` tool returns. Do not treat a recommendation as permission to perform management operations, and never fabricate an install tool.

For an explicit plugin-management request, tell the user to use the plugin settings panel; do not invent a management tool or substitute another recommendation for the requested action.

## When to discover

Use built-in capabilities first, then already installed and enabled plugins. If those cannot fulfill the task, discover a suitable integration early when the user asks to use an external app, access account data, or perform a specialized workflow. The user does not need to say "plugin". Examples: "How can I test APIs with Postman?", "List my files in Tencent Docs", or "Read my Figma design files".

Search before substituting a long manual tutorial, inspecting unrelated project files, writing a custom integration script, opening a browser login flow, or asking the user to paste account data. If `searchPlugins` is unavailable or returns no usable result, explain that and continue with available tools or an appropriate manual fallback. Web and scripts remain valid fallbacks.

Do not search merely because the topic mentions an app or an API. Pure conceptual questions, syntax explanations, or tasks fully supported by connected tools do not need plugin discovery. Loading this skill never requires recommending a plugin: first verify task fit.

## Build a search query

Translate the task into search keywords before calling `searchPlugins`:

- If the user names a provider or product, search its name first (for example, `Postman` or `Figma`). Keep the brand; do not append the whole task or substitute another provider. Add a capability term only when needed to distinguish results. If the named provider is not found, a second search may use a known alias or localized name for the same provider (for example, `腾讯文档` → `Tencent Docs`), not a different provider or a generic category.
- Without a named provider, extract one core capability into about 2–4 keywords, such as `API testing debugging` or `database table schema`. Do not guess a brand merely to obtain results. Search separate capabilities separately only when each is necessary for the task.
- Omit conversational wording (such as "help me"), unrelated project context, secrets, personal information, file contents and concrete account/resource IDs. Do not turn the entire user request into a query.
- Matching is substring-based against name, description, tags and category (case-insensitive), not semantic understanding: a result may match only part of a query. Read the returned descriptions to check task fit. If there is no suitable result, make at most one additional search with a narrower capability phrase (`database table schema` → `table schema`), dropping broad action words such as `query` or `manage`. Stop after two searches for the same capability; do not broaden repeatedly until something appears.

Examples (query construction, not an instruction to recommend a particular plugin):

| User task | First query | Optional second query if no suitable result |
| --- | --- | --- |
| Test an API with Postman | `Postman` | `Postman API` |
| Help me check an API for problems | `API testing debugging` | `API testing` |
| Manage API collections and environment variables | `API collections environment variables` | `collections environments` |
| Check CI for a GitHub pull request | `GitHub` | `GitHub CI` |
| View database table schemas | `database table schema` | `table schema` |

A matching name or high rank alone does not establish suitability. If the descriptions do not support the requested capability, do not recommend; explain the gap and continue independent work.

## Read the result

Each result carries an `installed` flag:

- `installed: true` — the plugin is already on this machine. Check `enabled` before claiming access: an installed but disabled plugin needs the user to enable it in the plugin settings panel first. Prefer usable installed capabilities; never recommend an installed plugin for another installation.
- `installed: false` — an install candidate from a marketplace. The user installs it through the plugin settings panel; give the exact plugin name and its `marketplace` origin so the user can find it.

`installed` does not mean connected or authorized: check the tools actually exposed in the current session before using a plugin capability. Never treat the currently loaded tool list as a complete directory.

## Recommend and continue

When a plugin materially helps, recommend at most one plugin per user request: the exact plugin name, its marketplace, and a short reason tied to the user's task and the returned capabilities. Search may return multiple alternatives; compare their actual capabilities and pick the best fit. Do not force a recommendation if the task does not establish a useful choice.

A recommendation is optional and never blocks independent work. Continue the task as far as available tools allow. Never claim installation or enablement succeeded without the user confirming it, and only use newly available capabilities after they appear in the current session. Do not request host tokens, service metadata or credentials as model-visible content.
