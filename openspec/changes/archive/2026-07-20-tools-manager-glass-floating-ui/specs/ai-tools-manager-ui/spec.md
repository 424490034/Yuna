## ADDED Requirements

### Requirement: Glass card visual style
The system SHALL provide a reusable glass-style card component that renders with a semi-transparent background, backdrop blur, soft shadow, and rounded corners.

#### Scenario: Default glass card render
- **WHEN** a glass card component is rendered
- **THEN** it displays a translucent background with `backdrop-filter: blur(12px)`, a subtle border, and a soft drop shadow

#### Scenario: Glass card adapts to hover
- **WHEN** the user hovers over a glass card
- **THEN** the card lifts slightly and its shadow deepens without changing layout dimensions

### Requirement: Floating animation
The system SHALL animate cards on entry and hover using hardware-accelerated transforms only.

#### Scenario: List entry animation
- **WHEN** a list or grid of cards is mounted
- **THEN** cards fade in and translate upward with a staggered timing

#### Scenario: Reduced motion compliance
- **WHEN** the user has enabled prefers-reduced-motion
- **THEN** entry and hover animations are disabled or reduced to opacity-only transitions

### Requirement: Page-level glass containers
The system SHALL apply glass-style surfaces to page headers, tab bars, search bars, and control cards in ToolsManager, McpManager, and SkillManager.

#### Scenario: ToolsManager header glass surface
- **WHEN** the ToolsManager page is rendered
- **THEN** the header area uses a glass-style background consistent with the card components

#### Scenario: SkillManager inherit card glass surface
- **WHEN** the SkillManager page is rendered
- **THEN** the inherit OpenClaw switch card uses a glass-style background

### Requirement: Functional preservation
The system SHALL preserve all existing interactions, loading states, and data flows after the visual redesign.

#### Scenario: MCP server connection still works
- **WHEN** the user clicks the connect/disconnect button on an MCP server card
- **THEN** the original connection logic executes and the loading state is visible

#### Scenario: Skill install still works
- **WHEN** the user clicks install on a skill market card
- **THEN** the original installation flow executes and the installing state is visible

#### Scenario: Drag reorder still works
- **WHEN** the user drags an MCP user server card to reorder
- **THEN** the original sortable drag-and-drop behavior remains functional