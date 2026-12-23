import type { Locale } from './i18n';

// 教學頁內容。只寫網站現在真的做得到的事；法規與平台規定都附官方來源
type Block = { h: string; p?: string[]; ul?: string[]; ol?: string[]; table?: string[][]; pre?: string };
export type Guide = { title: string; desc: string; lead: string; blocks: Block[]; src: [string, string][] };
export const SLUGS = ['fair-draw', 'social-comments', 'giveaway-rules', 'live-draw'] as const;
export type Slug = (typeof SLUGS)[number];
export const isSlug = (s: string): s is Slug => (SLUGS as readonly string[]).includes(s);
export const GUIDE_DATE = '2026-12-23';

const FB = 'https://www.facebook.com/policies_center/pages_groups_events', IG = 'https://help.instagram.com/179379842258600';
const TAX = 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0340028', DRAND = 'https://docs.drand.love/docs/overview/', CODE = 'https://github.com/sean0407/lucky-draw';

const zh: Record<Slug, Guide> = {
  'fair-draw': {
    title: '怎麼證明抽獎沒有作弊？', desc: '先鎖定名單，再用還沒產生的公開亂數決定得獎者，任何人都能重新計算。這裡說明做法、驗算步驟，以及它不能證明什麼。',
    lead: '先公布名單的指紋，再用一個當時還不存在的公開亂數決定得獎者。這樣主辦單位無法事後改名單，也無法偷偷重抽：每次換人和原因都會留在開獎頁，任何人都能自己算一次。',
    blocks: [
      { h: '為什麼錄影和截圖不夠', p: ['錄影只能證明畫面上出現過某個名字，看不出名單有沒有被改過，也看不出是不是抽了好幾次才錄這一次。'] },
      { h: '公開抽獎的四個步驟', ol: ['主辦單位鎖定名單，系統公布名單指紋。名單只要改一個字，指紋就完全不同。', '同時指定一個還沒產生的 drand 公開亂數。drand 由 League of Entropy 聯盟的多個成員共同產生，主辦單位和我們都不能預先知道。', '亂數公布後，用名單指紋和亂數算出得獎者。', '開獎頁把這些資料全部公開，你的瀏覽器會重新算一次，比對結果。'] },
      { h: '參加者可以怎麼檢查', ul: ['先保存開獎頁網址。名單鎖定後到開獎前約 15 秒，開著這一頁會看到 drand 輪次和規格指紋，可以截圖。', '開獎後打開同一個網址，看是不是「驗算通過」。', '用自己的名稱或報名編號查詢，確認有被列入。', '想完全不靠我們，可以下載驗算資料，用公開的程式碼自己算。'] },
      { h: '它不能證明什麼', ul: ['名單在鎖定前是否完整。所以要讓參加者能查詢自己有沒有在名單裡。', '主辦單位有沒有另外建立別的抽獎。請以事先公布的網址為準。', '換人的理由是不是真的。開獎頁只會列出每次換人和主辦單位寫的原因。', '獎品有沒有真的寄出。'] },
    ],
    src: [['drand 官方說明', DRAND], ['本站開獎程式碼', CODE]],
  },
  'social-comments': {
    title: 'IG、Facebook 留言怎麼抽獎？', desc: '兩種做法：在貼文放報名網址讓參加者自己填，或把留言名單貼進來抽。附 Facebook 對分享與標註的規定。',
    lead: '最省事的做法是在貼文裡放報名網址或 QR code，讓參加者自己填，截止後直接開獎。已經收了留言的話，把名單整理成一行一位，貼上就能抽。',
    blocks: [
      { h: '哪一種適合你', table: [['', '放報名網址', '貼上留言名單'], ['活動狀態', '還沒開始', '留言已經收完'], ['重複的人', '同一個 Email 只能報名一次', '同名只算一次，可關閉'], ['聯絡得獎者', '有 Email', '要回平台私訊'], ['整理名單', '不用', '要自己複製或匯出']] },
      { h: '做法一：放報名網址', ol: ['在首頁選「開放報名」，填活動名稱和獎項，按「建立報名頁」並登入。接著設定截止時間和活動辦法，再按「開放報名」。', '複製報名網址放進貼文；Instagram 貼文裡的網址不能點，可以放在個人檔案或限時動態。', '截止後按「鎖定名單並開獎」，把開獎頁網址貼回原本的貼文。'] },
      { h: '做法二：貼上留言名單', ol: ['把留言整理成一行一位，格式是「帳號：留言內容」，或匯出成 CSV。', '貼到首頁，系統會排除重複的人；也能設定要包含的關鍵字，以及不列入的人。', '按「撕票開獎」。需要讓大家驗算時，改按「建立公開抽獎」。'] },
      { h: '目前做不到的事', p: ['本站現在不能用貼文網址直接抓取 Facebook、Instagram 或 Threads 的留言。請不要把社群帳號密碼交給任何抽獎工具。'] },
      { h: 'Facebook 的規定', p: ['Facebook 的粉絲專頁、社團和活動政策規定，抽獎不能要求或獎勵參加者分享、轉貼或標註他人，還要讓參加者知道活動與 Meta 無關，並免除 Meta 的責任。「標註三位朋友並分享才能抽」這種條件不符合規定。Instagram 有自己的促銷活動規範，舉辦前請先看官方頁面。'] },
    ],
    src: [['Facebook 粉絲專頁、社團和活動政策', FB], ['Instagram 促銷活動規範', IG]],
  },
  'giveaway-rules': {
    title: '抽獎活動辦法怎麼寫？', desc: '抽獎活動辦法要有的 9 項內容、可以直接改的範本，以及台灣機會中獎獎品的扣繳門檻。',
    lead: '寫清楚九件事：誰主辦、誰能參加、怎麼參加、何時截止、獎品與名額、怎麼抽、怎麼通知與多久內領獎、稅金和運費誰付、個人資料怎麼用。',
    blocks: [
      { h: '公布前檢查', table: [['項目', '要寫到什麼程度'], ['主辦單位', '公司或品牌全名、聯絡方式'], ['參加資格', '年齡、地區、員工能不能參加'], ['參加方式', '每人幾次、重複報名怎麼處理'], ['時間', '截止日期和時間、開獎時間'], ['獎品', '品項、數量、規格，能不能換成現金'], ['開獎方式', '用什麼方法抽、結果公布在哪裡'], ['領獎', '怎麼通知、幾天沒回覆就換人'], ['費用', '稅金與運費由誰負擔、寄送地區'], ['個人資料', '收什麼、做什麼用、保留多久、怎麼刪除']] },
      { h: '範本', pre: '活動名稱：\n主辦單位：\n報名截止：\n獎項與名額：\n\n參加資格：年滿 18 歲。\n參加方式：在報名頁填寫資料，每人限報名一次。\n開獎方式：報名截止後鎖定名單，以公開亂數抽出得獎者，結果公布在開獎頁。\n領獎：以 Email 通知得獎者，7 天內沒有回覆視同放棄，由遞補者領取。\n獎品寄送：台灣本島，運費由主辦單位負擔。\n稅金：得獎者依法負擔。\n個人資料：只用於辦理這次活動與聯絡得獎者，開獎後 90 天刪除。\n\n本活動與 Facebook、Instagram 等平台無關，未經其贊助、認可或管理。參加者同意免除上述平台與本活動有關的責任。', p: ['用本站開放報名時，資格、開獎方式、領獎期限和稅金可以用選的，名稱、時間和獎項會直接列在報名頁。運費由誰負擔要自己補上。'] },
      { h: '台灣的獎品稅金', p: ['依《各類所得扣繳率標準》第 2 條，境內居住者機會中獎的獎品按價值扣繳 10%；第 13 條規定每次應扣稅額不超過新臺幣 2,000 元免扣繳，換算是獎品價值超過 20,000 元才要扣。非境內居住者依第 3 條扣繳 20%。政府舉辦的獎券另有規定。', '這裡只是整理，是否需要扣繳和申報，請向國稅局或會計師確認。'] },
      { h: '在 Facebook 舉辦時', p: ['Facebook 要求主辦單位寫明規則、條款和資格，並讓參加者知道活動與 Meta 無關、同意免除 Meta 的責任。也不能要求或獎勵參加者分享、轉貼或標註他人。'] },
    ],
    src: [['各類所得扣繳率標準（全國法規資料庫）', TAX], ['Facebook 粉絲專頁、社團和活動政策', FB]],
  },
  'live-draw': {
    title: '尾牙、現場活動怎麼抽獎？', desc: '用一台筆電加投影機就能辦現場抽獎：名單怎麼準備、四種開獎動畫怎麼選，以及現場網路不穩時怎麼辦。',
    lead: '準備一台接投影機的筆電，事先貼好名單和獎項，現場按「撕票開獎」再切成全螢幕。不用安裝，也不用登入。',
    blocks: [
      { h: '活動前一天', ol: ['從報名表或人事名冊複製姓名，一行一位；同名同姓的人加上部門或編號，否則會被當成同一人。', '輸入獎項與名額，由小獎排到大獎。', '接上投影機試抽一次，確認最後一排看得到。'] },
      { h: '現場報名', p: ['選「開放報名」會得到 QR code，投影出來讓大家用手機報名。適合講座、快閃店這種事先沒有名單的活動。需要登入，手機也要能上網。'] },
      { h: '開獎動畫怎麼選', table: [['動畫', '適合'], ['名條', '人多、獎項多，節奏快'], ['轉盤', '幾十人以內，看得到自己的名字'], ['拉霸', '一次一位，想拉長期待感'], ['刮刮樂', '請來賓上台，用觸控螢幕刮開']], p: ['得獎者在動畫開始前就已經抽出，動畫只影響畫面。'] },
      { h: '選立即抽獎還是公開抽獎', table: [['', '立即抽獎', '公開抽獎'], ['登入', '不用', '要'], ['等待時間', '沒有', '約 15 秒'], ['名單', '留在這台裝置', '存在網站，只公開遮罩後的得獎者'], ['事後驗算', '不能', '任何人都能']], p: ['大獎或對外活動建議用公開抽獎，內部小獎用立即抽獎就好。'] },
      { h: '避免現場出狀況', ul: ['事先打開網頁並貼好名單。立即抽獎在瀏覽器裡計算，網頁開好後短暫斷線也能抽。', '每人最多得一個獎預設是開的；要讓人重複得獎，記得先關掉。', '抽完馬上下載 CSV 或得獎圖片，不要只靠拍照。'] },
    ],
    src: [],
  },
};
const en: Record<Slug, Guide> = {
  'fair-draw': {
    title: 'How do you prove a draw was fair?', desc: 'Lock the list first, then pick winners with a public random number that did not exist yet, so anyone can redo the calculation. Includes what this cannot prove.',
    lead: 'Publish a fingerprint of the list first, then pick winners with a public random number that did not exist at that moment. The organizer cannot change the list afterwards or redraw in secret: every replacement and its reason stays on the draw page, and anyone can redo the calculation.',
    blocks: [
      { h: 'Why a video or screenshot is not enough', p: ['A recording shows that a name appeared on screen. It does not show whether the list was changed, or whether this was the first attempt.'] },
      { h: 'How a public draw works', ol: ['The organizer locks the list and its fingerprint is published. Changing one character gives a completely different fingerprint.', 'A drand public random number that has not been produced yet is chosen at the same time. drand is run jointly by members of the League of Entropy, so neither the organizer nor we can know it in advance.', 'Once the number is published, the winners are calculated from it and the list fingerprint.', 'The draw page publishes all of this. Your browser repeats the calculation and compares the result.'] },
      { h: 'What participants can check', ul: ['Save the draw page link first. For about 15 seconds between locking and the draw, the page shows the drand round and the settings fingerprint, so you can take a screenshot.', 'After the draw, open the same link and look for “Verified”.', 'Search for your own name or entry code to confirm you were included.', 'To avoid relying on us at all, download the data and run the open source code yourself.'] },
      { h: 'What it cannot prove', ul: ['That the list was complete before it was locked. This is why participants can look themselves up.', 'That the organizer did not create other draws. Go by the link announced in advance.', 'That the reason given for a replacement is true. The draw page only lists each replacement and what the organizer wrote.', 'That the prize was actually sent.'] },
    ],
    src: [['drand documentation', DRAND], ['Source code of this site', CODE]],
  },
  'social-comments': {
    title: 'How do you pick a winner from comments?', desc: 'Two ways: put an entry link in your post, or paste the list of commenters and draw. Includes the Facebook rule on sharing and tagging.',
    lead: 'The least work is to put an entry link or QR code in your post, let people fill in the form, and draw when entries close. If you already have comments, turn them into one person per line and paste them in.',
    blocks: [
      { h: 'Which one fits', table: [['', 'Entry link', 'Pasted comments'], ['When', 'Before the giveaway starts', 'Comments already collected'], ['Repeat entries', 'One entry per email', 'Same name counts once, can be turned off'], ['Contacting winners', 'You have their email', 'Message them on the platform'], ['Preparing the list', 'None', 'Copy or export it yourself']] },
      { h: 'Option 1: entry link', ol: ['Choose “Collect entries” on the home page and add a name and prizes. Select “Create entry page” and sign in, set the closing time and rules, then open entries.', 'Copy the entry link into your post. Links in Instagram captions cannot be tapped, so use your bio or a story.', 'After entries close, select “Lock list and draw” and post the draw page link.'] },
      { h: 'Option 2: paste the comments', ol: ['Arrange the comments one per line as “name: comment”, or export them as CSV.', 'Paste them on the home page. Repeat names are removed, and you can require a keyword or leave accounts out.', 'Select “Tear to draw”. If people should be able to check it, select “Create a public draw” instead.'] },
      { h: 'What is not possible yet', p: ['This site cannot fetch comments from a Facebook, Instagram or Threads post link. Never give your social media password to a giveaway tool.'] },
      { h: 'The Facebook rule', p: ['Facebook’s policy for Pages, Groups and Events says a promotion cannot require or reward people for sharing, reposting or tagging others. Participants must also release Meta from liability and acknowledge that Meta is not involved. “Tag three friends and share to enter” breaks this rule. Instagram has its own promotion guidelines, so read the official page first.'] },
    ],
    src: [['Facebook Pages, Groups and Events policies', FB], ['Instagram promotion guidelines', IG]],
  },
  'giveaway-rules': {
    title: 'How do you write giveaway rules?', desc: 'The nine things giveaway rules should cover, a template you can edit, and the withholding tax threshold for prizes in Taiwan.',
    lead: 'Cover nine things: who runs it, who can enter, how to enter, when it closes, the prizes, how winners are picked, how and when to claim, who pays taxes and shipping, and how personal data is used.',
    blocks: [
      { h: 'Check before you publish', table: [['Item', 'What to include'], ['Organizer', 'Full company or brand name and contact details'], ['Eligibility', 'Age, region, whether employees can enter'], ['How to enter', 'Entries per person and how repeats are handled'], ['Timing', 'Closing date and time, draw time'], ['Prizes', 'Item, quantity, model, any cash alternative'], ['How winners are picked', 'The method and where the result appears'], ['Claiming', 'How winners are told and how long they have'], ['Costs', 'Who pays taxes and shipping, and where you ship'], ['Personal data', 'What you collect, why, for how long, and how to delete it']] },
      { h: 'Template', pre: 'Giveaway name:\nOrganizer:\nEntries close:\nPrizes and number of winners:\n\nWho can enter: 18 or older.\nHow to enter: Complete the entry form. One entry per person.\nHow winners are picked: The list is locked after entries close, and winners are drawn with public randomness. The result appears on the draw page.\nPrize claims: We contact winners by email. Prizes not claimed within 7 days go to a replacement winner.\nShipping: the organizer’s country, paid by the organizer.\nTaxes: paid by the winner, as required by law.\nPersonal data: Used only to run this giveaway and contact winners. Deleted 90 days after the draw.\n\nThis giveaway is not sponsored, endorsed or administered by, or associated with, Facebook, Instagram or any other platform. Participants release these platforms from any liability related to it.', p: ['When you collect entries on this site, you choose eligibility, claim period and taxes from options, and the name, dates and prizes appear on the entry page. Add who pays for shipping yourself.'] },
      { h: 'Prize tax in Taiwan', p: ['Under Article 2 of Taiwan’s Standards of Withholding Rates for Various Incomes, 10% is withheld on prizes won by chance by residents. Article 13 waives withholding when the tax per payment is NT$2,000 or less, which works out to prizes worth up to NT$20,000. For non-residents, Article 3 sets 20%. Government lotteries have separate rules.', 'This is a summary, not tax advice. Other countries have different rules, so check with your tax authority.'] },
      { h: 'When you run it on Facebook', p: ['Facebook requires official rules, terms and eligibility, and participants must release Meta from liability and acknowledge that Meta is not involved. You also cannot require or reward sharing, reposting or tagging.'] },
    ],
    src: [['Taiwan withholding rate standards (Chinese)', TAX], ['Facebook Pages, Groups and Events policies', FB]],
  },
  'live-draw': {
    title: 'How do you run a draw at a live event?', desc: 'Run a live draw with one laptop and a projector: preparing the list, choosing between four animations, and what to do about unreliable Wi-Fi.',
    lead: 'Connect a laptop to the projector, paste your list and prizes in advance, then select “Tear to draw” and switch to full screen. Nothing to install and no account needed.',
    blocks: [
      { h: 'The day before', ol: ['Copy the names, one per line. Add a department or number to people with the same name, or they count as one person.', 'Add the prizes, from smallest to largest.', 'Do a test draw on the projector and check it from the back row.'] },
      { h: 'Entries at the venue', p: ['Choose “Collect entries” to get a QR code you can project, so people enter on their phones. This suits talks and pop-ups where there is no list beforehand. You need to sign in, and phones need internet access.'] },
      { h: 'Choosing an animation', table: [['Animation', 'Good for'], ['Reel', 'Many people and prizes, fast pace'], ['Wheel', 'A few dozen people who can spot their own name'], ['Slots', 'One winner at a time, more suspense'], ['Scratch', 'A guest scratching a touch screen on stage']], p: ['Winners are picked before the animation starts. It only changes what you see.'] },
      { h: 'Quick draw or public draw', table: [['', 'Quick draw', 'Public draw'], ['Sign in', 'No', 'Yes'], ['Waiting', 'None', 'About 15 seconds'], ['List', 'Stays on this device', 'Stored on the site, only masked winners are public'], ['Check it later', 'No', 'Anyone can']], p: ['Use a public draw for big prizes or public events. A quick draw is fine for small internal prizes.'] },
      { h: 'Avoiding trouble on the day', ul: ['Open the page and paste the list beforehand. Quick draws are calculated in the browser, so they still work through a short connection loss.', 'One prize per person is on by default. Turn it off first if people may win more than once.', 'Download the CSV or winner image right away instead of relying on photos.'] },
    ],
    src: [],
  },
};
export const guide = (l: Locale, s: Slug) => (l === 'en' ? en : zh)[s];
