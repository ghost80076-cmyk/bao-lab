# YoruBay · Curated game-development agent skills

These files are **Codex project-local instructions**, not a runtime feature, website deployment, or global installation on the developer's PC.

- Upstream: https://github.com/gamedev-skills/awesome-gamedev-agent-skills
- Source commit: `19d93f97c9c1ea0f8b306e77aa81e0d3e352d3e9` (pinned at import)
- Upstream terms: Apache-2.0; see `UPSTREAM-LICENSE` and `UPSTREAM-NOTICE`.
- Installed: `router`, `game-ui-ux`, `visual-novel`, `create-game-assets`, `prototype-fast`, `performance-optimization`.
- Contents include local `SKILL.md` files with their bundled references, assets, scripts, and agent metadata.
- No installer ran on the user's Windows machine. Codex should discover project skills after switching to a working copy containing this commit. For missing router-selected skills, prefer the repository's existing architecture and explain the gap rather than silently installing a new engine.

## YoruBay integration guidance

YoruBay is a custom HTML/CSS/JavaScript Story Engine with a Stage Capability Resolver, safe Gameplay UI and Phone renderer; it does **not** become Godot, Unity or Phaser by installing these files.

Before implementing or changing a player-facing Stage, consult `docs/stage-capability-contract.md`, `docs/player-ui-v2.md`, `js/stage-capability-core.js`, and current tests.

- `game-ui-ux`: review mobile viewport, virtual keyboard, safe areas, focus, return paths, readable content, and overlay navigation.
- `visual-novel`: reference quality-of-life and presentation requirements for an **optional** future Visual Novel Stage; do not replace generative storytelling with fixed Ink/Yarn nodes.
- `create-game-assets`: maintain attribution/provenance, art-direction and asset acceptance; its scripts are optional local tools and must not run against player data.
- `prototype-fast`: build a narrow end-to-end demonstrator before larger Stage changes.
- `performance-optimization`: measure bottlenecks before optimizing and preserve low-motion/static fallbacks.

Do not weaken the existing constraints against untrusted author JavaScript, API-key access, prompt/memory writes, gameplay schema bypasses, or new model requests. Treat Skills as optional developer playbooks, not product authority.

No production runtime, billing, cloud deployment, website assets, or user content is modified by this import.

## Checks

Verify that Codex lists the six game-development skills, `impeccable`, `unslop`, and the nine Emil skills documented below when opening a checkout containing their imports. If Codex does not detect them, inspect its project skill discovery settings; do not assume a global Windows install. Validate any subsequent product changes in separate PRs with core and browser regressions.

## 產品與設計規範

相關工作先讀 [PRODUCT.md](../../PRODUCT.md) 與 [DESIGN.md](../../DESIGN.md) 的繁體中文規範：故事優先、玩家導向語言、降低認知與操作負擔、進階能力按需展開。原八個 Skills 分工不變；另選擇性匯入九個 Emil Skills。動態效果參考 DESIGN.md，不引入 Taste 套件、不設定 Figma MCP、不重複審查或自動安裝工具。


## Working with Impeccable (PR #873)

