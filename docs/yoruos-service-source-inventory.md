# YoruOS P3a｜統一服務設定來源與遷移契約

2026-11-29 · 基準前端 main `b9620b5c2bc0d5c614e741cd21b7c2a3112d3376`（#1058）；AWS 原始碼參考 bao-backend main 的 app.py blob `664249f199b70aaa35adf34c34df50d4f6161f13`。本輪為原始碼盤點與決策門，不是正式服務開通或線上部署稽核。

依 [YoruOS roadmap](yoruos-platform-ecosystem-roadmap.md)、[服務與商業化總綱](yorubay-service-commercial-roadmap.md) 和 [設定生命週期](audits/settings-lifecycle-contract-2026-10-24.md)。玩家要在「我的」管理可重用的連線，不是要求各供應商共享密鑰；故事內仍可直接改本故事，作者卡與 NPC Phone 不是平台帳號。

## 現況：設定由誰擁有

| 能力 | 目前權威來源與作用域 | 傳輸／憑證 | P3 處理方式 |
| --- | --- | --- | --- |
| 主文字模型、支援的 Vision | [chat-api-settings.js](../js/chat-api-settings.js)、[model-routing.js](../js/model-routing.js)、App.config.api；新故事 builder、目前故事設定 | BYOK 依既有 protocol/endpoint；本頁金鑰；同 connection 才可沿用。Vision 由 [story-images.js](../js/story-images.js) 使用既有主路徑，不等同生圖 | 第一個可重用設定切口；保留模型、端點、協議和故事覆寫；未選用不得套用其他端點的 Key |
| 獨立記憶／狀態模型 | config.memory.summaryApi / config.cost.stateApi；model-routing、story-helper-reconnect、helper-api-routing | same 與 separate 各有明確語義；不同端點或協議不可沿用主 Key；冷啟需重連 | 不搬成全域強制選項。後續允許明確引用相容連線；保留獨立路由及零額外呼叫約束 |
| 生圖、角色自拍 | [story-image-generation.js](../js/story-image-generation.js) 私有 settings：provider/model/key/endpoint；本頁記憶 | 供應商相容生圖接口；獨立 Key，重載需重填；生成須明確操作 | 暴露非秘密服務狀態與受控編輯入口，重用現有生成器；不得因文字模型同供應商便自動共用或生圖 |
| 裝置 TTS、語音輸入 | [story-voice.js](../js/story-voice.js)；裝置聲線及瀏覽器能力 | 裝置支援決定是否可用；不宣稱瀏覽器語音辨識必然完全離線 | 能力與設定入口；保留無外部 API 的路徑，不新增模型資產下載 |
| 自訂 TTS／STT | story-voice.js 的 yorubay-device-voice-v1 / yorubay-custom-voice-v1；[story-voice-core.js](../js/story-voice-core.js) savedTTS/savedSTT 明確排除 Key，TTS 按作品及聲線映射 | 本機保存非秘密設定；自備端點與獨立 Key；既有同意、播放及取消條件 | 保留聲線及語言資料，由語音 owner 暴露全域可設項目；角色聲線仍屬作品，不搬入帳號 |
| 原生音訊理解／PTT | story-voice.js + story-voice-native-turn；App.config.api、目前故事 scope | 走相容原故事模型，經確認才送音訊／逐字稿 | 顯示來源和能力，不增加獨立付費 route 或自動發送 |
| Realtime | [story-voice-realtime-ui.js](../js/story-voice-realtime-ui.js)、[story-voice-realtime.js](../js/story-voice-realtime.js) | 一次性短效憑證 JSON，不接受普通 Key；5 分鐘 UI 上限不是成本上限；角色上下文授權與存檔確認獨立 | 不納入普通 credential reuse、不保存短效憑證、不新增 broker／代管 |
| 燈火 | [credits-pilot.js](../js/credits-pilot.js)、account.html；Worker account/session/provider/pricing/wallet/settlement modules | 帳號 HttpOnly session cookie（舊 localStorage token 僅遷移），前端帳號提示不是可信授權；Worker chat/credits 路由 | 帳號與燈火保留原入口；不得將帳號 session 當其他服務 Key 或默認代付 |
| 本地服務 | model-routing / LM Studio 及 chat-api-settings localEndpoint | 既有免驗證標記或自備 Token；既有本地端點約束 | 保留本地驗證和安全限制；免驗證標記不是通用憑證 |
| Drive | google-drive-sync.js | Google OAuth 獨立於 Gemini Key；選用備份，不同步 API Key | 原入口與授權維持，不使用 Drive 備份同步秘密 |

