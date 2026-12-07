# 抽獎小幫手（lucky-draw）

社群留言抽獎工具：Facebook 粉專、Instagram 專業帳號、YouTube 一鍵匯入留言，也能貼上或匯入 CSV。抽獎在瀏覽器內用 `crypto.getRandomValues` 執行。

## 結構

- `public/index.html`：抽獎介面（名單解析、篩選、開獎、紀錄）
- `public/import.js`：平台匯入。Facebook／IG 用 Facebook JS SDK 登入，在瀏覽器直接呼叫 Graph API；權杖只放在分頁記憶體
- `api/config.js`：回傳公開設定（FB App ID、Graph 版本、YouTube 是否可用）
- `api/youtube.js`：伺服器端用 YouTube Data API 讀公開留言（金鑰不出伺服器）
- `public/privacy.html`：隱私權政策（Meta App 必填）
- `scripts/dev.mjs`：本機開發伺服器，行為對齊 Vercel

## 本機開發

```bash
cp .env.example .env.local   # 填入 FB_APP_ID、YT_API_KEY
npm run dev                  # http://localhost:5173（Facebook 登入要 HTTPS，實際登入請在 Vercel 預覽網址測）
npm test
```

## 環境變數

見 `.env.example`。`FB_APP_ID` 是公開值；`YT_API_KEY` 只放伺服器端（Vercel Environment Variables），不要 commit。

## Meta App 設定

1. 到 developers.facebook.com 建立 App（類型選「商家」），加入「Facebook 登入」產品。
2. 「Facebook 登入 → 設定」的有效 OAuth 重新導向 URI 與「允許的網域」加入正式網址與 `http://localhost:5173`。
3. 「應用程式設定 → 基本資料」填隱私權政策網址：`https://<網域>/privacy`，也填資料刪除說明網址（同一頁）。
4. 需要的權限：`pages_show_list`、`pages_read_engagement`、`pages_read_user_content`、`business_management`；IG 另需 `instagram_basic`、`instagram_manage_comments`。
5. App 在「開發」模式時，只有 App 的管理員、開發者、測試者能登入使用。要開放給其他人，需通過 Meta 應用程式審查與商家驗證。

限制：只能讀你管理的粉專與其連結的 IG 專業帳號；個人帳號的貼文官方 API 不開放。

## YouTube 金鑰

Google Cloud Console 啟用 YouTube Data API v3，建立 API 金鑰並限制只能用這個 API。每次抓 100 則留言花 1 單位配額（每日預設 10,000），單支影片最多抓 5,000 則。

## 上線前要在部署端設定

- **Vercel Firewall 速率限制**：`/api/youtube` 每個 IP 每分鐘 5 次左右。程式內的 Referer 檢查與記憶體限流只是第一道防線，擋不住偽造標頭或多個執行個體。
- **Google Cloud**：金鑰只允許 YouTube Data API v3，並設每日配額上限與用量警示。
- `/api/youtube` 成功結果在 CDN 快取 5 分鐘，同一支影片重複查詢不再花配額。

## 部署

Vercel 專案已連到這個 GitHub repo：push 到 `main` 會自動部署正式版，其他分支會產生預覽網址。commit 作者 email 要用 GitHub 帳號認得的 email（本 repo 設為 GitHub noreply），否則 Vercel 會擋下部署。
