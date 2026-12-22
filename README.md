# 抽獎小幫手（lucky-draw）

給品牌與活動方用的抽獎網站，繁中與英文。

- 免登入試抽：貼名單、CSV 或 YouTube 影片網址就能抽，名單只留在瀏覽器。
- 公開抽獎：登入後建立。名單鎖定時公布指紋並指定一個還沒產生的 [drand](https://drand.love) 公開亂數，開獎後任何人都能在公開頁自己驗算。
- 活動頁報名：每個活動一個報名網址與 QR code，參加者用報名編號查結果。
- Discord：匯入對訊息按過表情的人，或一段期間內在頻道發言的人。
- 全螢幕開獎：名條、轉盤、拉霸、刮刮樂四種動畫，可套用品牌顏色與標誌。
- 報名頁：邀請加碼、報名後連結、來源統計、防灌水驗證。
- 得獎圖片、通知得獎者與兌獎進度、指定換人遞補、到期自動刪除個資。

Facebook、Instagram、Threads 目前不能一鍵匯入（需要 Meta 審核），網站上改為說明活動頁與名單匯入的做法。

## 本機開發

需要 Node.js 22 以上 與 Postgres（`initdb`、`postgres` 指令，macOS 可用 `brew install postgresql@17`）。

```bash
npm ci
npm run dev        # http://localhost:5173，自動啟動 .data/pg 的資料庫；登入信寫到 .data/mail.jsonl
npm run typecheck
npm test
npm run test:e2e      # 正式建置＋瀏覽器測試，會連真的 drand；Discord 與 YouTube 用模擬回應
```

如果出現「套用後又被修改」，代表本機資料庫是舊結構：把 `.data/pg` 移到廢紙簍再重跑。

## 結構

| 位置 | 內容 |
|---|---|
| `src/app/[locale]` | 頁面：首頁、登入、我的抽獎、管理頁、`/v/` 公開頁、`/e/` 報名頁、隱私權 |
| `src/app/api` | API 與每日清除排程 `/api/cron` |
| `src/lib/draw.ts`、`verify.ts`、`drand.ts` | 可驗算的開獎，伺服器與瀏覽器共用。改動行為必須加新版本，不能改 v1 |
| `src/lib/retention.ts` | 保存期限與刪除 |
| `src/lib/discord.ts`、`youtube.ts` | 平台匯入 |
| `worker`、`wrangler.jsonc` | Cloudflare 進入點、每日清除排程與部署設定 |
| `db` | 資料庫結構，每個檔案附 `.down.sql` 回復。**第一次部署後只能新增檔案，不能改舊的** |

## 設定與部署

環境變數見 `.env.example`，檔案裡有每一項的取得方式。金鑰只放部署平台的環境變數，不進 git。

架在 Cloudflare Workers，資料庫用 Neon。整個程式放在一個 Durable Object 裡執行，原因寫在 `worker/index.ts`。

```bash
npm run setup    # 第一次：登入、設定密鑰、更新資料庫、部署
npm run deploy   # 之後每次；db 資料夾有新檔案時改跑 npm run setup，會先更新資料庫
```

部署不會自動更新資料庫，要先執行：

```bash
DATABASE_URL=… npm run migrate
```

## 測試

每個 pull request 都會在 GitHub Actions 跑型別檢查、單元測試與瀏覽器測試（含 320、375、1280 三種寬度的版面檢查）。截圖在該次執行的 `e2e` 附件。

## 授權

[AGPL-3.0](LICENSE)。拋棄式信箱清單來自 [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains)（CC0）。
