# YoruBay Design — 夜灣設計指南

2026-12-03 · Project-level design context for development agents. This is a consolidated entry point, not a redesign specification or a replacement for approved surface designs.

## Visual identity

**有燈的夜晚。夜是背景，故事是被燈照亮的地方，工具退到陰影裡。**

- Core direction: Cinematic Night (夜幕典藏); character artwork, stories and reading take priority over tool chrome.
- Use the existing night/purple/lantern palette and semantic `--yoru-*` CSS tokens. Preserve warm reading text, restrained purple selection/brand accents and meaningful lantern accents; do not paint every action purple or gold. Inspect current resolved tokens and theme variants rather than deriving a new palette from historical hex values.
- Poster-first Explore and cinematic work detail: preserve character art, established 2:3 poster presentation where applicable, readable tags and clear start/continue actions. Do not force global styling on authored HTML.
- Story reading: separate atmosphere, readable narrative and controls; retain comfortable reading measure, hierarchy and usable composer space. Tools should be available when needed without dominating.
- Player settings, Creator and admin: use calm, task-oriented surfaces, clear labels, fewer nested containers; progressive disclosure must not hide necessary actions.

Canonical sources: [visual direction](docs/yorubay-visual-direction-audit.md), [CSS ownership](docs/ui-style-ownership-2026-10-18.md), [Cinematic Night](design/night-reading-room.md), [Player UI](docs/player-ui-v2.md). Existing approved surface decisions and actual current source take precedence over historical examples.

## Interaction and motion

Local guidance informed by [Emil's design engineering skills](https://github.com/emilkowalski/skills), adapted to the existing HTML/CSS/JS architecture rather than imported as runtime code:

- Motion serves orientation, feedback and continuity; omit animation when it delays high-frequency tasks, typing or reading. Prefer brief responsive entry/exit, interruptible transitions and immediate action feedback. No universal animation duration or forced library.
- Phone sheets and swipes should follow the user's input and settle predictably. Preserve cancellation, back paths, focus, scroll position and state. Provide discoverable tap/keyboard alternatives when gestures are not available; don't hijack story scrolling or browser navigation.
- Prefer transform/opacity where appropriate; measure jank before optimizing. Respect reduced-motion preferences with usable static alternatives. Do not animate every message, list row or state change.
- Preserve existing 44 × 44 CSS px comfortable-touch guidance where applicable, safe areas, keyboard behavior and responsive layouts. Distinguish project touch targets from legal accessibility conformance claims.
- Use existing UI owners, components and CSS cascade. No new framework, animation dependency or global style override merely for visual polish.

[Taste Skill](https://github.com/Leonxlnx/taste-skill) is optional reference for visual direction and rendered review; Impeccable remains the default visual Skill and Unslop a distinct optional critique. Figma MCP remains a future workflow option if approved design files and an authorized connection exist. No external Skills, MCP, hooks or dependencies are installed by this document.

## Design correction record

Only maintainer-approved decisions belong here or in the authoritative linked document. Record date, affected surface, rejected/accepted choice, reason, and source (approved conversation/design or PR). Do not convert agent suggestions or one-off fixes into universal rules. Update existing owning documentation first if a contract changes.

| Decision | Reason / evidence |
| --- | --- |
| Keep character/story as visual focus, tools secondary | [Visual direction](docs/yorubay-visual-direction-audit.md) and [Cinematic Night](design/night-reading-room.md) |
| Reuse existing interaction/state owners before polish | [AGENTS.md](AGENTS.md); [first Skill application](docs/audits/skill-871-873-first-use-2026-10-30.md) |
| No duplicate settings or extra steps solely for a redesign | [YoruOS roadmap](docs/yoruos-platform-ecosystem-roadmap.md); [AGENTS.md](AGENTS.md) |

## Acceptance

Before editing, inspect the target and existing approved references. Use the smallest useful Skill set: game-ui-ux first for interaction/state, then Impeccable for presentation. Verify the affected complete task with existing Playwright/CI, relevant mobile/desktop widths, theme contrast, focus, keyboard, touch geometry and rendered evidence. For motion changes, check interruption, reduced motion and scroll/keyboard conflicts. Record actual checks, skipped cases and physical-device limitations separately. See [regression contract](docs/pr-regression-contract.md). This document itself does not establish test passes or new runtime acceptance requirements beyond approved scope.