- In addition to the six game-development Skills above, the project includes the independently sourced `impeccable` Skill in `.agents/skills/impeccable/` (upstream: https://github.com/pbakaus/impeccable; its own `LICENSE` and `NOTICE.md` apply). It is a **Codex development aid**, not part of YoruBay's runtime.
- Codex's repository-wide coordination rules are in [`AGENTS.md`](../../AGENTS.md). Do not modify the pinned upstream `router/SKILL.md` or `impeccable/SKILL.md` merely to add local routing advice.

### Which Skill owns what?

| Situation | Default selection | Responsibility |
| --- | --- | --- |
| Gameplay HUD/Stage/Phone screen flow, focus or UI-state contracts | `game-ui-ux` (optionally `router`) | Behavior, navigation, safe areas and contract compatibility |
| Visual hierarchy, typography, spacing, contrast, responsive presentation, first-run UX, visual review | `impeccable` | Presentation and independent critique; preserve YoruBay's established design |
| Both interaction and appearance change | `game-ui-ux` **then** `impeccable` | Settle interactions and data boundaries first, review the rendered visuals second |
| Visual Novel mode | `visual-novel` when explicitly relevant | Optional Stage-specific presentation/QoL, not a replacement for LLM-driven storytelling |

Keep Skill loading minimal. An Impeccable `audit` is not a substitute for Playwright functional regressions, and a `game-ui-ux` review is not permission to replace the site's color tokens or typography.

### Impeccable execution boundaries

The official `.codex/hooks.json` may invoke Impeccable's detector after UI edits. Whether Codex trusts/runs those Hooks on a local computer is separate from installing files in GitHub. Do not report Windows execution or Hook activation as verified without observing it. For the first combined task, prefer review-only `impeccable critique` / `impeccable audit`; require a separate, scoped implementation and tests for any fixes.

Use existing `tests/e2e/`, GitHub Actions, screenshot and geometry audits, and the relevant Stage/Phone/Reader contracts as the acceptance baseline. Real-device virtual-keyboard checks remain separate from simulated viewport tests.

## Working with Unslop (optional independent design review)

- Upstream: https://github.com/heydamir/unslop, created by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)).
- Pinned source commit: `620163eedb3529d9cd23a3994ed8d287d06f760d`; CC BY 4.0. See [`unslop/LICENSE`](unslop/LICENSE), [`unslop/CITATION.cff`](unslop/CITATION.cff), and [`unslop/NOTICE.md`](unslop/NOTICE.md).
- The complete upstream `skills/unslop/` subtree is copied unchanged, including references, images, agent metadata and optional scripts. Root license and citation are copied beside it. No plugin installer, examples, upstream test suite, global configuration, package changes or hooks are imported.
- `impeccable` remains the default visual Skill; `game-ui-ux` owns interactions and gameplay state. Select `unslop` for explicit anti-template/brand-character review or a separate, well-defined second opinion, not as a mandatory second audit for every PR.
- Default to review-only: use local synthetic screenshots and existing Playwright evidence, report concrete findings with screen/selector and impact, keep good screens unchanged, and propose scoped fixes. Implement only when the user's task authorizes changes. Preserve the night/purple/lantern brand, semantic tokens, author HTML isolation, Poster-first layout and gameplay/Phone/Reader contracts. Never adopt a generic SaaS palette or desktop density at the expense of mobile accessibility.
- Do not run upstream snapshot or story-video scripts, install Playwright/Chromium/ffmpeg, connect image MCPs, generate paid assets, or capture authenticated or private content merely because the Skill suggests it. No new CI hooks or runtime dependency; use existing regression checks. See [`AGENTS.md`](../../AGENTS.md) for precedence and verification boundaries.

## Emil Kowalski Skills（選擇性匯入，MIT）

- 上游：https://github.com/emilkowalski/skills；固定提交 [f2a50de0df80919bea4a498af1c7d2b38bce5ebf](https://github.com/emilkowalski/skills/tree/f2a50de0df80919bea4a498af1c7d2b38bce5ebf)；[MIT 授權](EMIL-LICENSE)、[來源紀錄](EMIL-NOTICE.md)。九個 Skill 子目錄直接放入專案 `.agents/skills/`，保留上游內容，不是玩家端套件或 Windows 全域安裝。

| Skill | 適用範圍 |
| --- | --- |
| `learn-taste` | 設計回饋整理；手動選用、提出候選、只寫已確認的規則及理由 |
| `mobile-native` | 手機視窗、鍵盤、觸控、safe area；真機限制另列 |
| `gestures` | 有明確需求的滑動、拖曳、面板；保護返回、捲動、焦點 |
| `break-ui` | 以合成資料測長文字、空狀態、特殊字元與大量資料 |
| `fix-layout-shift` | 已發現的載入與互動位移；優先使用既有測試 |
| `animation-performance` | 已量測的動態卡頓 |
| `remove-animations` | 移除干擾高頻操作的動畫 |
| `apple-design` | 流暢一致的互動原則，不複製 Apple 品牌或替換既有設計 |
| `prototype` | 已授權的方案比較，只使用開發環境 |

先讀 AGENTS.md、PRODUCT.md、DESIGN.md 及受影響契約，按問題挑選最少 Skills。game-ui-ux 保持行為與狀態責任，Impeccable 保持視覺責任，Unslop 仍為獨立選用審美檢查。上游建議不構成擴張任務、改動架構、加套件或重複整站審查的授權。原型及測試切換不得進正式站。附帶的 shifts.cjs 只保留供參考，預設不執行；不安裝新瀏覽器、ffmpeg 或依賴、不取用真實玩家資料或憑證。使用現有 Playwright/CI，依任務選擇合成資料、慢速載入或受影響尺寸；未實測項目照實標記。

## Chrome DevTools MCP 配合方式（2026-12-09）

Chrome DevTools MCP 提供實際操作、截圖、手機模擬、Console、Network、Performance、DOM／CSS 證據，沿用上面的產品與 UI/UX 分工，不另造設計或執行框架。網站載入、小手機、即時通話、手機體驗及視覺一致性優先；[完整流程與六項能力](../../docs/pr-regression-contract.md#chrome-devtools-mcp實際瀏覽器驗收2026-12-09-維護者授權) 納入既有回歸契約。

官方 [ChromeDevTools Skills](https://github.com/ChromeDevTools/chrome-devtools-mcp/tree/main/skills) 按需要安裝在開發環境：chrome-devtools（MCP 操作）、debug-optimize-lcp（載入）、a11y-debugging、cookie-debugging、memory-leak-debugging、inspect-in-devtools、troubleshooting。CLI Skill 僅另有 CLI 需求時採用，不為 MCP 加裝全域 CLI。記錄上游提交、MCP 版本與安裝位置；更新時核對實際工具 schema。本機安裝不代表專案、雲端或排程環境已安裝，也不代表所有 Skills 已執行。

互動先用 game-ui-ux，手機平台問題配 mobile-native／gestures，視覺由 impeccable 負責；performance-optimization 維持先量測再優化，debug-optimize-lcp 補充分段分析。其他既有 Skills 僅按具體缺口選用。正式站 smoke 以公開資料為限，完整故事／小手機／通話用既有合成 fixtures；保留原有 CI，真機、真實服務及計費另列。不上傳玩家資料、不新增網站依賴、不自動執行上游腳本或啟用 Hooks。
