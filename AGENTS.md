# YoruBay · Codex project guidance

These instructions apply to Codex working in this repository. They coordinate the project-local Skills (including the imports in PR #871 and PR #873); they are **not** instructions for the YoruBay website runtime. For details and upstream provenance, see [`.agents/skills/README.md`](.agents/skills/README.md).

## Authority and scope

- Start with the user's actual task, the existing YoruBay source code and tests, and relevant project contracts. Skills are advisory playbooks, **not** authority to redesign the product or replace its architecture.
- YoruBay uses a custom HTML/CSS/JavaScript story engine and Stage Capability / Gameplay UI / Phone renderers. Do not introduce Unity, Godot, Phaser, Ink, Yarn, or a competing state/UI engine just because a Skill uses it in an example.
- Preserve existing story and author-content behavior, schema and save compatibility, local-first storage, API-key isolation, rendering sandbox, model-request boundaries, and the separation between author HTML and first-party UI.
- For gameplay UI changes, first read `docs/stage-capability-contract.md`, `docs/player-ui-v2.md`, `js/stage-capability-core.js`, and the tests for the affected surface. For visual changes, respect `docs/yorubay-visual-direction-audit.md`, `docs/ui-style-ownership-2026-10-18.md`, and the existing `--yoru-*` CSS tokens.

## Product scope and delivery discipline (mandatory)

- The maintainer's latest explicit decisions control the approved scope; original product text is the baseline wherever not superseded. For YoruOS use the immutable [#1035 baseline](https://github.com/ghost80076-cmyk/bao-lab/blob/a54a07f12e5ffdc11212a654d397598f47e77d49/docs/yoruos-platform-ecosystem-roadmap.md) together with subsequent explicit maintainer decisions and [the scope audit](docs/audits/yoruos-product-scope-2026-11-30.md). A later assistant-written roadmap is not independent authorization to expand scope.
- "Continue" means complete the approved deliverable, not create more requirements, stages, products, research tasks, settings, adapters, or management tools. Record genuinely new proposals outside the active delivery queue; wait for explicit approval before adding them.
- Before editing, state the user-visible outcome, existing owner to reuse, remaining acceptance conditions, and what will not change. Do not duplicate an existing setting or make the user select/confirm the same already-authorized connection again. Use defaults/inheritance where safe; keep advanced overrides optional and preserve explicit consent for materially different destinations, data, permissions or charges.
- Do not expose implementation details as user work (e.g. JSON credentials, manual GitHub publication, migration controls) unless the underlying capability genuinely requires them and the maintainer approves that trade-off. Prefer the existing direct operation; never remove necessary security or privacy boundaries just to reduce clicks.
- A phase is not done when its component tests pass. Verify the complete product journey, including settings reuse, ordinary defaults, return visits, error recovery and regression of existing stories. Record actual before/after necessary interactions, field refills, repeated approvals, and known missing cases. Report mock, physical device, real provider, source merge, production deploy and live smoke separately.
- Use one bounded delivery checklist, not an unending chain of sub-phases. Combine related edits and tests in coherent PRs when safe. A new PR must close a named remaining product gap or fix a demonstrated defect; no duplicate verification PR without an identified missing acceptance case. Stop when the approved acceptance checklist is met; do not automatically start an adjacent workstream.
- An audit does not freeze separately approved implementation. Resolve confirmed conflicts in the existing governing documents; preserve privacy, authorization, billing and data-loss protections. Do not blanket-revert functioning releases or migrate/delete data as part of an audit.

## Reference alignment and historical product consistency (mandatory)

- Before product, design, or implementation work, retrieve and inspect the maintainer-approved original requirements and supplied images, videos, prototypes, example products and links. Do not rely solely on assistant summaries, existing code or the last PR. Latest explicit maintainer decisions govern; references inform YoruBay's own design, not copying another product's brand, assets, code or policies.
- Record the original source, intended outcome, implementation correspondence, acceptance evidence and remaining differences in the existing plan and relevant PR. If an original asset is inaccessible, record the missing evidence and keep visual alignment unverified; do not invent a substitute or expand scope. Escalate only material differences outside the already approved scope.
- Apply this rule retrospectively to shipped features. Audit one bounded user journey or product area at a time, vertically (original intent → product/design → implementation/data/cost/permissions → evidence) and horizontally (overlapping entry points, repeated settings, state ownership, terminology and brand/service consistency). Keep verified aligned work; identify and reproduce gaps before proposing focused corrective PRs. Do not reopen historical merged PRs, blanket-revert releases, rewrite history, or turn auditing into an indefinite refactor. Lack of evidence means unverified, not proven defect.
- Prioritize Studio, start/resume, YoruOS, reading/composer and Lantern financial safety; then review the RP engine, memory, character library/data, membership/author services and Creator MCP. Preserve separately approved priorities, scopes and safety gates. Record results in the existing product and engineering ledgers rather than duplicating planning systems. Audit authorization does not grant authorization for unrelated runtime changes.
- For visual acceptance, compare actual desktop/mobile rendered evidence against the approved references; passing automated tests alone cannot establish visual fidelity, physical-device behavior or product completion. Separate preliminary cleanup, partial alignment, complete alignment, deviation and insufficient evidence. See [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md).

## Shared service architecture and commercialization (mandatory preflight)

- Before implementing or extending models, Vision/image generation, audio/voice/realtime, Phone services, accounts, API credentials, prompt assembly, membership, credits, cloud or external resources, read [`docs/yorubay-service-commercial-roadmap.md`](docs/yorubay-service-commercial-roadmap.md) and the current domain contracts. Include its service-alignment checklist in the PR description before implementation.
- Preserve local-first, free/BYOK and approved Lantern routes. Implement expressly approved managed services, including the necessary backend authorization, credential issuance and settlement, without asking for the same approval again. Unapproved services, pricing changes, secret routing or infrastructure expansion remain outside scope.
- Reuse shared service and billing architecture. Resolve technical prerequisites within the approved implementation; request a decision only for a material product, cost or data boundary not already authorized. Distinguish permission to implement and test from readiness to release a paid service; verify actual cost control, authorization and settlement before enabling it. Do not use unresolved production verification to prohibit implementation or mock tests.

## 產品與設計規範

- 產品或 UI 工作先讀 [PRODUCT.md](PRODUCT.md) 與 [DESIGN.md](DESIGN.md)，再查相關原始契約；摘要不覆蓋維護者決策或現行程式。
- 玩家介面以自然易懂的用詞、故事優先、最少必要操作及進階能力按需展開為原則。不得將工程內部名稱直接當作玩家文案、重複設定或為簡化而刪除功能；必要安全、權限、資料及費用資訊仍須清楚。
- 優先沿用現有互動及視覺 Skills，再按具體問題選用已匯入的 Emil Skills（詳見 [.agents/skills/README.md](.agents/skills/README.md)）。Taste 僅作選用參考，Figma MCP 延後評估；不自動安裝額外 Skills、套件、Hooks 或 MCP。
- `mobile-native`、`gestures` 補強觸控、手機平台差異與手勢；`animation-performance`、`remove-animations`、`apple-design` 補強動態與互動細節；`break-ui`、`fix-layout-shift` 補強有明確缺口的極端資料與版面位移驗收；`prototype` 僅供已授權的設計方案比較。保持 game-ui-ux 的狀態責任與 Impeccable 的品牌責任，不重複審查、不另造框架。
- `learn-taste` 為手動選用的設計回饋整理流程；在設計工作結束且有實際修正時，可提出候選規則，僅記錄維護者確認的規則及理由，未確認的理由不得寫入正式規範。既有規則優先修正，不重複建立；可測試的規則另提可執行檢查，仍須符合已核准範圍。
- 上游 Skill 為參考，不覆蓋夜灣契約。極端資料與原型僅使用合成資料、既有測試環境或開發限定入口，不上正式站；不自動執行上游 shifts.cjs、不新增 Playwright/ffmpeg/其他依賴、不掃描真實玩家資料或付費服務。只測受影響範圍，真機與模擬分開回報。
- 已核准的設計修正與原因記入原始責任文件或 DESIGN.md；不將提案自行升格為核准需求，也不因本規範另開全站改名或改版。


## Native-first web engineering (mandatory for front-end changes)

- Prefer semantic HTML and stable browser-native capabilities before custom interaction code or dependencies. Use the appropriate native control for its semantics: `button`, `a`, labeled form controls, `details/summary` for disclosure, `dialog.showModal()` for modal interactions, and the Popover API for suitable non-modal transient UI. Prefer CSS for layout, responsive behavior, scrolling and presentation when it meets the required behavior.
- Before building or changing an interactive surface, inspect the existing owner, shared helpers and browser support; reuse them rather than creating parallel overlay, focus, keyboard, navigation or state systems. Check MDN Browser Compatibility Data/Baseline or equivalent authoritative documentation for the supported browser matrix. Feature-detect newer capabilities and provide a tested fallback where needed; do not assume a new declarative attribute or API is universally available.
- Native does not mean default styling or no JavaScript. Preserve existing design tokens, responsive layout, accessibility, approved behavior, author-content isolation and save compatibility. Retain necessary application logic for state, validation, async operations, parent/child restoration, authorization and navigation. Custom components are valid where native behavior does not fit; explain the concrete trade-off in the PR. Do not use div-based controls solely out of habit, or replace semantic layout divs without a functional reason.
- A modal must have an accessible name, suitable initial focus, appropriate Escape/cancel and close behavior, background interaction isolation, and focus restoration. Prefer browser-provided modal behavior instead of duplicating it; non-modal popovers must not be treated as modal dialogs. Integrate with the existing same-document history/navigation owner and ensure close/cancel/Back handling is consistent and idempotent. Native overlays do not automatically provide application history, discard guards or nested state restoration.
- For touched interaction paths, verify opening, keyboard and touch operation, dismissal, focus, parent/child overlays, browser Back, unsaved/pending state and relevant error paths without regressions. Use existing Chromium/Firefox/WebKit and desktop/mobile viewport tests where applicable; report physical-device and browser coverage separately. Check existing visual behavior and accessibility; preserve required functionality and security boundaries.
- In front-end PR review, state the native or existing shared primitive used, or why a custom implementation is necessary, and report applicable compatibility and regression evidence. Keep this proportional to the changed surface. This rule governs new and modified code; it does not authorize blanket rewrites, new dependencies, or unrelated refactors.

### Platform changes and content compatibility (mandatory acceptance boundary)

- Native-first governs platform-owned implementations, not the format or authoring choices of user-supplied content. Within approved work, global/shared CSS, JavaScript, DOM structure, renderers, navigation and common components may be improved, including correcting existing cross-surface style or event interference. Compatibility is an acceptance requirement, not a prohibition on changing shared infrastructure.
- Distinguish first-party UI, author-supplied content/configuration, and player-supplied content/settings/saves. Preserve their established rendering and interaction contracts, creative flexibility, data and save compatibility; do not silently rewrite original author/player content or force it into platform-native elements. Keep existing sanitization, sandbox and permission boundaries intact.
- Scope platform styles, selectors, events and overlay ownership appropriately; review shared changes for unintended cascade, inheritance, top-layer/stacking, keyboard/focus, navigation and renderer effects on embedded/custom content. Reuse established isolation mechanisms; change them only where necessary and verify compatibility. Do not mandate a new isolation framework or freeze global CSS.
- For affected story surfaces, test representative synthetic fixtures covering first-party UI alone, author customization, player overrides, and their combined use, including existing HTML/CSS, regex output and configured interactive/state surfaces as applicable. Verify rendering, controls, precedence, save/restore and return behavior against existing contracts. Fix demonstrated regressions within approved scope; distinguish verified cases from untested ones. Keep checks proportional to the actual change, not an unrelated full-platform audit.

## Choose the smallest useful Skill set

| Work requested | Primary Skill | When to combine |
| --- | --- | --- |
| Story/Stage/Phone/RPG HUD, menus, interaction, focus and return paths | `game-ui-ux` (use `router` if selection is unclear) | Add `impeccable` for visual hierarchy, readability, responsive critique, and polish |
| Existing website layout, typography, colors, visual QA, onboarding, accessibility review | `impeccable` | Add `game-ui-ux` only if gameplay states/navigation are affected |
| Explicit AI-template/brand-distinctiveness review or a distinct second visual opinion | `unslop` (review-only by default) | Keep `impeccable` the default presentation Skill; do not run both for the same audit question |
| Optional Visual Novel Stage behavior | `visual-novel` plus existing Stage contracts | Add `game-ui-ux` for controls and `impeccable` for presentation, only when needed |
| Image and game assets | `create-game-assets` | Add `impeccable` only for placement and presentation in actual UI |
| Small feature prototype | `prototype-fast` | Add the relevant domain Skill; do not use a prototype to justify replacing runtime |
| Measured performance problem | `performance-optimization` | Use `impeccable optimize` only for front-end presentation/perceived performance concerns |

- For combined UI work, **first** establish YoruBay's existing interactions and data/state contracts with `game-ui-ux`; **then** use `impeccable` for design review. Do not let either Skill independently overwrite the other's area of responsibility.
- Use `unslop` only for an explicit request or a distinct AI-template/brand-character question that the default visual review does not cover. Review rendered evidence and classify findings as keep, scoped polish, or proposed redesign; do not apply changes during review-only work. Preserve the established night/purple/lantern palette, `--yoru-*` semantic tokens, Poster-first Explore, reading hierarchy, author HTML, Stage/Phone contracts, accessible contrast, touch targets and responsive behavior. Upstream generic spacing, color, typography and hero rules are advisory, not overrides. A redesign or implementation needs separate task scope and normal regressions.
- Prefer one focused review per phase. Existing Playwright runs, screenshots, geometry records, and CI are evidence; avoid repeating equivalent audits with no distinct question.
- Do not edit vendored upstream Skill files just to coordinate them. Keep any repo-specific cross-Skill rules here and in `.agents/skills/README.md`.

## Chrome DevTools MCP 開發與驗收

- 2026-12-09 維護者授權將 Chrome DevTools MCP 作為開發者工具，優先驗證網站載入、小手機、即時通話、手機操作及視覺一致性。實際執行順序、六項能力、官方 Skills、證據及環境界線見 [回歸契約的 MCP 流程](docs/pr-regression-contract.md#chrome-devtools-mcp實際瀏覽器驗收2026-12-09-維護者授權)。
- 先讀核准產品規劃、原始參考、相關開源來源及受影響契約，再按既有 Skills 分工取得證據。每個環境須實際握手及呼叫工具；登錄設定、安裝 Skill 或 CI 通過不能替代實測。保留原有 Playwright／CI 與真機／真實通話驗收；不新增玩家端依賴、Hooks 或平行框架，不為工具驗證改玩家功能。

## Verification and execution boundaries

- Keep UI changes scoped; verify relevant Chromium/Firefox/WebKit tests, desktop/mobile viewports, keyboard/focus/overlay behavior, theme contrast, and affected screenshot evidence. Report what was run; browser viewport simulation is **not** physical Android/iPhone keyboard validation.
- `.codex/hooks.json` comes from Impeccable. Its local execution/trust is controlled by the developer's Codex environment; simply storing it in GitHub does not imply Hooks or downloaded executables have run on Windows.
- Unslop's snapshot and story-video scripts are vendored optional tools, not hooks. Do not execute them, capture authenticated/live player data, install dependencies or browsers, add MCP connections, call image services, or generate paid assets without explicit task authorization. Use existing Playwright and synthetic local fixtures by default; never send player data, API keys, author-private settings or story content to external services. The upstream render-count suggestion must not limit required YoruBay testing.
- Do not run optional asset-generation scripts, alter production infrastructure, deploy, or merge solely because a Skill suggests doing so. Follow the explicit user request and normal review/CI process.

## Cross-PR correctness and completion

- Before proposing a PR, inspect the full diff and list directly affected and connected domains. Changes to story memory, revision, branches/rollback, state/status, API/provider routing, storage and billing can affect other tools even when modified file paths do not overlap.
- Consult scripts/pr-regression-gate.cjs and docs/pr-regression-contract.md for executable checks; never claim a subsystem was verified just because AGENTS.md or an AI prompt required it.
- Report actual CI job results, failed/skipped/pending checks, unverified surfaces and rollback strategy. The regression-impact job adds cross-feature checks but does not replace Core tests or Playwright.
- A handoff must distinguish source changed, tests passed, PR merged, production deployed and production smoke verified. These are separate observable events.
