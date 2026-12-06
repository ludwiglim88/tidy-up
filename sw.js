// Tidy Up offline cache. Bump VERSION when releasing an update.
const VERSION = 'tidyup-v1';
const FILES = ["./", "index.html", "game.js", "manifest.json", "assets/ui/apple-touch-icon.png", "assets/ui/booster_extra_slot.png", "assets/ui/booster_hint.png", "assets/ui/booster_magnet.png", "assets/ui/booster_pack.png", "assets/ui/booster_pack_open.png", "assets/ui/booster_shuffle.png", "assets/ui/booster_undo.png", "assets/ui/box_closed.png", "assets/ui/box_open.png", "assets/ui/button_home.png", "assets/ui/button_next.png", "assets/ui/button_play.png", "assets/ui/button_retry.png", "assets/ui/counter_pill.png", "assets/ui/gear.png", "assets/ui/icon-512.png", "assets/ui/logo.png", "assets/ui/panel.png", "assets/ui/sparkle.png", "assets/ui/star_empty.png", "assets/ui/star_full.png", "assets/ui/top_bar.png", "assets/ui/tray_4.png", "assets/ui/tray_5.png", "assets/ui/tray_6.png", "assets/ui/tray_7.png", "assets/ui/tray_8.png", "assets/ui/tray_9.png", "assets/objects/beach_ball.png", "assets/objects/beanie.png", "assets/objects/book_blue.png", "assets/objects/book_green.png", "assets/objects/bunny_plush.png", "assets/objects/candle.png", "assets/objects/cookie.png", "assets/objects/crayon.png", "assets/objects/cupcake.png", "assets/objects/donut.png", "assets/objects/game_controller.png", "assets/objects/hair_bow.png", "assets/objects/hair_clip.png", "assets/objects/headphones.png", "assets/objects/juice_box.png", "assets/objects/milk_carton.png", "assets/objects/panda_plush.png", "assets/objects/pencil_cup.png", "assets/objects/picture_frame.png", "assets/objects/potted_plant.png", "assets/objects/rain_boot.png", "assets/objects/remote_control.png", "assets/objects/rubber_duck.png", "assets/objects/scissors.png", "assets/objects/scrunchie.png", "assets/objects/slipper.png", "assets/objects/sneaker.png", "assets/objects/sock.png", "assets/objects/star_ball.png", "assets/objects/storybook_open.png", "assets/objects/t_shirt.png", "assets/objects/teddy_bear.png", "assets/objects/tennis_ball.png", "assets/objects/toy_car.png", "assets/objects/toy_robot.png", "assets/objects/water_bottle.png", "assets/rooms/bedroom.jpg", "assets/rooms/kitchen.jpg", "assets/rooms/living_room.jpg"];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  // Code: network first (get updates), fall back to cache offline. Art: cache first.
  const isCode = /\/(index\.html|game\.js|manifest\.json)?$/.test(url.pathname);
  if (isCode) {
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); return r; })
      .catch(() => caches.match(e.request, {ignoreSearch: true})));
  } else {
    e.respondWith(caches.match(e.request).then(m => m || fetch(e.request)));
  }
});
