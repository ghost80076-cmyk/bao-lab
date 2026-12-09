# YoruBay — Cross-feature PR regression contract

## Purpose

This adds a deterministic regression-impact gate *in addition to*, not instead of, existing Core tests, Maintenance core, Fast Browser E2E and scheduled Full Browser E2E. This is not a new world-state engine and does not rely on an AI agent remembering a checklist.

Every pull request targeting main runs the regression-impact job without path-based workflow filters. The gate diffs the *full base/head commit range*, maps changed paths to affected domains, executes connected tests and writes executed tests/results to the GitHub job summary. Missing test files, non-zero test exits, timeouts and invalid git diffs cause failures.

The rules are scripts/pr-regression-gate.cjs; their tests are tests/pr-regression-gate.test.cjs. An unfamiliar source path still receives a baseline story/frontend regression suite. Documentation-only diffs are logged but do not run runtime tests.

## Impact map

| Changed area | Connected contracts |
| --- | --- |
| Memory, Context Pack, Canon, full-story rebuild and maintenance | Memory summary, truncation and context resume **plus story rollback/revision/status ownership** |
| Story revision, branches, world/NPC state | Branch/rollback/state snapshot **plus memory ownership** |
| Model routing, API/provider requests | Request lifecycle/provider contract, policy guard **plus memory request guard** |
| Storage, library and backup | Durability, backup recovery, rollback |
| UI, stage, gameplay and phone | Gameplay engine, user preferences, creator gameplay and story reader |
| Worker, provider settlement and wallet | Reservation, settlement, diagnostics and provider transport |
| Author data/content | Import, character readiness, work package |
| CI, tooling, AGENTS.md | E2E group manifest integrity |
| Unclassified source file | Basic frontend extension and story integrity |

The focused job cannot prove real-device behavior, live provider responses, production cost settlement, migrations or deployment safety. Existing cross-browser E2E and targeted production smoke procedures remain independent evidence. Where coverage is missing, add a named rule and executable tests rather than removing the gate.

## PR handoff contract

1. State the behavior changed and explicitly state excluded behavior.
2. Identify possible effects on memory, statuses, revision, branch/rollback, model routing, wallet, UI, local storage and author tools; explain exclusions.
3. Link actual test evidence; differentiate mocked provider tests from live provider checks. Keep failed, skipped and unverified areas explicit.
4. Note separate Pages, Worker, AWS relay and migration dependencies. Passing tests is not permission to deploy.
5. Explain persisted-data risks and rollback path.

The template at .github/pull_request_template.md provides review prompts, but checkboxes are advisory, not a security boundary.

## Required status checks: repository settings

An administrator must configure main branch rulesets or branch protection to require the **regression-impact** job **and existing key jobs** from Core tests, Maintenance core, and Fast Browser E2E. Select the names of real passing check runs from the PR UI rather than assuming a filename equals a check name. Require an up-to-date branch and do not bypass pending, failed or skipped checks. If desirable, include administrators.

At audit time (2026-11-02), the connected GitHub integration returned 403 Resource not accessible by integration for the branch-protection read, so we **cannot confirm or enable** those admin settings from this connection. Creating a GitHub Actions workflow alone does not make it a required merge check.

The gate does not use paid model requests, expose keys, deploy, merge or mutate production data. Its GitHub Actions permissions are read-only.


## Chrome DevTools MCP：實際瀏覽器驗收（2026-12-09 維護者授權）

Chrome DevTools MCP 是既有 Playwright／CI 之外的開發者診斷與驗收工具。優先用於網站載入效能、故事小手機、即時通話、手機操作體驗及視覺一致性；不加入玩家端，不新增網站套件、Hooks 或另一套測試框架。工具安裝或一次 smoke 不代表產品旅程完成。

### 開工與環境檢查

1. 回讀維護者核准的原始產品規劃、原圖／影片／原型、參考資料及相關開源專案來源，再讀 PRODUCT.md、DESIGN.md、AGENTS.md、受影響契約與現行測試。沿用既有產品台帳及在途 PR，記錄來源、對應實作、差異及證據缺件；不以工具或上游 Skill 擴張範圍。
2. 實際讀取本次需要的 SKILL.md：互動／小手機先 game-ui-ux；手機平台問題選 mobile-native／gestures；視覺由 impeccable 負責；已量測瓶頸用 performance-optimization，位移／動態問題再選對應 Skill。chrome-devtools 負責取得瀏覽器證據，debug-optimize-lcp 負責 LCP 診斷；不重複進行等價全站審查。
3. 每個執行環境各自檢查 MCP：確認 Node、npm／npx、Chrome 的實際路徑和版本；執行 codex mcp get chrome-devtools，再完成 initialize、tools/list 與 list_pages／navigate_page。設定存在不能當作啟動成功。Windows 找不到 npx 時修正工具啟動路徑，不為此修改網站 package.json 或安裝另一套瀏覽器。
4. 優先使用已註冊 MCP。若目前聊天未暴露工具，可依同一註冊設定作 stdio MCP 協定驗證，明示客戶端路徑；不能把其他瀏覽器工具的結果標成 MCP 實測。檔案輸出使用客戶端宣告的 MCP roots，不啟用不受限檔案存取。
5. 官方來源為 [ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)。按需安裝其 MCP Skills：chrome-devtools、debug-optimize-lcp、a11y-debugging、cookie-debugging、memory-leak-debugging、inspect-in-devtools、troubleshooting；記錄來源提交與安裝位置。chrome-devtools-cli 僅在另有 CLI 需求時選用。更新 MCP 後核對 Skills 與實際 tools/list 的版本／參數，不僅照抄 main 上游範例。
6. 本機全域安裝不代表 GitHub／雲端／排程環境已可使用；各環境缺工具時明示未驗證，不偽稱已自動套用。本規範不變更任何自動化排程。

