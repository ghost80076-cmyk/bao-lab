# YoruOS P5c｜帳號專屬通知候選契約

狀態：供維護者決策，**未批准生產儲存**。基準 main 445473d6（#1082 11/11 CI，Chromium product-explore 170 passed）。本階段僅文件及本機 SQLite 合成契約測試，不是 Worker migration、API 或正式產品功能。

## 一、產品範圍

公開公告保留 Pages；帳號專屬通知只處理平台維護、帳號、客服進度等官方消息，不是 RP 訊息或玩家私訊。P5c 只做一對一官方通知，P6 才討論玩家回覆與客服。無群發、附件、推播、輪詢、AI 自動發送或模型上下文注入。匿名及 BYOK 玩家仍可使用原功能，不強迫登入。

## 二、現行程式與權限缺口

- `modules/session-auth.js` 的 playerFor 先查有效未撤銷的 auth_sessions，失敗才查 legacy token；查詢 LEFT JOIN accounts，但未回傳 a.enabled。不可將 playerFor 非 null、前端登入 hint、public_id、Google Drive 身分或舊 token 當成通知授權。
- 現有 admin-player-mutation-routes 在停用時更新 player/account 並撤銷 sessions；account-auth 登入也核對雙方啟用。P5c 必須獨立要求 auth_type=session、有效未撤銷且未過期 session、存在且啟用的帳號及玩家。以同一個 DB 查詢/條件核對 owner；所有讀、已讀、隱藏/刪除操作都綁 owner，不能信任客戶端傳的收件人。
- 沿用既有 adminAuthorized 及管理員操作入口，不讓玩家 token 發官方通知。所有私密回覆 no-store；既有 CORS origin allowlist 保留，Cookie 寫入另檢查可信 Origin。未登入/過期/停用 fail closed；其他帳號或不存在的通知 ID 都回同樣 404。
- 帳號切換、登出、視窗關閉或回應遲到時中止/丟棄前帳號請求；不將私密訊息存於 localStorage、Service Worker Cache、故事備份、Google Drive、GitHub、分析日誌或模型輸入。

## 三、候選資料與生命週期

建議沿用既有 D1，不另租新服務。候選保存期限 30 日；90 日僅作替代，待維護者明確決策。資料表僅保存隨機通知 ID、內部 player_id、純文字 title/body、created_at、expires_at、read_at、hidden_at、revoked_at、有限重試期的 request_id。sender 由服務端固定為官方；不要保存玩家 Email、token、聊天、prompt、IP 或付款資料副本。既有玩家/帳號識別由外鍵或等價清理契約維護。管理員只提供選定收件人的識別，服務端解析有效帳號，不允許任意 sender 或角色資料。

- 建議 title 120 字、body 2,000 字，單次 1 人，最多 100 筆有效通知/帳號；超限拒絕並提示，不悄悄刪除未讀。分頁最多 20 筆。
- 已讀以首次時間保存且冪等；玩家刪除在期限內標為隱藏、管理員撤回立即停止可見，兩者都不等同底層立即清除；UI 應明確告知。到期即查詢不可見，後續批次硬刪；帳號正式刪除時清理相關資料及收件索引。若要求立即硬刪，另做最小去重墓碑及明確期限，不能繼續保留正文。
- 相同 request_id、相同收件人與內容可回既有結果；不同內容/收件人拒絕衝突。只承諾保存期內的去重，過期重送應拒絕原請求時間窗。禁止自動重試送信。正式版需驗證 D1 原子寫入、並發/額度及清除流程；本機 fixture 不代表 D1 並發。
- 到期/刪除後主庫與備份恢復、Cloudflare Time Travel/PITR 仍可能有殘留，必須實際核對現有方案與最長保留期後告知玩家；不得聲稱立即全域不可恢復。清除機制與成本未核准前不上線。

## 四、候選路由（未實作）

| 操作 | 端點 | 授權與資料 |
|---|---|---|
| 讀取 | GET /account/notices | session owner；limit<=20、固定游標；不接受 owner 參數 |
| 已讀 | POST /account/notices/:id/read | session owner、冪等 |
| 隱藏 | POST /account/notices/:id/hide | session owner、冪等；告知期限 |
| 建立 | POST /admin/notices/send | admin bearer、明確收件者、request_id、確認內容 |
| 撤回 | POST /admin/notices/:id/revoke | admin bearer、稽核不含正文 |

不建立聊天 API、不共用既有公開公告發布端點。初版無管理員全量正文匯出；稽核最小化，只留操作、ID、時間及必要狀態，稽核保存期限另核准。所有 SQL 用參數綁定、索引包含 owner 與時間；全域 ID 不構成授權。

## 五、成本預算與上線門檻

沿用現有 Worker + D1，實際方案、用量與價格尚未驗證，不能宣稱免費。每月增量 Worker 請求約為（開啟收件匣＋翻頁＋已讀＋隱藏＋管理發送＋撤回＋清理），不做背景 polling。D1 讀取以實際 scanned rows 而非返回筆數估算：session/owner 查詢、分頁索引、冪等查詢及清理索引；寫入包括通知、已讀、隱藏、撤回、清除與必要稽核及索引。容量以日發送量 × 保存天數 × 平均 UTF-8 資料及索引/頁面開銷測量，先用測試帳號/合成資料量測；不得從理論行數推斷實際 D1 計費。

需要維護者批准：保存 30 或 90 日；玩家刪除採上述隱藏直到到期或立即硬刪；客服保存另訂；實際 Worker/D1 方案、流量與每月成本上限；清除與備份殘留政策；正式隱私告知。批准後依 P5c-1 schema/權限 → P5c-2 前端收件匣 → P5c-3 管理端 → P5c-4 跨帳號及清除驗收依序實作。P6 不提前上線。

## 六、測試證據

`tests/official-notice-candidate.py` 以記憶體 SQLite 與合成 A/B 帳號驗證候選模型：owner 查詢、過期/撤回/隱藏、雙啟用條件、重複 ID、首次已讀與硬刪。這不是正式 migration，不讀取任何真實資料；不是 Worker session、D1 計費、跨裝置、Cookie/CORS 或正式部署驗收。後續需要實際路由測試（匿名、legacy、過期、撤銷、錯帳號、Cookie origin、重送/併發）、瀏覽器登出及晚到回覆隔離、到期/帳號刪除與正式安全 smoke。

另注意：P5a 的預定發布時間只控制一般 UI 顯示，靜態 JSON 中的未來公告可被直接讀取，不能存放尚須保密的內容。
