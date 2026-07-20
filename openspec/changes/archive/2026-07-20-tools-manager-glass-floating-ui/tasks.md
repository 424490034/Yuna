## 1. Foundation Components

- [x] 1.1 Create `GlassCard` reusable component under `src/renderer/src/features/ai/pages/ToolsManager/components/GlassCard.tsx`
- [x] 1.2 Create `FloatingCard` component wrapping `GlassCard` with framer-motion hover/entry animation
- [x] 1.3 Create `AnimatedList` component for staggered card entry animations
- [x] 1.4 Add glass-style design tokens to `Color.ts` (or reuse existing tokens) and verify light/dark theme compatibility

## 2. SkillManager Page Redesign

- [x] 2.1 Apply glass-style surface to `SkillManager` header, inherit card, and custom tab bar
- [x] 2.2 Replace `SkillCard` container with `FloatingCard`; preserve market grid layout and install logic
- [x] 2.3 Replace `InstalledSkillCard` container with `FloatingCard`; preserve toggle/uninstall/config actions
- [x] 2.4 Add `AnimatedList` to skill market grid and installed skill lists

## 3. McpManager Page Redesign

- [x] 3.1 Apply glass-style surface to `McpManager` header, search/filter bar, and OpenClaw share alert
- [x] 3.2 Refactor `McpServerCard` to use `FloatingCard` while preserving antd `Card` actions and drag handle
- [x] 3.3 Add `AnimatedList` / framer-motion layout animation to MCP server list (compatible with `react-sortablejs`)
- [x] 3.4 Verify drag reorder ghost class and animation do not conflict

## 4. ToolsManager Container Polish

- [x] 4.1 Apply glass-style surface to `ToolsManager` header and outer Tabs container
- [x] 4.2 Ensure tab content transition is smooth when switching between Skills and MCP

## 5. Quality & Verification

- [x] 5.1 Run `pnpm run typecheck` on affected files and fix type errors
- [x] 5.2 Run `pnpm run lint` on affected files and fix style/lint errors
- [x] 5.3 Verify `prefers-reduced-motion` disables animations
- [x] 5.4 Smoke-test core interactions: MCP connect/disconnect, skill install, drag reorder, skill enable/disable
