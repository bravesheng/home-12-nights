# 在家生存 12 夜

3D 第一人稱恐怖生存網頁遊戲，主要在 Android 平板上用 Chrome 玩（加到主畫面，可以離線）。純靜態網頁，沒有建置步驟，也沒有 npm 套件。

## 規則

- 遊戲文字、程式註解、commit 訊息和文件都用台灣繁體中文。
- 平板觸控是主要玩法，也要支援電腦鍵盤滑鼠；改操作或介面時兩邊都要顧到。
- 不要改 `lib/`（Three.js 原始檔）。
- 新增遊戲要載入的檔案時，要加進 `sw.js` 的 `ASSETS`（離線快取清單），不然離線會壞掉；script 和 css 還要加進 `index.html`，網址帶 `?v=` 版本號。
- 存檔在 localStorage（`home99_save_v1`、`home99_progress_v1`；另外 `home99_saves_v1` 是存檔清單（第二大世界的「存檔」：每一局一筆 `{ id, at, world, day, secs, diff, shot, save }`，最多 5 筆；`home99_save_v1` 還是「最後玩的那一局」）、`home99_rank_v1` 是上一次跟朋友一起玩的排行榜、`home99_opts_v1` 是每台平板自己的設定，例如拿到東西的提示要不要顯示，測試版也會記）。改存檔內容時要能讀舊存檔，不能讓平板上的進度不見。`home99_progress_v1` 放解鎖的世界（`w2`、`w3`、`w4`、`w5`）、圖鑑見過的怪物（`seen`，`seenInit` 表示舊玩家已經照存檔進度補過）和燈泡圖鑑拿過的東西（`bulbs`、`flash`、`planks`，`gotInit` 表示已經照存檔補過）。第四世界的存檔多一個 `w4`（自己蓋的牆、屋頂、搬過的家具、家、天氣、神秘店員的位置）；第五世界也存在 `w4` 裡，另外多 `w5`（砍倒的樹、自己做的家具編號；自己做的家具在 `furn` 裡有 `dyn`）。
- 角色一律寫實風、不要可愛風（設計師的要求），新怪物照 `docs/world3-plan.md`、`docs/world4-plan.md`、`docs/world5-plan.md` 和紙本設計圖做（設計師的手稿照片放在 `docs/sketches/`，第四世界的怪物照 `IMG_7429.jpeg` 和 `1792913783585_1.jpg`，設計師說「要跟我畫的一樣，不要亂改」）。第三世界的場景參考《鬼滅之刃劇場版：無限列車篇》那種復古蒸汽列車：每節車廂功能不同、可以爬上車頂。
- 改了玩法、操作或測試用網址參數，要一起更新 `README.md`。
- `test.html` 是測試版（不同網址、可以另外加到主畫面）：由 `tools/make-test.mjs` 從 `index.html` 產生，不要手改；改了 `index.html` 要跑 `node tools/make-test.mjs`（`stamp.sh` 會自動跑，試玩測試也會檢查有沒有同步）。測試版只多了 `window.TEST_MODE = true`：`js/game.js` 的 `TEST_MODE` 讓所有世界、圖鑑怪物和燈泡圖鑑都開著、選難度時可以選從第幾夜開始，而且不讀不寫 localStorage 的存檔和進度。

## 改完遊戲要跑自動試玩測試

```
node tools/playtest.mjs
```

改到遊戲檔案（`index.html`、`style.css`、`js/`、`sw.js`）就要跑，全部通過（結束代碼 0）才算完成。截圖在 `playtest-out/`，可以打開來確認畫面。