### 六項能力檢查

#### 瀏覽器操作與畫面截圖

使用 list_pages／navigate_page → take_snapshot → 依最新 uid 點按 click／fill → 新 snapshot／take_screenshot。記錄可見結果、桌面／手機尺寸、路徑和資料來源；不要只記「點擊成功」。UID 過期時重取 snapshot。正式站以公開未登入頁面作 smoke；故事、小手機及故障資料優先用既有本機合成 fixtures，不取用真實玩家存檔。

#### 手機尺寸模擬

用 emulate 設定 viewport（例如 390x844x2,mobile,touch、360x800x2,mobile,touch），驗證 innerWidth、DPR、pointer:coarse、touch 與 document scrollWidth，保存截圖；按受影響面板加測橫向／窄螢幕。每次 emulate 會取代既有設定，須一起傳入需要的尺寸、CPU／網路及偏好。不能把縮放視窗冒稱真機，也不能把模擬當作 iOS 鍵盤、safe area、音訊路由或背景行為驗收。

#### Console 錯誤檢查

在受影響旅程前後查 list_console_messages，分開記 error、warn、issue；需要時用 get_console_message 追來源及 stack。記錄既有問題與新增問題，不以首頁零錯誤推論所有故事或通話正常。不要用注入錯誤污染正式站來製造成功證據。

#### Network 網路請求分析

用 list_network_requests 分頁／篩選，再對關鍵 reqid 用 get_network_request 檢查狀態、回應、時序、快取及 initiator；不能只看第一頁。分清 HTTP cache、Service Worker 與首次／回訪，不把 transferSize=0 解讀成資源沒有成本。通話相關依授權檢查握手、連線取消與關閉；一般 Network 清單不等於 WebRTC 媒體品質、收音／播放或實際費用證明。分享前移除憑證、Cookie、權杖、私人故事及音訊。

#### Performance 網頁效能分析

先在正確 URL／尺寸錄 performance_start_trace，再用 performance_analyze_insight 依回傳的 insightSetId 分析 LCPBreakdown、LCPDiscovery、CLSCulprits 或 NetworkDependencyTree，保存原始 trace。記錄瀏覽器／MCP 版本、CPU／網路、快取／SW、路徑、資料集、LCP、CLS、可取得的互動指標及主執行緒瓶頸；未取得 INP 或 CrUX 即標示缺件，不捏造數值。瓶頸修正前後用相同條件量測，必要時重複取樣；單次 lab 不能代替真實用戶分位數或發布門檻。

若自動 reload trace 的預設導覽等待逾時，保留失敗結果；改用 performance_start_trace(reload:false, autoStop:false) → navigate_page(type:reload, timeout:60000；按需 ignoreCache:true) → performance_stop_trace(filePath)，完成後核對 trace 的 URL、尺寸及實際結果。不要把逾時直接判為網站故障，或把 HTTP cache bypass 冒稱全新使用者／已清除 SW。依環境重新確認工具 schema。

#### DOM 與 CSS 結構檢查

用 take_snapshot 取得結構及 uid，用 get_css_styles 檢查 computed style、matched rules、繼承、覆寫及 CSS 來源；evaluate_script 僅補充 DOM geometry、viewport 或原生 Performance 資料。視覺對照以實際渲染、核准素材、現行 --yoru-* tokens 及 CSS 責任為依據，不僅檢查檔名。保護第一方、作者 HTML、玩家設定的樣式及事件隔離；本次診斷不直接改正式站 DOM／CSS。

### 優先旅程與交付

| 旅程 | MCP 證據與既有 Skills／驗收配合 |
| --- | --- |
| 網站載入 | desktop/mobile 首訪與回訪、關鍵資源／LCP 分段、長任務／位移；performance-optimization + debug-optimize-lcp，有證據才提出修正 |
| 故事小手機 | 既有合成故事：開啟、切 App、返回／關閉、捲動與焦點、保存／續玩、疊層與窄螢幕；game-ui-ux + 按需 mobile-native／gestures，沿用 Phone／Stage 契約 |
| 即時通話 | 既有合成／mock 流程：進入、取消、拒絕麥克風、斷線／重連、靜音、掛斷與資源釋放；對照語音／服務契約。真實服務、收音播放、背景／鎖屏、費用結算與實體裝置分開列證據，未實測不得標通過 |
| 手機操作體驗 | 觸控目標、焦點、返回、虛擬鍵盤、輸入區、safe area、橫向、捲動／手勢衝突；mobile-native／gestures 補強，保留 Chromium／Firefox／WebKit 與真機必要驗收 |
| 視覺一致性 | 相同故事／狀態／主題的桌面與手機截圖，對照核准參考與 CSS cascade；game-ui-ux 先定狀態，impeccable 審視覺，必要時 fix-layout-shift／animation-performance |

把 MCP 實際呼叫、環境、版本、路徑／fixture、截圖／trace／Console／Network 證據、發現及未測項目連回既有台帳與相關 PR。發現缺口只記錄可重現事實；本次工具驗證不自行修玩家功能或另開無關 PR。原有 Core／Maintenance／Fast／Full E2E、regression-impact 及發布流程不變，MCP 不取代 CI。原始碼、測試、合併、部署、正式站 smoke、真實供應商與真機一律分別回報。