主文字的 chat-api-settings.open 需要 App.activeCharacter 及 GameState.current；語音 openSettings 需要有效故事、無 pending request。不能直接把這些函數掛到「我的」並宣稱平台無故事時可設定。生圖 settings 尚為模組私有；不另建立一份隱藏設定資料鏡像。

## 後端邊界與成本

Worker 原始碼在 workers/bao-lab-credits-api，包含 session-auth、account-auth、model-pricing、provider-routing、provider-transport、wallet-reservations、cost-chat-settlement、legacy-chat-settlement、chat-dispatch、request-trace、usage-diagnostics 等。AWS bao-backend app.py 的 /v1/chat 有內部授權、body 限制與 Gemini/OpenRouter 模型 allowlist；/health 為健康入口。這是 source inspection；未驗現場 AWS 環境、Worker bindings、正式帳單、白名單或 provider registry 一致性。本 PR 不觸動任何 Worker/AWS 檔案、秘密或部署。現有 BYOK 玩家依服務付費，裝置能力與第三方費用依實際供應商；既有燈火按 Worker 結算。P3a 不增加模型或基礎設施請求，實際既有服務成本未知，不宣稱零成本。

## 順序與驗收門

- P3b：先建立「服務設定」可用入口與非秘密的能力清單，區分本機／BYOK／燈火、平台／故事範圍、未設定／待驗證。沒有故事時不呼叫依賴故事的編輯器，不用虛構故事來打開設定。禁止顯示 Key、短效憑證、完整 URL query 或 auth header；不得將存在 Key 視為已驗證連線。
- P3c：文字連線先接入平台可重用的非秘密預設與本頁憑證引用。只在玩家明確選用時將設定帶入新故事；已開始故事保留其覆寫。優先沿用既有 builder/連線 validation；不改現有儲存格式、不預設自動付費 fallback、不在 localStorage/IndexedDB/Drive/日誌保存秘密。若需要跨重整保存 Key 或後端保管，先提交風險與成本決策，不屬本次授權。
- P3d：逐一讓生圖、TTS、STT 的 owner 暴露非秘密預設／受控設定入口；保留作品聲線、明確同意、實際模型能力、費用及取消規則。原生音訊與 Realtime 最後做來源說明及受限入口；短效 Realtime 憑證永不放入普通重用池。
- P3e：對所有有效路由驗收權限、端點／協議隔離、憑證撤銷（只清本頁引用，不改供應商帳號）、舊存檔、分支、備份恢復、取消及路由不串線。使用合成 Key 和 mock endpoint；未授權不呼叫真實模型。跨重整、跨裝置、物理手機與現場費用分開標記。

測試必須證明：開「我的」服務入口零模型請求、無憑證在 DOM 摘要／存檔／匯出／日誌、相同供應商但不同 endpoint/protocol 不共用、不同能力須明確相容與授權、燈火不得成為暗中 fallback、取消不改原故事、舊存檔及分支保持既有語義。UI 對應 320/390/1280px、三語與主題；先驗收真實操作，不以靜態存在判斷完成。

本輪只有文件；不聲稱完成統一設定或降低 Key 重填次數。回滾僅撤文件。會員、跨裝置秘密同步、額外後端與新增平台代付必須另行決策。

## P3d-3 補充
個人服務中心現在提供 Vision／原生音訊路徑的本機規則判斷與瀏覽器語音能力提示，不將判斷當成連線驗證。保留有效故事內原本的媒體權限與 Realtime 一次性短效憑證。個人設定入口不提供錄音、即時通話啟動或憑證輸入；前往原故事書庫後再進入指定 Phone 單人私訊。測試使用合成金鑰／裝置接口，正式服務、費用、實機另驗。