- 無頭瀏覽器沒有 GPU，FPS 只有個位數，遊戲時間也走得很慢（每幀最多算 0.05 秒），看不出平板上順不順。
- 新功能如果能自動檢查，就順便在 `tools/playtest.mjs` 補一個情境或檢查。
- 測試用網址參數（要有 `world` 或 `cut` 才會生效）：
  - `?world=2&night=6`：直接開某個世界的某一夜（第 2 夜以後從天黑前 3 秒開始）；`?world=3` 是第三世界（第 2 夜以後火爐先放好 3 塊木炭）
  - `&kit=1`：帶齊武器和燈泡（第三世界另外帶 6 塊木炭、4 根木柴、3 把鑰匙）
  - `&diff=easy`／`normal`／`hard`：難度（預設 normal）
  - `&dusk`：第 1 夜也從天黑前 3 秒開始
  - `&cold`：第三世界這一天強制是寒寂之境；`&fire=0`：火爐一開始是空的（測列車停下來）
  - `?world=5`：第五世界（草原）。`&kit=1` 跟第四世界一樣只帶 16 格（木柴 10 根、沐浴球、不帶煤炭，板子放在起點南邊）；`&rain`、`&storm`、`&fog` 強制今天下雨、雷暴雨、起霧（`G.force5`），`&cold`、`&acid`、`&red` 跟第四世界一樣
  - `?world=4`：第四世界（賣場）。`&kit=1` 只帶 16 格以內的東西（背包只有 16 格），另外在旁邊的地上放各級板子各 2 片、一扇木門，背包裡有木柴和煤炭；`&cold` 寒寂之境、`&acid` 馬上下酸雨、`&red` 今晚紅月
  - `?model=cradle`（或 `leak`、`daydream`、`slice`、`gaze`、`green`、`clone`）：看怪物的 3D 模型（不用 `world`；game.js 的 `openModelView`）：圖鑑畫面只放這一隻，拖曳轉動、捏合或滾輪縮放（`Renderer.book.aim` 設定鏡頭）。還沒放進遊戲的新怪物先用這個給設計師看
  - `?nettest`（或 `&nettest`）：跟朋友一起玩改用同一個瀏覽器分頁之間的 BroadcastChannel 互連，不用上網（自動試玩的 `net` 情境用這個）
  - `?cut=1`：直接播第一世界破關的開門動畫；`?cut=2`：第二到第三世界的過場動畫；`?cut=3`：第三世界的結局（按「走進賣場」播第三到第四世界的過場動畫）
- 只跑某幾個情境：`PT_ONLY=w3,w3cold node tools/playtest.mjs`（名稱是 `scenario()` 的第一個參數）。現在共 27 個情境。
- 內建瀏覽器的面板沒顯示在前面時，Chrome 會把遊戲迴圈降到每秒 1 幀，截圖也會慢一拍：要測時間相關的東西就直接呼叫更新函式（例如 `updateWarlord(e, 0.1)`），截圖前多等一下或連拍兩張。
- 這台 Mac 沒有全域的 Node 版 Playwright（`/opt/homebrew/bin/playwright` 是 Python 版），Node 版裝在上一層目錄 `~/codebase/node_modules`，`import('playwright')` 往上找得到。
- 自己開來看：`python3 -m http.server 8765`，打開 http://localhost:8765/（跟 `.claude/launch.json` 的設定一樣）。

## 發布

```
./stamp.sh
```

要讓平板下載新版時才跑。它會寫入發布時間（台灣時間，主選單會顯示），並把 `sw.js` 的快取版本號和 `index.html` 的 `?v=` 加 1。跑完另外 commit，訊息用「發布 <stamp.sh 印出的時間>」，例如「發布 2026/10/04 11:04」。只改文件或 `tools/` 的話不用發布。

## 檔案

