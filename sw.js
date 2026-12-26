// 在家生存 12 夜 — 離線快取
// 第一次打開時把整個遊戲存到平板裡，之後沒有網路也能玩。
// 每次更新遊戲都要改 VERSION，平板連上網路時就會自動下載新版本。
const VERSION = 'home12-v50';
const ASSETS = [
  './', './index.html', './style.css', './manifest.webmanifest', './test.html', './manifest-test.webmanifest',
  './js/version.js', './js/data.js', './js/audio.js', './js/world2.js', './js/farm2.js', './js/garden2.js', './js/world3.js', './js/world4.js', './js/world5.js', './js/pets5.js', './js/world6.js', './js/holiday.js', './js/dex.js', './js/mount.js', './js/bees5.js', './js/net.js', './js/netmon.js', './js/netshare.js', './js/netrank.js', './js/lobby.js', './js/game.js', './js/render3d.js',
  './js/vendor/peerjs.min.js',   // 跟朋友一起玩的連線程式庫（沒有網路時也要載得到，遊戲才不會壞）
  './lib/three.module.js', './lib/three.core.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
  // 照片貼圖（render3d.js 的 PHOTO_TEX）：第三世界的場景
  './tex/ad-herb.webp', './tex/w3-wall.webp', './tex/w3-ironwall.webp', './tex/w3-velvet.webp', './tex/w3-runner.webp', './tex/w3-carpet.webp',
  './tex/w3-tile.webp', './tex/w3-ceiling.webp', './tex/w3-iron.webp', './tex/w3-herringbone.webp', './tex/w3-concrete.webp',
  './tex/w3-wood.webp', './tex/w3-leather.webp', './tex/w3-brass.webp', './tex/w3-linen.webp', './tex/w3-station.webp',
  './tex/w3-carriage.webp', './tex/w3-cardoor.webp', './tex/w3-door.webp', './tex/w3-roof.webp', './tex/w3-rug.webp',
  './tex/w3-far.webp', './tex/w3-mid-plain.webp', './tex/w3-mid-trees.webp', './tex/w3-mid-bridge.webp', './tex/w3-mid-snow.webp', './tex/w3-mid-city.webp',
  './tex/w3-yard.webp', './tex/w3-timetable.webp', './tex/w3-poster-bridge.webp', './tex/w3-poster-snow.webp', './tex/w3-poster-meadow.webp',
  // 怪物的照片材質（細節紋路 d-*、直接用的照片 m-*）
  './tex/d-skin.webp', './tex/d-birdleg.webp', './tex/d-cotton.webp', './tex/d-bone.webp', './tex/d-steel.webp', './tex/d-rag.webp', './tex/d-bark.webp',
  './tex/d-moss.webp', './tex/d-hair.webp', './tex/d-grass.webp', './tex/d-fur.webp', './tex/d-sclera.webp', './tex/d-slug.webp', './tex/d-corpse.webp',
  './tex/m-capred.webp', './tex/m-capk.webp', './tex/m-gills.webp', './tex/m-stem.webp', './tex/m-seeds.webp', './tex/m-petal.webp', './tex/m-rock.webp', './tex/m-lava.webp',
  // 第五世界怪物預先畫好的貼圖（render3d.js 的 m5Tex，tools/make-monster5-tex.mjs 產生）
  './tex/pets5-icons.webp',   // 第五關寵物的圖示（tools/make-pet-icons.mjs）
  './tex/m5-cr.webp', './tex/m5-lk.webp', './tex/m5-dmCloud.webp', './tex/m5-dmFace.webp', './tex/m5-slShellfalse.webp', './tex/m5-slShelltrue.webp',
  './tex/m5-slMantle.webp', './tex/m5-slHead.webp', './tex/m5-gzSkinfalse.webp', './tex/m5-gzSkintrue.webp', './tex/m5-gzHead.webp',
  './tex/m5-gfLeaffalse.webp', './tex/m5-gfLeaftrue.webp', './tex/m5-gfFace11.webp', './tex/m5-gfFace12.webp', './tex/m5-gfFace13.webp', './tex/m5-gfFace14.webp', './tex/m5-clHead.webp',
  './tex/m5-crSclera.webp', './tex/m5-iris26.webp', './tex/m5-iris22.webp', './tex/m5-iris30.webp', './tex/m5-lkWisp.webp', './tex/m5-dmFlesh.webp',
  './tex/m5-gzIris.webp', './tex/m5-slIn.webp', './tex/m5-gfCore.webp', './tex/m5-clSkin.webp',
  // 照第五世界的做法重做的舊怪物：黑影
  './tex/m5-shBody.webp', './tex/m5-shLimb.webp', './tex/m5-shHead.webp', './tex/m5-shGlow.webp', './tex/m5-shShell.webp', './tex/m5-shPuff.webp',
  // 第一世界重做的怪物（新的檔名加在這一行下面）
  './tex/m5-skLimb.webp', './tex/m5-skEmber.webp', './tex/m5-skHead.webp', './tex/m5-skGlow.webp',
  './tex/m5-fsSkin.webp', './tex/m5-fsHead.webp', './tex/m5-fsEye.webp',
  './tex/m5-blSkin.webp', './tex/m5-blBump.webp', './tex/m5-blEye.webp', './tex/m5-blEyeGlow.webp',
  './tex/m5-efStem.webp', './tex/m5-efLeaf.webp', './tex/m5-efCalyx.webp', './tex/m5-efSclera.webp', './tex/m5-efIris.webp',
  './tex/m5-wmHead.webp', './tex/m5-wmIris.webp', './tex/m5-wmDress.webp',
  './tex/m5-cwHead.webp', './tex/m5-cwIris.webp', './tex/m5-cwStripe.webp', './tex/m5-cwHat.webp', './tex/m5-cwBalloon.webp',
  './tex/m5-kwHead.webp', './tex/m5-kwGown.webp',
  './tex/m5-mmHead.webp', './tex/m5-mmBody.webp',
  './tex/m5-tlHead.webp', './tex/m5-tlGlow.webp',

  // 第二世界重做的怪物（新的檔名加在這一行下面）
  './tex/m5-w2sfAtlas.webp', './tex/m5-w2sfDisc.webp', './tex/m5-w2sfDiscH.webp', './tex/m5-w2sfLid.webp', './tex/m5-w2sfEye.webp', './tex/m5-w2sfIris.webp',
  './tex/m5-w2muCap.webp', './tex/m5-w2muCapH.webp', './tex/m5-w2muAtlas.webp', './tex/m5-w2muLid.webp', './tex/m5-w2muEye.webp',
  './tex/m5-w2grBlade.webp', './tex/m5-w2grHead.webp', './tex/m5-w2grBody.webp',
  './tex/m5-w2snBody.webp', './tex/m5-w2snBodyH.webp', './tex/m5-w2snBodyS.webp', './tex/m5-w2snLip.webp', './tex/m5-w2snThroat.webp', './tex/m5-w2snEye.webp',
  './tex/m5-w2glLimb.webp', './tex/m5-w2glHead.webp', './tex/m5-w2glTop.webp', './tex/m5-w2glSkirt.webp', './tex/m5-w2glHair.webp', './tex/m5-w2glPetal.webp',

  // 第三世界重做的怪物（新的檔名加在這一行下面）
  './tex/m5-krSkin.webp', './tex/m5-krHead.webp', './tex/m5-krCap.webp', './tex/m5-krCapE.webp', './tex/m5-krEye.webp', './tex/m5-krRag.webp', './tex/m5-krStrip.webp',
  './tex/m5-wlSkull.webp', './tex/m5-wlPlate.webp', './tex/m5-wlCloak.webp', './tex/m5-wlWrap.webp',
  './tex/m5-twFur.webp', './tex/m5-twHead.webp', './tex/m5-twStrand.webp', './tex/m5-twEye.webp',

  // 第四世界重做的怪物（新的檔名加在這一行下面）
  './tex/m5-shkCarton.webp', './tex/m5-shkSclera.webp', './tex/m5-shkIris.webp', './tex/m5-shkLid.webp',
  './tex/m5-mimHead.webp', './tex/m5-mimHeadS.webp', './tex/m5-mimBody.webp', './tex/m5-mimBodyS.webp', './tex/m5-mimLimb.webp', './tex/m5-mimIris.webp',
  './tex/m5-stfHead.webp', './tex/m5-stfShirt.webp', './tex/m5-stfSleeve.webp', './tex/m5-stfPants.webp', './tex/m5-stfBadge.webp',
  './tex/m5-hubBody.webp', './tex/m5-hubLeg.webp', './tex/m5-hubPipe.webp',
  './tex/m5-embBody.webp', './tex/m5-embLimb.webp', './tex/m5-embHead.webp', './tex/m5-embGlow.webp', './tex/m5-embWing.webp', './tex/m5-embWingE.webp', './tex/m5-embFlame.webp', './tex/m5-embFlameMask.webp',
  './tex/m5-clkCloak.webp', './tex/m5-clkSkin.webp', './tex/m5-clkPail.webp', './tex/m5-clkStick.webp', './tex/m5-clkCoal.webp',   // 神秘店員

];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 先用存好的檔案（離線也能玩），沒有的才上網抓
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