- `index.html`：畫面元素和各個選單（`test.html` 是它的測試版，產生出來的）。script 依序載入 `version.js` → `data.js` → `audio.js` → `world2.js` → `world3.js` → `world4.js` → `world5.js` → `vendor/peerjs.min.js` → `net.js` → `netmon.js` → `netshare.js` → `netrank.js` → `game.js`，都是一般 script，頂層的變數和函式（例如遊戲狀態 `G`、`mode`）彼此共用；最後的 `render3d.js` 是 module。
- `js/data.js`：地圖、家具、物品、燈泡的資料。第一、二世界共用 44×33 的房子（`ROOMS_HOUSE`、`DOORS_HOUSE`、`SOCKETS_HOUSE`、`FURN`）；第三世界是 59×25 的列車地圖（4 節車廂，2026/10/31 拿掉臥鋪、加寬成 7 排、天花板 3.3 公尺），自己一套 `ROOMS_W3`（房間有 `aisle`／`comp`／`roof`／`station` 旗標）、`DOORS_W3`（`vest` 連結處、`comp` 包廂、`station` 車站）、`SOCKETS_W3`、`FURN_W3`、`W3_CARS`（每節車廂的 x 範圍）、`W3_WINDOWS`、`W3`（起點、商人、禮物、過場路線、巡邏點、煙囪）。`MAP_W`／`MAP_H`、`ROOMS`、`DOORS`、`SOCKETS`、`FURN` 是「現在這個世界」的，換世界時由 `applyWorld` 重新填。另外有寶箱四級、站名和窗外風景。第四世界是 100×76 的賣場（`W4W`、`W4H`，十字主走道在 `W4AX`、`W4AY`；`W4MAP` 在載入時用程式排出樣品間 `W4_ROOMS_TMPL`、貨架、柱子；格局改版要把 `W4_MAP_VER` 加 1，舊存檔會由 `migrate4` 把蓋的板子退回來），`FURN4` 是家具能不能搬（`move`）、收納（`store`）、踩過去（`solid: false`）和功能（`fn`）；`PLANKS` 是五級板子；`wallsForWorld` 是額外的牆格子。日夜長度看 `DAY_SECS`／`NIGHT_SECS`（第四世界白天 300 秒、晚上 240 秒）。柱子是 5 根固定位置的 6×6 格大柱子（`W4_PILLARS`、`W4MAP.pillars`、`W4_PILLAR`，world4.js 的 `pillarAt4`；柱子佔到的家具會自動拿掉）；天花板在 571.2 公尺（`W4_SKY`，`W4_DIM_H`／`W4_MUSIC_H`／`W4_GRID_H`／`W4_TOP_H` 是爬高會發生事情的高度）；板材堆放在貨架上（`plankpile` 有 `on`：哪一座貨架，不佔地板）。 站上、坐下、躺下家具是通用的：`FURN_TOP_H`（頂面高度，可以是函式）、`FURN_SIT`、`FURN_LIE`，加一行 type 就能用（判斷在 game.js 的 `tileTopH`、`groundUnder`、`sitDown`、`lieDown`）。
- `js/game.js`：遊戲邏輯和介面：世界、存檔、燈光、怪物、武器、商人和扭蛋、日夜事件、輸入、主迴圈。物品列選著的那一格（`G.selId`）就是左手拿的東西，再點一下收回書包（`pickSlot`、`G.handEmpty`；3D 在 render3d.js 的 `syncHandItem`，吃東西是 `G.eat`）；蠟燭拿著才燒（`updateCandle`、`p.candleLeft`，秒數在 data.js 的 `CANDLE_SECS`）；第三世界的電視是 `lamp_tv`（一種燈具）；死掉的畫面是 `deathInfo`／`showGameover`（`G.killer` 是 `damage` 記的、`G.deathN` 存在存檔的 `deaths`）。第二大世界「生存12夜2」的選單跟主選單是同一個 `#title`（加上 `.big2`，`.t1only`／`.t2only` 換按鈕；`OPTS.big`、`setBig`、`enterBig2` 播動畫、`allUnlocked`）；存檔清單是 `recordSave`／`readSaves`／`renderSaves`（`saveGame` 每次存檔都更新這一局 `G.run` 的那一筆，照片是 `Renderer.snap()`）。`isW3()` 的分支會呼叫 `world3.js` 的函式。
- `js/world2.js`：第二世界的 5 隻怪物。
- `js/net.js`：跟朋友一起玩（PeerJS，`js/vendor/peerjs.min.js` 是原封不動的程式庫）：全域 `Net`（`Net.send`／`Net.sendTo`／`Net.on`、`Net.friends()`（`ingame` 是 false 的不要畫：回主選單、切到別的 App 的人）、`Net.paused`、`'@join'`／`'@leave'`／`'@start'`／`'@close'`），房主說了算世界、天數和時間，客人不讀寫自己的存檔；暫停也是一起的：game.js 的 `pauseGame`／`resumeGame` 是自己按的（會呼叫 `Net.pause` 告訴大家），`enterPause`／`leavePause` 只進出暫停畫面（朋友暫停、繼續時 net.js 呼叫）；改了訊息格式要把 `NET_VER` 加 1；朋友的 3D 人物在 render3d.js 的「朋友」那一段；`Net.friends()` 的 `busy` 是開著視窗或暫停畫面（不在玩）、`hp` 是血量（頭上的血量條）、`hand` 是手上拿的東西（game.js 的 `handCode`，render3d.js 的 `friendHeld` 畫）；送東西、扶朋友起來在 game.js 的 `friendTargets`（`'gift'`／`'giftback'`／`'revive'` 事件，扶起來是 `Net.wake`）。第四世界一起蓋房子的同步在 world4.js 最後一段（`net4`、`b4req`／`b4full`、`day4`；電視 `tv`、火爐燃料 `fuel`、櫃子 `store`、牆的耐打值 `whp`，特別板材堆跟著 `day4` 送）。
- `js/netmon.js`：跟朋友一起玩時的怪物同步（全域 `NetMon`）：每隻怪物由一台平板算（通常是離牠最近的人，怪物的行為照舊是追、咬 `G.p`，所以各種怪物的程式不用改），算的那台每 0.1 秒送 `'mon'`（位置加上改變了的欄位，每秒一次完整的），別人那邊同一隻怪物有 `e.rm`（主人的 id）、`updateEnemies` 不跑牠的行為只照收到的畫（`NetMon.remote`）；朋友近很多就整隻交給朋友算（`'mgive'`，指到別的東西的欄位要列在 `NM_DROP`，不然不換人）；打 `e.rm` 的怪物（`hurtMonster`、`whack`、天使）和手電筒照到都送給主人（`'mhit'`），主人那邊 `inBeam` 也算朋友的手電筒（`e.fbT`，自己的是 `inMyBeam`）；打倒了的煙和聲音是 `defeatFx`、算你打倒一隻是 `killCredit`；怪物的叫聲跟著送（`NetMon.cur`，`NM_QUIET` 是玩家自己的聲音不送）。生怪物的上限乘 `NetMon.crowd()`，`bossFull` 加 `NetMon.friendsHere()`，`findSpawn` 不生在朋友旁邊（`NetMon.nearFriend`）。新怪物如果有指到別的東西（燈、門、牆）的欄位，要嘛加進 `NM_DROP`（換人算之後自己會重新找），要嘛會一直留在原本的主人那邊。
- `js/netshare.js`：跟朋友一起玩時第一到第三世界「所有東西都同步」（全域 `NetShare`，game.js 的 `frame` 每一幀呼叫 `NetShare.tick()`）：門、燈座的燈泡、放下的燈、櫃子、地上的東西、寶箱、第三世界的火爐、停電、第二世界的花、商人的貨、寶藏星星。每 0.4 秒把這些各自整理成一段文字（`snap`：名字 → 內容），跟上一次不一樣的才送（`'ns'`），收到的人 `apply`；剛進房間和每天早上客人先不送、跟房主要一整份（`'nsreq'` → `'nsfull'`）。要多同步一樣東西：在 `snap` 加一段、在 `apply` 加怎麼套用（套用完再整理一次要跟收到的一樣，不然會一直互相送）。倒下不用重來在 net.js（`down`／`revive` 房主也用，`Net.shared`、`NET_DIE_SECS`，`'died'` 事件；房主倒著時 game.js 的 `frame` 照樣跑 `updateTime`）。朋友算的怪物往前預測在 netmon.js 的 `remote`（`e.nvx`、`e.nvy`）。
- `js/netrank.js`：跟朋友一起玩的排行榜（全域 `NetRank`，不用伺服器，只排同一個房間的人）：每個人自己算（`tick`：活著的時間、一整晚沒倒下的夜晚數、倒下次數；game.js 的 `addCoins` 呼叫 `NetRank.earn` 算賺到的硬幣，朋友送的不算），每 2 秒送 `'rk'`；`board()` 算四項的名次（總和是三項名次加起來）；畫面是 `#rank`（主選單和暫停畫面的「🏆 排行榜」）、結束畫面的 `#goRank`；最後的排行存在 localStorage 的 `home99_rank_v1`（房間關了還看得到上一次的）。
- `js/world4.js`：第四世界（無盡賣場，照 Roblox《3008》）：自己蓋的牆放在格子的「邊」上（`G.b4`：`h`／`v` 兩個陣列、`roofs`）；板子是 2×2 公尺的正方形（data.js 的 `PLANK4`；門也一樣大、兩扇對開），一片橫跨兩個格子的邊（`spanEdges`），同一個位置往上疊：兩個邊存的是同一疊（陣列），每一片有 `lv`、`stk`，`wallBetween` 回傳最下面那片當代表（`stackH`、`hasGlass`、`wallHigh`、`wallOpaque` 看整疊），下面的拿掉上面會掉下來（`restack`）；屋頂（2 公尺高）和斜坡都蓋住 2×2 格，`G.b4.roofs`、`G.b4.ramps` 每一格存同一個物件（加、拿掉用 `setRoof4`／`delRoof4`、`setRamp4`／`delRamp4`，一個一個看用 `roofList4()`、`rampList4()`；`surf4` 給 game.js 的 `groundUnder` 用，屋頂也站得上去，`headroom4` 讓你在屋頂底下跳會撞到頭）；舊存檔（沒有 `sq: 2`）蓋的板子由 `builtPlanks4` 換算成大板子退回來；梯子是 `ladders4`（按 E 抓住梯子，`ride.climb` 期間 `updateClimb4` 照往前推多少自己爬，跳放手：`letGoLadder4`；長鋁梯 `lad4` 收在倉儲貨架裡（`rack.lad`，`takeLadder4` 拿出來是 `dyn` 家具），自己架、`f.lean` 是斜多少，爬到哪個高度前面有地方站就按 E 跨過去：`ladStep4`、`ladStepOff4`）；倉儲貨架每一層都站得上去（data.js 的 `FURN_DECKS`，game.js 的 `deckAt`、`bodyH`：層和層之間要蹲著）；屋頂可以在任何 2 公尺的倍數（`r.h`，`roofKey4`、`roofsAt4`：2 公尺的鍵還是 `"x,y"`，更高的是 `"x,y,高度"`；用到的高度記在 `G.b4.rhs`；選樓層是 `bld().lvl`、`setRoofLevel4`，從你站的那一層往上數）；長鋁梯和家具都可以放在樓上、或選了樓層貼著柱子黏在半空中（`f.z` 是高度，不放進 `furnGrid`；梯子是 `L.z0`）；跳起來攀上板子的邊緣是 `mantle4`（game.js 的 `p.mantle`），在兩層中間跳時頭的高度是 `HEAD_JUMP`、鏡頭用 `ceil4` 壓低；手上的板子、梯子放回貨架是 `backSpot4`；SCP-3008-2 和 Hubert 跳到頭上是 `leap4`（`e.leap`、`e.z`）；爬高的效果和天氣的聲音在 `ambient4`（game.js 的 `frame` 每一幀呼叫）；板子加厚是 `pc.plies`（`thickTarget4`、`toggleThick4`，預覽的 kind 是 `'thick'`）；燈可以放在家具、貨架、屋頂上（燈的 `h`，game.js 的 `lampTile`）；家具斜放、橫放是 `f.tx`、`f.tz`（只是擺的樣子）；轉 15°、45° 的斜牆是 `free: true`（`cx`、`cy`、`ang`），碰撞照線段算，尋路、視線、光、在家裡把它穿過的格子當成有牆（`G.b4.cells`、`freeIn`），碰撞（`hitsWall4`）、視線（`sightBlocked4`）、尋路（`computeFlow4`：打得破的牆很貴、玻璃過不去，怪物路上有牆就記在 `e.wallAhead` 去打）、光（`lightMask4`：被不透明的牆擋住）、「在家裡」（`enclosure4`）都要算上它；拿在手上的東西是 `G.hand`（板子、家具，或背包滿了多拿的第 17 個）、預覽 `ghost4()`、放下 `place4()`；架上擺的真的東西（`DISPLAY4` 的架子，`shelfSlots4` 排位置、`stockShelves4` 每天補貨，是 `G.pickups` 裡有 `s`、`si`、`z` 的那些，看著按 E 拿：`lookedPickup4`；3D 模型在 render3d.js 的 `item3D`）、口哨（`whistle4`、`whistleDots4` 找出怪物和人，render3d.js 的 `renderWhistle4` 畫完畫面再把牠們整隻塗成紅色、藍色畫一次；跟朋友一起玩時也送 `'whistle4'` 事件給朋友，`friendWhistle4` 讓你在朋友的畫面上變成藍色的人影）、背包 16 格、櫃子收納、火爐、天氣（紅月、寒寂之境、酸雨；寒寂之境的熱源在 `heat4`：火爐、岩漿板子、亮著的檯燈和電視，加上手上的蠟燭 `candleWarm`（world3.js）和躺在家裡的床 `bedAtHome4`）、神秘店員（第四世界開始沒有早晨禮物、沒有電箱）、5 隻新怪物、燈泡圖鑑、過場和結局。牆、門、家具改變了要呼叫 `b4Changed()`（路線、光、在家裡都會重算）。
- `js/world5.js`：第五世界「世界夾層」（照設計師第五次手稿的文字說明，設計見 `docs/world5-plan.md`）：沒有天花板的夢核草原。**`isW4()` 在第四、五世界都是 true**（背包、自己蓋房子、火爐、天氣、存檔都用第四世界那一套），第五世界不一樣的地方用 `isW5()`，world4.js 的 `startDay4`、`update4`、`addTargets4`、`load4`、`save4`、`newGame4`、`testStart4` 會呼叫這裡：砍樹（`chop5`、`fellTree5`、`regrow5`，樹是 `FURN` 裡的 `tree5`，倒了 `f.cut` 是哪一天）、樹上和花上長的東西（`stock5`，`G.pickups` 裡有 `s` 的，物資表是家具的 `grow`，不是可以搜索的 `loot`）、釣魚（`fish5`）、沐浴球（`useBath5`、`updateBath5`、沐浴球機 `openBath5`）、工作台的合成書（`openBook5`、`RECIPES5`，做好的家具 `makeFurn5` 有 `dyn`）、天氣（`W5_WEATHER` 在 data.js，`wxOn5`、`rain5`、`fog5`、雷暴雨 `updateWeather5`）、7 隻新怪物的行為（`SPECIAL_AI` 的 `update*5`，`rage5` 是被打到會生氣、`ring5` 放震波（用第四世界的 `G.waves4`）；有些樹的樹幹是特別方塊 `f.ore`（data.js 的 `oreAt5`）、`scheduleNight5`、`spawnW5Monster`、`GRADE5`、`INTRO5`）、破關的文字 `endVictory5`；跟朋友一起玩的同步在 `net5Apply`（world4.js 的 `net4Apply` 收到不認得的事件時呼叫：`chop5`、`fell5`、`mk5`、`bath5`、`fx5`、`bolt5`、`motes5`；`day4` 和 `b4full` 多了砍倒的樹 `applyCut5`；閃電由房主決定，客人不自己打雷；自己做的家具 id 是亂數，兩個人做的不會撞號）。水（池塘和河）是 `W5MAP.water`，可以踩進去（不是牆）：河床比草地低（`W5MAP.corner`／`bed`，game.js 的 `floorH` 在第五世界回傳負的、`wading`），3D 的草地是一格一格的網格、水面半透明。沐浴球有顏色（`BATH_COLS`，`b.col`），泡完水還會染色幾秒（`b.done`、`b.fade`；3D 在 render3d.js 的 `syncBath5`）。蓋房子用方塊（最後面「方塊」那一段）：`G.b4.vox` 是格子 → 那一格的方塊 `[{ z, tier, hp }]`，背包裡的 `blk1`～`blk5` 選了按 Q 放在看著的地方（`aim5`、`placeBlock5`、`takeBlock5`），玩家照高度算碰撞（game.js 的 `hits`、`groundUnder` 會問 `voxFree5`、`voxTop5`），怪物只看最下面兩層（`voxLow5`，也接在 `isSolid` 裡；擋路就打：`bashVox5`），疊兩層算牆（`voxWall5` 接在 `isWall` 裡），存在 `w5.vox`，同步是 `vox`／`unvox`；3D 是 `syncVox5`（每一種一個 InstancedMesh）。舊存檔的板子還是照第四世界那一套。
- `js/world3.js`：第三世界：車站門的鎖、火爐和燃料、列車停下來、寶箱、車頂（爬梯和艙口用換位置的方式上下，車頂的風）、體溫和寒寂之境、大白燈的擁抱、4 隻新怪物（墮落戰神只在 `aisle` 房間裡走、檮杌會跟著上車頂）、過場動畫和結局、圖鑑的「見過」紀錄。
- `js/render3d.js`：Three.js 3D 畫面，模型都是程式產生的；貼圖大部分是程式畫的，第三世界的牆壁、地板、天花板、車身、車門、車頂、地毯、家具的材質（胡桃木、絨布、皮箱、黃銅、桌布）、車窗外的風景（遠景、五種中景、白天的站場；中景和站場是 Gemini 畫在洋紅色背景上再去背）、牆上的海報（`W3.posters`）和時刻表是照片貼圖（`PHOTO_TEX`，載入好才開始畫，載不到就用程式畫的；家具用 `photoMat(照片, 顏色)`，照片乘上顏色，深淺跟原本的純色一樣）。怪物也用照片材質，形狀、顏色、臉和花紋不變：`withDetail(材質, 名字, 一公尺幾張, 強度)` 把 `d-*` 細節紋路（照片除以模糊過的自己，平均是灰色）用模型座標的三向投影乘在原本的顏色上（不靠 UV，細長的手腳不會拉長）；菇傘、菌褶、菇柄、葵花籽、花瓣、熔岩直接用 `m-*` 照片（`photoInto` 畫進原本的畫布再拉回原本的平均色）；眼球的貼圖用 `overlayDetail` 疊眼白的照片。光照貼圖的大小跟著地圖走（`allocLM`）。第三世界的場景（車廂、車站、真的窗戶和會捲動的車外風景、滑門、家具、寶箱、大白、新怪物、車頂和車頭的鍋爐煙囪）在「第三世界」那幾段；座位上寫實、形形色色的乘客在「第三世界的乘客」那一段（臉和衣服用畫布畫，零件合併成幾個網格）；車頂比車廂地板高 `ROOF_H`，放東西和擺鏡頭都要加 `floorH(x, y)`。第五世界（還在做，只有模型）的怪物在「第五世界」那一段，照設計師第五次手稿 `docs/sketches/IMG_7436.jpeg`：搖籃囈語 `buildCradle`（嬰兒頭用 `sculptGeo` 一圈一圈的網格雕出五官、眼皮貼著眼球 `crSnapLid`；四片蛾翅膀上九顆流血的眼睛）、記憶洩漏源 `buildLeak`（22 公尺的灰白巨頭，臉和裂開的洞跟貼圖用同一個 `lkShape`，貼圖一個一個像素算；洞裡的頭髮、一隻眼睛、兩根骨爪）、白日夢 `buildDaydream`（16 公尺長、像雲的一團肉 `dmCloudPt`，上下緣照設計圖量的 `DM_TOP`／`DM_BOT`；左邊一張睡著的臉 `dmHeadPt`（綠溫室、複製人的臉也用它，換頭的半徑）、融化的脖子、底下垂著黏液、地上的手臂和圓球）、夢境切片 `buildSlice`（硨磲貝：上下兩片殼 `slShellPt`、紫色的肉 `slMantlePt`、擠出來的嬰兒頭 `slHeadPt`，五官整個歪 `SL_ROT`，眼皮的形狀 `crLidE` 的 `S` 參數）、404視線 `buildGaze`（瘦長的黑色人形、掛滿黑毛 `hairGeo`，頭會「卡」一下）、綠溫室 `buildGreen`（裂開的豆莢 `gfValveGeo`，芯上四顆睡著的頭）、複製人 `buildClone`（粉紫色的一團肉 `clBodyPt`，上面一排六顆一樣的頭）。第五世界的晚上會出來（行為在 world5.js），圖鑑也有，`?model=cradle`、`leak`、`daydream`、`slice`、`gaze`、`green`、`clone` 單獨看一隻（貼圖是預先畫好的圖檔 `tex/m5-*.webp`，`m5Tex` 載入，2048×1024 的縮成 1024×512；改了怪物貼圖的畫法要跑 `node tools/make-monster5-tex.mjs` 重新產生，新的檔名要加進 `sw.js` 的 `ASSETS`；圖檔載不到才當場畫，網址加 `&bake5` 一律當場畫）。舊怪物正照同一套做法一隻一隻重做（順序和進度在 `docs/monster-upgrade-plan.md`）：在「舊怪物照第五世界的做法重做」那一段，每隻在自己那一段登記 `UPG.<kind> = { build, sync, view }`（`buildEnemy`、`syncEnemy`、圖鑑會先用 `UPG` 的，舊的 `build*`、`NEW_BUILD`、`BOOK_VIEW` 不用動；花（眼球花 `eye`、向日葵眼 `sunflower`、千眼菇 `shroom`）登記 `UPG.<ptype>.flower = { build(f, g), sync(f, r, t, p, awake) }`，`buildFlower`、`syncFlower` 會先用；每個世界有自己一塊「第 N 世界重做的怪物」，分開做才不會在合併時打架），貼圖一樣用 `m5Tex` 存成 `tex/m5-*.webp`（黑影是 `sh*`）；逐點畫貼圖的雜訊用 `fbm3`，幾個零件合成一個網格用 `mergeParts`。第五世界的草原在「第五世界「世界夾層」的草原」那一段：`buildMeadow5`（草地、水、橋、樹和花都是 InstancedMesh，砍倒的樹 `Renderer.tree5` 換成樹樁）、天空 `makeSky5`／`sky5Colors`（地平線的顏色也是霧的顏色）、`syncMeadow5`（河水、閃電）、雨絲 `syncRain5`、`meadow5Furniture`（工作台、沐浴球機、方塊、營火）（自動試玩的 `book` 情境也是；很大的怪物在 `BOOK_VIEW` 用 `ds` 把舞台放大，不縮小模型）。第四世界在「第四世界」那幾段：`buildStore4`（地板、天花板的日光燈板、牆、柱子、招牌）、`store4Furniture`（家具全部程式產生，每件照材質合成幾個網格 `mergeByMat`；搬動時 `Renderer.furn4` 拆掉重建）、`syncBuild4`（自己蓋的牆、屋頂、地上的板子）、5 隻新怪物和神秘店員（`syncMonster4`；照設計圖重做的神秘店員是「第四世界重做的怪物」那一段的 `clkNew`、`clkSync`，`?model=clerk` 看模型）、雪和酸雨（`syncWeather4`），光照貼圖用 `addLight4`。
- `js/audio.js`：音效和音樂都用 WebAudio 即時合成，沒有音檔。第四世界有自己的背景音（`scheduleStore4`：白天像廣播的電鋼琴、晚上低沉的不和諧長音；`Sound.setAlt` 是爬到多高、`Sound.setWind` 是寒寂之境的風聲）。game.js 的 `solidBodies` 讓所有世界的怪物是實體（不跟你、不跟別的怪物疊在一起）。
- `js/version.js`：發布時間，由 `stamp.sh` 寫入，不要手改。
- `sw.js`：離線快取，只在 https 啟用，本機開發時不會快取。
- `manifest.webmanifest`／`manifest-test.webmanifest`：正式版和測試版的 PWA 設定（名字、開始網址不同，所以可以各自加到主畫面）。
- `tools/make-test.mjs`：從 `index.html` 產生 `test.html`。
- `tools/make-monster5-tex.mjs`：把第五世界怪物和重做過的舊怪物（`UPG`）的貼圖畫好存成 `tex/m5-*.webp`（無頭瀏覽器打開 `?model=cradle&bake5`，呼叫 `Renderer.bake5()`）。
- `docs/world2-plan.md`：第二世界的設計計劃書。
- `docs/world3-plan.md`：第三世界（末班列車）的設計計劃書（已經做完）。
- `docs/world4-plan.md`：第四世界（無盡賣場）的設計計劃書（設計圖上的連 WiFi 多人連線還沒做，要另外架伺服器）。
- `docs/world5-plan.md`：第五世界（世界夾層）的設計計劃書：手稿的文字說明怎麼做、12 天的天氣、7 隻新怪物的行為。
- `docs/monster-upgrade-plan.md`：舊怪物照第五世界的做法一隻一隻重做：做法、順序（照生物圖鑑）、設計師對每隻的意見、進度。
- `docs/designer-notes-8.md`：設計師第八次紙條（`IMG_7616`～`IMG_7618`、`52036.jpg`）：第一大世界要改要加的（第一批）和「生存12夜2」第二大世界的選單（第二批）。
- `docs/designer-notes-7.md`：設計師第七次紙條（`docs/sketches/IMG_7557.jpg`）：17 項要改的地方和每一項怎麼改。
- `docs/designer-notes-6.md`：設計師第六次紙條（`docs/sketches/IMG_7507.jpeg`）：二十幾項要改的地方、每一項怎麼改、分幾批做、做到哪裡。
- `tools/playtest.mjs`：自動試玩測試。
- `tex/*.webp`：照片貼圖（都在 `sw.js` 的 `ASSETS` 裡；`m5-*` 不是照片，是第五世界怪物預先畫好的貼圖，見上面的 `tools/make-monster5-tex.mjs`）。原圖是用 Chrome 在 Gemini 網頁生成的 2048×2048 JPEG，下載在 `generated-images/`（很大，不放進 git）；`python3 tools/make-photo-tex.py` 把原圖修成可以無縫重複的貼圖、壓成 WebP（`--preview` 會在 `playtest-out/` 拼一張重複排的預覽，`--monsters` 只做怪物的）。要加新的照片貼圖：在 Gemini 生成、下載，把檔名加進 `make-photo-tex.py` 的 `SOURCES` 和輸出，再加進 `render3d.js` 的 `PHOTO_TEX` 和 `sw.js` 的 `ASSETS`。不要用 Gemini 的 MCP（要另外付費），用 Chrome 操作網頁生成；一定要用「下載原尺寸」，下載不了就告訴使用者，不要改用網頁上的預覽圖。
