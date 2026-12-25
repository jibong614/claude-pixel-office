'use strict';
/*
 * Claude Office — 미니어처 사무실 화면
 *
 * 그리는 방식
 *   - 픽셀아트(바닥·벽·책상·사람)는 낮은 해상도의 보조 캔버스(art)에 1:1로 그린 뒤
 *     정수 배율(K)로 확대해 메인 캔버스에 붙인다 → 픽셀이 뭉개지지 않는다.
 *   - 글자(이름표·말풍선·팀 이름)는 메인 캔버스에 화면 해상도로 따로 그린다 → 한글이 선명하다.
 *
 * 데이터
 *   - 앱(C#)이 대화 기록을 감시해 만든 스냅샷을 window.chrome.webview 메시지로 보내 준다.
 *   - 휴대폰 보기: PC가 보여 준 QR 주소(# 뒤에 db·u·k)로 열면, PC가 Firebase 에 올린 암호화 요약을 받아 해독해 그린다(보기 전용).
 *   - 브라우저로 직접 열거나 ?demo 를 붙이면 견본 데이터로 모든 상태를 돌아가며 보여 준다.
 */

// 이 화면 파일의 버전 — csproj 의 <Version> 과 같아야 한다(다르면 빌드가 멈춘다). 휴대폰 화면이 최신인지 설정 맨 위에 보여 준다
const PAGE_VERSION = '2.0.01';

// ───────────────────────────── 연결 ─────────────────────────────

const host =window.chrome && window.chrome.webview ? window.chrome.webview : null;
const params = new URLSearchParams(location.search);
// 휴대폰 보기 연결 정보: PC가 보여 준 QR 주소의 # 뒤(데이터 주소 db·경로 u·해독 키 k). # 뒤 값은 웹 서버로 전송되지 않는다.
// 설치한 앱(홈 화면)은 # 없이 시작 주소로 열리므로, QR로 처음 열 때 이 기기에 저장해 두고 다음부터는 그것을 쓴다.
const LINK_KEY = 'co.m.link';

// 데이터 주소는 Firebase Realtime Database(또는 이 PC의 시험 서버)만 — 공용 페이지라 남이 만든 링크로 엉뚱한 서버에 붙지 않게
function okDbUrl(s) {
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      if (['127.0.0.1', 'localhost'].includes(u.hostname)) return true;
      return u.protocol === 'https:' && /\.(firebaseio\.com|firebasedatabase\.app)$/.test(u.hostname);
    }
  } catch { /* 주소 모양이 아님 */ }
  return false;
}

function readRemoteLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has('db') && h.has('u') && h.has('k') && okDbUrl(h.get('db'))) {
    const link = { db: h.get('db'), u: h.get('u'), k: h.get('k') };
    try { localStorage.setItem(LINK_KEY, JSON.stringify(link)); } catch { /* 저장 못 해도 이번에는 볼 수 있다 */ }
    history.replaceState(null, '', location.pathname + location.search);   // 주소창·방문 기록에서 키를 지운다
    return link;
  }
  if (location.hostname === 'office.local') return null;   // PC 앱 자체 화면(WebView2 가상 주소)은 저장된 연결 정보를 쓰지 않는다
  try {
    const s = JSON.parse(localStorage.getItem(LINK_KEY));
    return s && s.db && s.u && s.k && okDbUrl(s.db) ? s : null;
  } catch {
    return null;
  }
}

const remoteLink = params.has('demo') ? null : readRemoteLink();
// 이미 열린 화면에서 QR 주소(# 만 다름)로 가면 브라우저가 페이지를 다시 읽지 않는다 — 새 연결 정보로 다시 연다(키를 새로 만든 뒤 등)
window.addEventListener('hashchange', () => {
  if (new URLSearchParams(location.hash.slice(1)).has('k')) location.reload();
});
// 웹 서버(공용 페이지 GitHub Pages)에 올린 휴대폰 화면 — 연결 정보가 없으면 견본 대신 "QR을 찍어 주세요"를 보여 준다
const HOSTED = location.protocol === 'https:' && location.hostname !== 'office.local';
if (HOSTED && !remoteLink && !params.has('demo') && !params.has('app') && !params.has('pet') && !params.has('widget_window') && !params.has('settings_window')) {
  location.replace('intro.html' + location.search + location.hash);
}
const REMOTE = !params.has('demo') && (!!remoteLink || HOSTED);
const DEMO = !REMOTE && (!host || params.has('demo'));
const WIDGET_WINDOW = params.has('pet') || params.has('widget_window') || params.has('miniwidget'); // 바탕화면 미니위젯 전용 창(?widget_window=1)
const PET_WINDOW = WIDGET_WINDOW; // 하위 호환 별칭
if (WIDGET_WINDOW && typeof document !== 'undefined' && document.body) {
  document.body.classList.add('widget-window', 'pet-window');
}
const SETTINGS_WINDOW = params.has('settings_window'); // 독립 설정 전용 창(?settings_window=1)
if (SETTINGS_WINDOW && typeof document !== 'undefined') {
  if (document.documentElement) document.documentElement.classList.add('settings-window');
  if (document.body) document.body.classList.add('settings-window');
}

// 화면 언어(⚙️ → 사무실 → 화면 언어). PC 앱은 주소의 ?lang=en 으로 알려 준다(한국어는 붙이지 않음).
// 휴대폰 보기는 PC가 요약에 실어 보낸 언어를 이 기기에 저장해 두고 쓴다(startRemote — 다르면 저장하고 다시 연다).
const LANG_KEY = 'co.m.lang';
const LANG = (() => {
  const q = params.get('lang');
  if (q === 'en' || q === 'ko') return q;
  if (REMOTE) {
    try { const s = localStorage.getItem(LANG_KEY); if (s === 'en' || s === 'ko') return s; } catch { /* 저장소를 못 쓰면 기본 */ }
  }
  return 'ko';
})();
/** 한국어·영어 문구 중 지금 화면 언어의 것. 화면 글은 열 때 정해지므로 언어를 바꾸면 페이지를 다시 연다. */
const T = (ko, en) => (LANG === 'en' ? en : ko);
document.documentElement.lang = LANG;
// index.html 의 고정 글: 영어면 data-en(글)·data-en-title(풍선 도움말)·data-en-ph(입력칸 안내) 로 바꾼다
if (LANG === 'en') {
  for (const el of document.querySelectorAll('[data-en]')) el.textContent = el.dataset.en;
  for (const el of document.querySelectorAll('[data-en-title]')) el.title = el.dataset.enTitle;
  for (const el of document.querySelectorAll('[data-en-ph]')) el.placeholder = el.dataset.enPh;
}

/** 앱(C#)에 알리기. 휴대폰 보기에서는 앱이 없으니 보내지 않는다. */
const send = (msg) => { if (host && !REMOTE) host.postMessage(msg); };

// ============================================================
// 44 Master Confirmed Pixel Art Icons Atlas & Renderer
// ============================================================
const pixelSpritesImg = new Image();
pixelSpritesImg.src = 'icons/pixel_sprites.png';

const PIXEL_SPRITES_ATLAS = {
  "stop": { "emoji": "🛑", "name": "비상 중지", "x": 0, "y": 0 },
  "hand": { "emoji": "✋", "name": "승인 대기", "x": 16, "y": 0 },
  "gear": { "emoji": "⚙️", "name": "설정 기어", "x": 32, "y": 0 },
  "search": { "emoji": "🔍", "name": "빠른 검색", "x": 48, "y": 0 },
  "coffee": { "emoji": "☕", "name": "커피 휴식", "x": 64, "y": 0 },
  "moon": { "emoji": "🌙", "name": "야간 모드", "x": 80, "y": 0 },
  "chart": { "emoji": "📊", "name": "통계 차트", "x": 96, "y": 0 },
  "broom": { "emoji": "🧹", "name": "청소 정리", "x": 112, "y": 0 },
  "coin": { "emoji": "🪙", "name": "토큰 코인", "x": 0, "y": 16 },
  "trophy": { "emoji": "🏆", "name": "업적 트로피", "x": 16, "y": 16 },
  "caution": { "emoji": "⚠️", "name": "주의 경고", "x": 32, "y": 16 },
  "chat": { "emoji": "💬", "name": "말풍선", "x": 48, "y": 16 },
  "laptop": { "emoji": "💻", "name": "노트북/CRT", "x": 64, "y": 16 },
  "bulb": { "emoji": "💡", "name": "전구 아이디어", "x": 80, "y": 16 },
  "browser": { "emoji": "🌐", "name": "웹 브라우저", "x": 96, "y": 16 },
  "rocket": { "emoji": "🚀", "name": "로켓 배포", "x": 112, "y": 16 },
  "sleep": { "emoji": "💤", "name": "수면 대기", "x": 0, "y": 32 },
  "hourglass": { "emoji": "⏳", "name": "모래시계", "x": 16, "y": 32 },
  "check": { "emoji": "✅", "name": "체크 성공", "x": 32, "y": 32 },
  "cross": { "emoji": "❌", "name": "엑스 에러", "x": 48, "y": 32 },
  "doc": { "emoji": "📄", "name": "문서 파일", "x": 64, "y": 32 },
  "pencil": { "emoji": "✏️", "name": "연필 편집", "x": 80, "y": 32 },
  "keyboard": { "emoji": "⌨️", "name": "키보드", "x": 96, "y": 32 },
  "team": { "emoji": "👥", "name": "팀 협업", "x": 112, "y": 32 },
  "thought": { "emoji": "💭", "name": "생각 말풍선", "x": 0, "y": 48 },
  "lock": { "emoji": "🔒", "name": "자물쇠 보안", "x": 16, "y": 48 },
  "party": { "emoji": "🎉", "name": "폭죽 축하", "x": 32, "y": 48 },
  "paw": { "emoji": "🐾", "name": "고양이 발바닥", "x": 48, "y": 48 },
  "fish": { "emoji": "🐟", "name": "생선 물고기", "x": 64, "y": 48 },
  "crown": { "emoji": "👑", "name": "황금 왕관", "x": 80, "y": 48 },
  "star": { "emoji": "🌟", "name": "황금 5각별", "x": 96, "y": 48 },
  "lightning": { "emoji": "⚡", "name": "번개 에너지", "x": 112, "y": 48 },
  "sofa": { "emoji": "🛋️", "name": "레더 소파", "x": 0, "y": 64 },
  "box": { "emoji": "📦", "name": "택배 상자", "x": 16, "y": 64 },
  "heart": { "emoji": "💕", "name": "듀얼 하트", "x": 32, "y": 64 },
  "bowl": { "emoji": "🥣", "name": "사료 밥그릇", "x": 48, "y": 64 },
  "litter": { "emoji": "🚽", "name": "고양이 화장실", "x": 64, "y": 64 },
  "plant": { "emoji": "🪴", "name": "몬스테라 화분", "x": 80, "y": 64 },
  "books": { "emoji": "📚", "name": "양장본 책", "x": 96, "y": 64 },
  "joystick": { "emoji": "🕹️", "name": "조이스틱", "x": 112, "y": 64 },
  "radio": { "emoji": "📻", "name": "원목 라디오", "x": 0, "y": 80 },
  "soda": { "emoji": "🥤", "name": "탄산음료 캔", "x": 16, "y": 80 },
  "donut": { "emoji": "🍩", "name": "딸기 도넛", "x": 32, "y": 80 },
  "pizza": { "emoji": "🍕", "name": "피자 슬라이스", "x": 48, "y": 80 }
};

const EMOJI_TO_PIXEL_ID = {
  '🛑': 'stop',
  '✋': 'hand',
  '⚙️': 'gear', '⚙': 'gear',
  '🔍': 'search',
  '☕': 'coffee', '☕️': 'coffee',
  '🌙': 'moon',
  '📊': 'chart',
  '🧹': 'broom',
  '🪙': 'coin',
  '🏆': 'trophy',
  '⚠️': 'caution', '⚠': 'caution',
  '💬': 'chat',
  '💻': 'laptop', '🖥️': 'laptop', '🖥': 'laptop', '🪟': 'laptop',
  '💡': 'bulb',
  '🌐': 'browser',
  '🚀': 'rocket',
  '💤': 'sleep',
  '⏳': 'hourglass',
  '✅': 'check',
  '❌': 'cross',
  '📄': 'doc',
  '✏️': 'pencil', '✏': 'pencil',
  '⌨️': 'keyboard', '⌨': 'keyboard',
  '👥': 'team',
  '💭': 'thought',
  '🔒': 'lock',
  '🎉': 'party',
  '🐾': 'paw', '🐱': 'paw', '🐈': 'paw',
  '🐟': 'fish',
  '👑': 'crown',
  '🌟': 'star', '⭐': 'star',
  '⚡': 'lightning', '⚡️': 'lightning',
  '🛋️': 'sofa', '🛋': 'sofa',
  '📦': 'box',
  '💕': 'heart', '❤️': 'heart', '💖': 'heart',
  '🥣': 'bowl',
  '🚽': 'litter',
  '🪴': 'plant',
  '📚': 'books', '📖': 'books',
  '🕹️': 'joystick', '🕹': 'joystick',
  '📻': 'radio',
  '🥤': 'soda',
  '🍩': 'donut',
  '🍕': 'pizza',
  '🚪': 'moon',
  '🔌': 'laptop',
  '🛠️': 'gear', '🛠': 'gear',
  '📋': 'doc'
};

const PIXEL_EMOJI_KEYS = Object.keys(EMOJI_TO_PIXEL_ID).sort((a, b) => b.length - a.length);
const PIXEL_EMOJI_REGEX = new RegExp('(' + PIXEL_EMOJI_KEYS.map(k => k.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|') + ')', 'g');

function matchPixelIcon(str) {
  if (!str) return null;
  const id = EMOJI_TO_PIXEL_ID[str];
  return id ? PIXEL_SPRITES_ATLAS[id] : null;
}

function createPixelIcon(idOrEmoji) {
  if (!idOrEmoji) return null;
  const id = EMOJI_TO_PIXEL_ID[idOrEmoji] || (PIXEL_SPRITES_ATLAS[idOrEmoji] ? idOrEmoji : null);
  if (!id) return null;
  const span = document.createElement('span');
  span.className = `px-icon px-${id}`;
  return span;
}



function setPixelContent(parent, str) {
  if (!parent) return;
  if (typeof str !== 'string') {
    parent.textContent = str !== undefined && str !== null ? String(str) : '';
    return;
  }
  if (typeof iconStyle !== 'undefined' && iconStyle === 'emoji') {
    parent.textContent = str;
    return;
  }
  const parts = str.split(PIXEL_EMOJI_REGEX);
  let hasIcon = false;
  for (const part of parts) {
    if (part && EMOJI_TO_PIXEL_ID[part]) {
      hasIcon = true;
      break;
    }
  }
  if (!hasIcon) {
    parent.textContent = str;
    return;
  }
  parent.replaceChildren();
  for (const part of parts) {
    if (!part) continue;
    const iconId = EMOJI_TO_PIXEL_ID[part];
    if (iconId) {
      const span = document.createElement('span');
      span.className = `px-icon px-${iconId}`;
      parent.appendChild(span);
    } else {
      parent.appendChild(document.createTextNode(part));
    }
  }
}


let data = { now: Date.now(), sessions: [] };
let skew = 0;                                   // 앱 시계와 화면 시계 차이(같은 PC라 보통 0)
const now = () => Date.now() + skew;

// 견본 화면은 실제 화면과 같은 저장소(같은 주소)를 쓰므로 이름표를 따로 붙인다.
// 그렇지 않으면 견본에서 바꾼 설정이 실제 화면에 남고, 실제로 체크한 세션 ID 때문에 견본이 빈 사무실로 보인다.
// 휴대폰 보기도 따로(휴대폰에서 고른 보일 인원 등은 그 휴대폰에만).
const STORE_PREFIX = REMOTE ? 'co.m.' : DEMO ? 'co.demo.' : 'co.';
const store = {
  get(key, def) {
    try { const v = localStorage.getItem(STORE_PREFIX + key); return v === null ? def : JSON.parse(v); }
    catch { return def; }
  },
  set(key, v) { try { localStorage.setItem(STORE_PREFIX + key, JSON.stringify(v)); } catch { /* 저장 못 해도 동작엔 지장 없음 */ } },
};

// 🎨 아이콘 표시 방식 ('pixel': 44종 픽셀 아트 스프라이트 / 'emoji': 시스템 폰트 이모지)
let iconStyle = store.get('iconStyle', 'pixel');
if (iconStyle !== 'pixel' && iconStyle !== 'emoji') iconStyle = 'pixel';
const getIconStyle = () => iconStyle;

function applyIconStyle() {
  document.body.classList.toggle('icon-style-emoji', iconStyle === 'emoji');
  document.body.classList.toggle('icon-style-pixel', iconStyle === 'pixel');

  const isPixel = iconStyle === 'pixel';

  // 1. HUD Buttons
  const btnSearch = $('btnSearch');
  if (btnSearch) {
    if (isPixel) btnSearch.innerHTML = '<span class="px-icon px-search"></span>';
    else btnSearch.textContent = '🔍';
  }

  const btnPet = $('btnPet');
  if (btnPet) {
    if (isPixel) btnPet.innerHTML = '<span class="px-icon px-laptop"></span>';
    else btnPet.textContent = '💻';
  }

  const btnCoins = $('btnCoins');
  if (btnCoins) {
    const curVal = $('hudCoins')?.textContent || '0';
    if (isPixel) {
      btnCoins.innerHTML = `<span class="px-icon px-coin"></span> <span id="hudCoins">${curVal}</span>`;
    } else {
      btnCoins.innerHTML = `🪙 <span id="hudCoins">${curVal}</span>`;
    }
  }

  const btnSettings = $('btnSettings');
  if (btnSettings) {
    if (isPixel) btnSettings.innerHTML = '<span class="px-icon px-gear"></span>';
    else btnSettings.textContent = '⚙️';
  }

  // More menu items
  const btnWidget = $('btnWidget');
  if (btnWidget) {
    const iconEl = btnWidget.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-doc"></span>' : '📋';
  }
  const btnToday = $('btnToday');
  if (btnToday) {
    const iconEl = btnToday.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-chart"></span>' : '📊';
  }
  const btnAchieve = $('btnAchieve');
  if (btnAchieve) {
    const iconEl = btnAchieve.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-trophy"></span>' : '🏆';
  }
  const btnAway = $('btnAway');
  if (btnAway) {
    const iconEl = btnAway.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-moon"></span>' : '🌙';
  }
  const btnNightShift = $('btnNightShift');
  if (btnNightShift) {
    const iconEl = btnNightShift.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-moon"></span>' : '🌙';
  }
  const btnShopQuick = $('btnShopQuick');
  if (btnShopQuick) {
    const iconEl = btnShopQuick.querySelector('.m-icon');
    if (iconEl) iconEl.innerHTML = isPixel ? '<span class="px-icon px-coin"></span>' : '🛋️';
  }

  const modeBtns = document.querySelectorAll('.btn-pet-mode');
  for (const b of modeBtns) {
    setPixelContent(b, '🔄');
  }

  // 2. Modal Headers
  const sTitle = $('sTitle');
  if (sTitle) {
    sTitle.innerHTML = isPixel
      ? '<span class="px-icon px-gear"></span> <span data-en="Settings">' + T('설정', 'Settings') + '</span>'
      : '⚙️ <span data-en="Settings">' + T('설정', 'Settings') + '</span>';
  }
  const acTitle = $('acTitle');
  if (acTitle) {
    acTitle.innerHTML = isPixel
      ? '<span class="px-icon px-trophy"></span> <span data-en="Achievements &amp; Hall of Fame">' + T('전사 업적 도감 & 명예의 전당', 'Achievements & Hall of Fame') + '</span>'
      : '🏆 <span data-en="Achievements &amp; Hall of Fame">' + T('전사 업적 도감 & 명예의 전당', 'Achievements & Hall of Fame') + '</span>';
  }
  const shopTitle = $('shopTitle');
  if (shopTitle) {
    shopTitle.innerHTML = isPixel
      ? '<span class="px-icon px-sofa"></span> <span data-en="Furniture &amp; Decor Shop">' + T('오피스 인테리어 & 가구 상점', 'Furniture & Decor Shop') + '</span>'
      : '🛋️ <span data-en="Furniture &amp; Decor Shop">' + T('오피스 인테리어 & 가구 상점', 'Furniture & Decor Shop') + '</span>';
  }
  const shopCoinBadge = document.querySelector('.shop-coin-badge');
  if (shopCoinBadge) {
    const sCurVal = $('shopCoinsTotal')?.textContent || '0';
    shopCoinBadge.innerHTML = isPixel
      ? `<span class="px-icon px-coin"></span> <span id="shopCoinsTotal">${sCurVal}</span> <span data-en="Coins">${T('코인', 'Coins')}</span>`
      : `🪙 <span id="shopCoinsTotal">${sCurVal}</span> <span data-en="Coins">${T('코인', 'Coins')}</span>`;
  }
  const nsTitle = $('nsTitle');
  if (nsTitle) {
    nsTitle.innerHTML = isPixel
      ? '<span class="px-icon px-moon"></span> <span data-en="Night Shift &amp; Morning Briefing">' + T('야간 당직 & 아침 브리핑', 'Night Shift & Morning Briefing') + '</span>'
      : '🌙 <span data-en="Night Shift &amp; Morning Briefing">' + T('야간 당직 & 아침 브리핑', 'Night Shift & Morning Briefing') + '</span>';
  }
  const nsStatusIcon = $('nsStatusIcon');
  if (nsStatusIcon) {
    nsStatusIcon.innerHTML = isPixel
      ? '<span class="px-icon px-icon-xl px-moon"></span>'
      : '🌙';
  }
}

function setIconStyle(v, fromSync = false) {
  if (v !== 'pixel' && v !== 'emoji') v = 'pixel';
  iconStyle = v;
  store.set('iconStyle', v);
  applyIconStyle();
  refreshHud();
  if (widgetOn()) renderWidget();
  renderPanel();
  if (typeof renderCleanOffice === 'function' && appMode === 'office') renderCleanOffice();
  if (!fromSync) {
    send({ cmd: 'icon-style', style: v });
  }
}

let showAway = store.get('showAway', true);

// 💼 화면 동작 모드 ('basic': 기본 픽셀 오피스 / 'office': 비즈니스 대시보드)
let appMode = (params.has('mode') && (params.get('mode') === 'office' || params.get('mode') === 'basic')) ? params.get('mode') : store.get('appMode', 'basic');
if (appMode !== 'basic' && appMode !== 'office') appMode = 'basic';

function getAppMode() {
  return appMode;
}

// 💼 화면 동작 모드 동기화 채널 (창 간 실시간 동기화)
const modeBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('co_app_mode') : null;
if (modeBroadcast) {
  modeBroadcast.onmessage = (e) => {
    if (e.data && e.data.mode && e.data.mode !== appMode) {
      setAppMode(e.data.mode, true);
    }
  };
}
window.addEventListener('storage', (e) => {
  if (e.key === STORE_PREFIX + 'appMode') {
    const newMode = store.get('appMode', 'basic');
    if (newMode !== appMode) {
      setAppMode(newMode, true);
    }
  }
});

// 📐 바탕화면 미니위젯 크기 ('large': 크게 · 기본 / 'medium': 보통 / 'small': 작게)
let widgetSize = store.get('widgetSize', 'large');
if (widgetSize !== 'large' && widgetSize !== 'medium' && widgetSize !== 'small') widgetSize = 'large';

function getWidgetSize() {
  return widgetSize;
}

const widgetSizeBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('co_widget_size') : null;
if (widgetSizeBroadcast) {
  widgetSizeBroadcast.onmessage = (e) => {
    if (e.data && e.data.size && e.data.size !== widgetSize) {
      setWidgetSize(e.data.size, true);
    }
  };
}
window.addEventListener('storage', (e) => {
  if (e.key === STORE_PREFIX + 'widgetSize') {
    const newSize = store.get('widgetSize', 'large');
    if (newSize !== widgetSize) {
      setWidgetSize(newSize, true);
    }
  }
});

function setWidgetSize(size, fromSync = false) {
  if (size !== 'large' && size !== 'medium' && size !== 'small') size = 'large';
  widgetSize = size;
  store.set('widgetSize', size);
  applyWidgetSize();
  if (!fromSync) {
    if (widgetSizeBroadcast) {
      try { widgetSizeBroadcast.postMessage({ size }); } catch { /* ignore */ }
    }
    send({ cmd: 'widget-size-mode', size });
  }
  if (typeof refreshSettings === 'function') refreshSettings();
  if (typeof renderPet === 'function') renderPet();
}

// 📺 레트로 CRT 스캔라인 오버레이
function getScanlineEnabled() {
  return store.get('scanline_enabled', false);
}

function getScanlineStyle() {
  const s = store.get('scanline_style', 'soft');
  return ['soft', 'arcade', 'phosphor', 'heavy'].includes(s) ? s : 'soft';
}

function applyScanline() {
  const enabled = getScanlineEnabled() && getAppMode() !== 'office' && !SETTINGS_WINDOW;
  const style = getScanlineStyle();
  document.body.classList.toggle('scanline-on', !!enabled);
  document.body.classList.remove('scanline-soft', 'scanline-arcade', 'scanline-phosphor', 'scanline-heavy');
  if (enabled) {
    document.body.classList.add(`scanline-${style}`);
  }
}

const scanlineBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('co_scanline') : null;
if (scanlineBroadcast) {
  scanlineBroadcast.onmessage = (e) => {
    if (e.data && typeof e.data.enabled !== 'undefined') {
      store.set('scanline_enabled', !!e.data.enabled);
      if (e.data.style) store.set('scanline_style', e.data.style);
      applyScanline();
      if (typeof refreshSettings === 'function') refreshSettings();
    }
  };
}
window.addEventListener('storage', (e) => {
  if (e.key === STORE_PREFIX + 'scanline_enabled' || e.key === STORE_PREFIX + 'scanline_style') {
    applyScanline();
    if (typeof refreshSettings === 'function') refreshSettings();
  }
});

function setScanline(enabled, style, fromSync = false) {
  store.set('scanline_enabled', !!enabled);
  if (style) store.set('scanline_style', style);
  applyScanline();
  const st = style || getScanlineStyle();
  if (!fromSync) {
    if (scanlineBroadcast) {
      try { scanlineBroadcast.postMessage({ enabled: !!enabled, style: st }); } catch { /* ignore */ }
    }
    send({ cmd: 'scanline-setting', enabled: !!enabled, style: st });
  }
  if (typeof refreshSettings === 'function') refreshSettings();
}

function applyWidgetSize() {
  document.body.classList.toggle('widget-size-large', widgetSize === 'large');
  document.body.classList.toggle('widget-size-medium', widgetSize === 'medium');
  document.body.classList.toggle('widget-size-small', widgetSize === 'small');
  if (typeof petEl !== 'undefined' && petEl) {
    petEl.classList.toggle('size-large', widgetSize === 'large');
    petEl.classList.toggle('size-medium', widgetSize === 'medium');
    petEl.classList.toggle('size-small', widgetSize === 'small');
  }
}

function setAppMode(mode, fromSync = false) {
  if (mode !== 'basic' && mode !== 'office') mode = 'basic';
  const prevMode = appMode;
  if (mode === prevMode && !fromSync) return;
  appMode = mode;
  store.set('appMode', mode);
  applyAppMode();
  if (appMode === 'office') {
    if (typeof petMode !== 'undefined' && petMode === 'shimeji') {
      petMode = 'normal';
      store.set('petMode', 'normal');
    }
  }
  if (!fromSync) {
    if (modeBroadcast) {
      try { modeBroadcast.postMessage({ mode }); } catch { /* ignore */ }
    }
    send({ cmd: 'app-mode', mode, prevMode });
  }
  if (typeof refreshHud === 'function') refreshHud();
  if (typeof refreshSettings === 'function') refreshSettings();
  if (typeof renderCleanOffice === 'function') renderCleanOffice();
  if (typeof renderPet === 'function') renderPet();
  if (typeof redraw === 'function') redraw(true);
  if (WIDGET_WINDOW && typeof syncPetHeight === 'function') syncPetHeight();
}

function applyAppMode() {
  const isOffice = appMode === 'office';
  document.body.classList.toggle('mode-office', isOffice);
  applyScanline();
  document.body.classList.toggle('mode-basic', !isOffice);
  const cleanView = $('officeCleanView');
  const canvas = $('office');
  const isWidgetList = typeof widgetOn === 'function' && widgetOn();
  if (cleanView) {
    const shouldHide = !isOffice || WIDGET_WINDOW || isWidgetList;
    cleanView.hidden = shouldHide;
    if (shouldHide) cleanView.style.display = 'none';
    else cleanView.style.removeProperty('display');
  }
  if (canvas) canvas.hidden = isOffice || WIDGET_WINDOW || isWidgetList;
  if (isOffice) {
    if (typeof petMode !== 'undefined' && petMode === 'shimeji') {
      petMode = 'normal';
      store.set('petMode', 'normal');
    }
    const petElObj = typeof petEl !== 'undefined' ? petEl : $('pet');
    if (petElObj && petMode !== 'island') petElObj.classList.remove('nobg', 'compact');
    if (WIDGET_WINDOW) {
      send({ cmd: 'pet-backdrop', noBg: petMode === 'island' });
    }
    if (!WIDGET_WINDOW && typeof renderCleanOffice === 'function') renderCleanOffice();
    if (typeof renderPet === 'function') renderPet();
  } else {
    if (WIDGET_WINDOW) send({ cmd: 'pet-backdrop', noBg: petNoBgOn() });
    if (typeof renderPet === 'function') renderPet();
  }
}

function initModeSelectModal() {
  const modal = $('modeSelectModal');
  if (!modal) return;

  const mainCards = modal.querySelectorAll('.main-mode-card');
  const subCards = modal.querySelectorAll('.sub-mode-card');
  const applyBtn = $('msApplyBtn');
  const closeBtn = $('msClose');

  let chosenMain = store.get('appMode', 'basic') || 'basic';
  let chosenSub = 'widget';
  if (store.get('petOn', true) === false) {
    chosenSub = 'none';
  } else {
    const pm = store.get('petMode', 'normal');
    if (pm === 'island') chosenSub = 'minibar';
    else if (pm === 'shimeji' || pm === 'walk') chosenSub = 'walk';
    else chosenSub = 'widget';
  }

  function syncSelection() {
    mainCards.forEach((c) => {
      const isSel = c.dataset.mode === chosenMain;
      c.classList.toggle('selected', isSel);
      const r = c.querySelector('input[type="radio"]');
      if (r) r.checked = isSel;
    });

    subCards.forEach((c) => {
      const isSel = c.dataset.sub === chosenSub;
      c.classList.toggle('selected', isSel);
      const r = c.querySelector('input[type="radio"]');
      if (r) r.checked = isSel;
      if (chosenMain === 'office' && c.dataset.sub === 'walk') {
        c.classList.add('disabled-for-office');
      } else {
        c.classList.remove('disabled-for-office');
      }
    });
  }

  mainCards.forEach((card) => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      chosenMain = card.dataset.mode;
      if (chosenMain === 'office' && chosenSub === 'walk') {
        chosenSub = 'widget';
      }
      syncSelection();
    });
  });

  subCards.forEach((card) => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      if (chosenMain === 'office' && card.dataset.sub === 'walk') {
        chosenMain = 'basic';
      }
      chosenSub = card.dataset.sub;
      syncSelection();
    });
  });

  const applyChoices = () => {
    store.set('appModeChosen', true);
    setAppMode(chosenMain);

    if (chosenSub === 'none') {
      store.set('petOn', false);
      send({ cmd: 'pet', value: false });
    } else {
      store.set('petOn', true);
      send({ cmd: 'pet', value: true });
      const targetMode = chosenSub === 'minibar' ? 'island' : (chosenSub === 'walk' ? 'walk' : 'normal');
      store.set('petMode', targetMode === 'walk' ? 'shimeji' : targetMode);
      send({ cmd: 'pet-mode', mode: targetMode });
    }

    const chk = $('msAutoStart');
    const autoStartOn = chk ? chk.checked : true;
    setAppSetting('autoStart', autoStartOn);

    modal.hidden = true;
  };

  if (applyBtn) applyBtn.addEventListener('click', applyChoices);
  if (closeBtn) closeBtn.addEventListener('click', applyChoices);

  syncSelection();
}

function checkFirstLaunchMode() {
  if (SETTINGS_WINDOW || WIDGET_WINDOW || REMOTE || params.has('mode')) return;
  const chosen = store.get('appModeChosen', false);
  if (!chosen) {
    const modal = $('modeSelectModal');
    if (modal) {
      modal.hidden = false;
      const chk = $('msAutoStart');
      if (chk) chk.checked = appSettings ? appSettings.autoStart !== false : true;
    }
  }
}
// 팀(같은 저장소, 아니면 작업 폴더) 표시: {팀: {name, color(RUGS 번호)}} · 팀 순서 · 직원 자리 순서(세션 ID). 휴대폰은 PC가 보낸 것을 쓴다(remoteShare)
const teamPrefs = store.get('teams', {}) || {};
let teamOrder = store.get('teamOrder', []) || [];
let seatOrder = store.get('seatOrder', []) || [];
let teamRev = 0;   // 바뀌면 배치를 다시 한다
let waitOnly = store.get('waitOnly', false);   // ✋ 기다리는 직원만 보기
let layoutKey = '';
let zoom = Math.max(-2, Math.min(2, Math.round(Number(store.get('zoom', 0)) || 0)));   // 사무실 크기: 화면에 맞춘 배율에서 몇 단계 작게(−)·크게(+)

// 🔍 사무실 크기(배율) 동기화 채널 (설정 창과 메인 창 실시간 연동)
const zoomBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('co_zoom') : null;
if (zoomBroadcast) {
  zoomBroadcast.onmessage = (e) => {
    if (e.data && typeof e.data.zoom === 'number' && e.data.zoom !== zoom) {
      setOfficeZoom(e.data.zoom, true);
    }
  };
}
window.addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith(STORE_PREFIX)) return;
  const k = e.key.slice(STORE_PREFIX.length);
  if (k === 'zoom') {
    const newZ = Math.max(-2, Math.min(2, Math.round(Number(store.get('zoom', 0)) || 0)));
    if (newZ !== zoom) setOfficeZoom(newZ, true);
  } else if (k === 'iconStyle') {
    const nv = store.get('iconStyle', 'pixel');
    if (nv !== iconStyle) setIconStyle(nv, true);
  } else if (k === 'showAway') {
    showAway = !!store.get('showAway', true);
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof renderPet === 'function' && petOn()) renderPet();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'waitOnly') {
    waitOnly = !!store.get('waitOnly', false);
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof renderPet === 'function' && petOn()) renderPet();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'maxShown') {
    maxShown = Math.min(SHOWN_MAX, Math.max(SHOWN_MIN, Number(store.get('maxShown', 8)) || 8));
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'pickMode') {
    pickMode = store.get('pickMode', 'recent') === 'manual' ? 'manual' : 'recent';
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'picked') {
    pickedIds.clear();
    for (const id of (store.get('picked', []) || [])) pickedIds.add(id);
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'officeName') {
    officeName = String(store.get('officeName', '') || '').trim();
    document.title = officeTitle();
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'teams') {
    const next = store.get('teams', {}) || {};
    for (const key of Object.keys(teamPrefs)) delete teamPrefs[key];
    Object.assign(teamPrefs, next);
    teamRev++;
    layoutKey = '';
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof renderPanel === 'function') renderPanel();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'teamOrder') {
    teamOrder = store.get('teamOrder', []) || [];
    teamRev++;
    layoutKey = '';
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'seatOrder') {
    seatOrder = store.get('seatOrder', []) || [];
    teamRev++;
    layoutKey = '';
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'windowHours') {
    let wh = Number(store.get('windowHours', 12));
    if (!WINDOW_CHOICES.some(([h]) => h === wh)) wh = 12;
    windowHours = wh;
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'pinned') {
    pinned = !!store.get('pinned', false);
    if (typeof refreshHud === 'function') refreshHud();
    if (typeof refreshSettings === 'function') refreshSettings();
  } else if (k === 'lofiLayers' && typeof lofiBgmState !== 'undefined') {
    const layers = store.get('lofiLayers', null);
    if (layers && typeof layers === 'object') {
      Object.assign(lofiBgmState.layers, layers);
      if (typeof updateLofiUiDisplay === 'function') updateLofiUiDisplay();
    }
  } else if (k === 'lofiActiveTracks' && typeof lofiBgmState !== 'undefined') {
    const tr = store.get('lofiActiveTracks', null);
    if (Array.isArray(tr) && tr.length > 0) {
      lofiBgmState.activeTracks = tr;
      if (typeof updateLofiUiDisplay === 'function') updateLofiUiDisplay();
    }
  } else if (k === 'ytActiveTracks' && typeof lofiBgmState !== 'undefined') {
    const yt = store.get('ytActiveTracks', null);
    if (Array.isArray(yt) && yt.length > 0) {
      lofiBgmState.activeYtTracks = yt;
      if (typeof updateLofiUiDisplay === 'function') updateLofiUiDisplay();
    }
  }
});

function setOfficeZoom(v, fromSync = false) {
  const z = Math.max(-2, Math.min(2, Math.round(Number(v) || 0)));
  zoom = z;
  store.set('zoom', z);
  layoutKey = '';
  if (!fromSync) {
    if (zoomBroadcast) {
      try { zoomBroadcast.postMessage({ zoom: z }); } catch (_) {}
    }
    send({ cmd: 'zoom-setting', zoom: z });
  }
  if (typeof refreshSettings === 'function') {
    refreshSettings();
  }
}
let pinned = store.get('pinned', false);

// 직원 표시: 최대 인원(maxShown)과 고르는 방식(pickMode: recent=최근 사용순 / manual=직접 고르기, pickedIds=체크한 세션)
const SHOWN_MIN = 1, SHOWN_MAX = 30;
let maxShown = Math.min(SHOWN_MAX, Math.max(SHOWN_MIN, Number(store.get('maxShown', 8)) || 8));
let pickMode = store.get('pickMode', 'recent') === 'manual' ? 'manual' : 'recent';
const pickedIds = new Set(store.get('picked', []));

// 표시 기간(시간): 마지막 대화가 이 안에 있는 세션만 앱(C#)이 보내 준다. 값은 화면이 저장하고 시작할 때마다 앱에 알린다
const WINDOW_CHOICES = [[12, T('12시간', '12 hours')], [24, T('24시간', '24 hours')], [72, T('3일', '3 days')], [168, T('7일', '7 days')]];
let windowHours = Number(store.get('windowHours', 12));
if (!WINDOW_CHOICES.some(([h]) => h === windowHours)) windowHours = 12;
const windowLabel = () => WINDOW_CHOICES.find(([h]) => h === windowHours)[1];

// 사무실 이름(간판·창 제목). 비워 두면 기본 이름
const DEFAULT_OFFICE = 'Claude Office';
let officeName = String(store.get('officeName', '') || '').trim();
const officeTitle = () => officeName || DEFAULT_OFFICE;
const officeSign = () => officeName || 'CLAUDE OFFICE';

// 세션별 별명·메모 — { [세션 ID]: { nick, memo, t } }
// 세션 ID(기록 파일 이름)가 키라 /rename 으로 세션명이 바뀌어도 그대로 남는다. 사무실에서 사라진 세션 것도 지우지 않는다(다시 나타나면 그대로).
const NOTES_MAX = 300;
const notes = store.get('notes', {}) || {};
let remoteShare = null;   // 휴대폰 보기: PC가 함께 올린 { office, notes } — 별명·메모·사무실 이름은 PC에서 정한 그대로
let remoteState = null;   // 자리 비움 원격 상태(PC 앱은 {type:"remote"}, 휴대폰은 요약의 remote) — 아래 "자리 비움 원격"
let remotePcVersion = '';   // 휴대폰 보기: PC 앱 버전(1.1.2 부터 요약에 실어 보낸다)
const noteOf = (id) => (REMOTE ? remoteShare?.notes?.[id] : notes[id]) || {};
/** 지시를 훅이 아니라 다른 길로 받는 외부 AI(앱이 mcp_ 번호를 준다). 데스크톱·VS Code 에서 연 Claude 는 entry 가 달라도 여느 세션이다. */
const isVirtualSession = (s) => !!s?.id?.startsWith('mcp_');
const displayName = (s) => noteOf(s.id).nick || s.name;

// ── 결재 대기: 일을 마쳤는데(s.done) 아직 열어 보지 않은 직원. 상세 창을 열거나 결재함에서 [확인]하면 풀리고, 새 지시를 받으면 앱이 done 을 비운다 ──
// 이 기능을 처음 켠 시각(reviewFrom) 전에 끝난 일은 세지 않는다(업데이트하자마자 옛일이 한꺼번에 쌓이지 않게).
const SEEN_MAX = 300;
const seen = store.get('seen', {}) || {};
let reviewFrom = store.get('reviewFrom', 0);
if (!reviewFrom && !REMOTE && !DEMO) { reviewFrom = Date.now(); store.set('reviewFrom', reviewFrom); }
const seenAt = (id) => Math.max(seen[id] || 0, REMOTE ? remoteShare?.seen?.[id] || 0 : 0, REMOTE ? remoteShare?.reviewFrom ?? Infinity : reviewFrom);
const needsReview = (s) => !WIDGET_WINDOW && !!s.done && (s.act === 'idle' || s.act === 'sleeping' || s.act === 'away') && s.done > seenAt(s.id);

function markSeen(...list) {
  let changed = false;
  for (const s of list) if (s && needsReview(s)) { seen[s.id] = s.done; changed = true; }
  if (!changed) return;
  const ids = Object.keys(seen);
  if (ids.length > SEEN_MAX) ids.sort((a, b) => seen[a] - seen[b]).slice(0, ids.length - SEEN_MAX).forEach((k) => delete seen[k]);
  store.set('seen', seen);
  shareToApp();   // PC 에서 확인한 것은 휴대폰에서도 풀린다(휴대폰에서 확인한 것은 그 휴대폰에서만)
  refreshHud();
  renderInbox();
  if (appMode === 'office') renderCleanOffice();
}

/** 지금 손이 바쁜지. 답을 마치고 뒤의 일만 기다리는 중(back)이면 지시를 바로 받을 수 있고 멈출 것도 없다. */
const handsBusy = (s) => !!actOf(s).busy && !s.back;

/** 이름표·카드에 쓸 표시: 빨강 = 지금 답을 기다림, 노랑 = 결재 대기. */
const markOf = (s) => (isWaiting(s) ? 'wait' : needsReview(s) ? 'review' : null);
const REVIEW_LABEL = T('결재 대기', 'To review'), ASK_LABEL = T('물어봤어요', 'Has a question');
/** 물어본 말에서 묻는 문장만(좁은 말풍선에 앞 설명이 먼저 나와 물음이 잘리지 않게). */
const askShort = (s) => { const p = s.ask.split(/(?<=[.!?？。])\s+/); return p.filter((x) => /[?？]["”'’)\]]*$/.test(x)).pop() || p.pop(); };
const reviewLabel = (s) => (s.ask ? ASK_LABEL : REVIEW_LABEL);   // s.ask: 물어보며 답을 마쳤으면 그 문장

/** 진행 단계: 할 일 목록을 쓰면 그 완료 수, 아니면 1 파악 → 2 작업 → 3 보고. 쉬는 직원은 null. */
function progressOf(s) {
  if (!(actOf(s).busy || markOf(s))) return null;
  const todos = s.todos || [];
  if (todos.length && !todos.every((x) => x.status === 'completed')) {
    const done = todos.filter((x) => x.status === 'completed').length;
    return { done, total: todos.length, text: `${done}/${todos.length} ` + T('할 일', 'to-dos') };
  }
  if (!s.stage) return null;
  return { done: s.stage, total: 3, text: `${s.stage}/3 ` + [T('파악', 'Study'), T('작업', 'Work'), T('보고', 'Report')][s.stage - 1] };
}

// ── ⭐ 자주 쓰는 지시: PC 에서 저장하고 휴대폰은 그대로 받아 쓴다. 저장한 적이 없으면(null) 기본 문구 ──
const QUICK_MAX = 12, QUICK_LEN = 300;
const QUICK_DEFAULT = [T('계속 진행해줘', 'Please continue'), T('지금까지 한 일을 요약해줘', 'Summarize what you have done so far'), T('변경한 내용을 점검해줘', 'Review the changes you made')];
const cleanQuick = (l) => (Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, QUICK_LEN)).slice(0, QUICK_MAX) : null);
const quickList = () => cleanQuick(REMOTE ? remoteShare?.quick : store.get('quick', null)) || QUICK_DEFAULT;
function saveQuick(list) { store.set('quick', list); shareToApp(); }

// 요즘 자주 친 지시: 앱이 대화 기록에서 찾아 준다(3번 이상 친 짧은 말). 저장한 것과 ✕ 로 감춘 것은 뺀다
const HABITS_SHOW = 5;
const sameSay = (x) => x.replace(/\s+/g, '').replace(/[.!~?]+$/, '').toLowerCase();
function habitList() {
  if (REMOTE) return cleanQuick(remoteShare?.habits) || [];
  const skip = new Set([...quickList(), ...store.get('habitHide', [])].map(sameSay));
  return (cleanQuick(data.habits) || []).filter((x) => !skip.has(sameSay(x))).slice(0, HABITS_SHOW);
}
function hideHabit(text) { store.set('habitHide', [...store.get('habitHide', []), text].slice(-100)); shareToApp(); }
let habitSig = '';
/** 찾은 것이 바뀌면 휴대폰에도 가게 넘긴다. */
function noteHabits() {
  const sig = REMOTE || DEMO || WIDGET_WINDOW || SETTINGS_WINDOW || !data.habits ? '' : habitList().join('\n');
  if (sig && sig !== habitSig) { habitSig = sig; shareToApp(); }
}

/** 사무실 이름·별명·메모·가구·코인·고양이 상태를 앱에 넘긴다 — 휴대폰 보기를 켰으면 요약과 함께 암호화해 올라간다. */
const shareToApp = () => {
  if (REMOTE) return;
  const f = typeof getOwnedFurniture === 'function' ? getOwnedFurniture() : [];
  const df = typeof getDisabledFurniture === 'function' ? getDisabledFurniture() : [];
  const c = typeof getCoins === 'function' ? getCoins() : 200;
  const cat = typeof officeCatState !== 'undefined' ? officeCatState : null;
  send({
    cmd: 'share',
    data: {
      office: officeName,
      notes,
      teams: { prefs: teamPrefs, order: teamOrder, seats: seatOrder },
      furniture: f,
      disabledFurniture: df,
      coins: c,
      cat: cat,
      seen: store.get('seen', {}),   // 다른 창(설정)이 보낼 때도 최신 것이 가게 저장소에서 읽는다
      reviewFrom: store.get('reviewFrom', 0),
      quick: store.get('quick', null),
      habits: habitList(),
      daily: store.get('dailyQuestsData', null),   // 휴대폰은 PC 의 오늘 미션을 보여 주기만 한다
    }
  });
};

function setNote(id, patch) {
  const n = { ...noteOf(id), ...patch, t: Date.now() };
  if (!n.nick) delete n.nick;
  if (!n.memo || !n.memo.trim()) delete n.memo;
  if (!Number.isInteger(n.look) || n.look <= 0) delete n.look;
  if (!Number.isInteger(n.deco) || n.deco < 0 || n.deco > 3) delete n.deco;
  if (n.gender !== 'm' && n.gender !== 'f') delete n.gender;
  if (n.nick || n.memo || n.look || n.deco !== undefined || n.gender) notes[id] = n;
  else delete notes[id];
  lookCache.clear();
  const ids = Object.keys(notes);
  if (ids.length > NOTES_MAX)   // 오래 안 고친 것부터 정리(끝없이 쌓이지 않게)
    ids.sort((a, b) => notes[a].t - notes[b].t).slice(0, ids.length - NOTES_MAX).forEach((k) => delete notes[k]);
  store.set('notes', notes);
  shareToApp();
}

/**
 * 앱이 파일(데이터 폴더 share.json)에 남겨 둔 사본과 합친다 — 이 화면에 없거나 사본 쪽을 더 나중에 고친 별명·메모는 사본 것으로
 * (화면 저장소가 지워져도 되살아난다). 합친 결과를 다시 앱에 보내 사본도 맞춘다.
 */
function onSavedShare(saved) {
  if (saved && typeof saved === 'object') {
    for (const [id, n] of Object.entries(saved.notes || {})) {
      if (!n || typeof n !== 'object' || (notes[id] && (notes[id].t || 0) >= (n.t || 0))) continue;
      const nick = typeof n.nick === 'string' ? n.nick.slice(0, 30) : '';
      const memo = typeof n.memo === 'string' ? n.memo.slice(0, 2000) : '';
      const look = Number.isInteger(n.look) && n.look > 0 ? n.look : 0;
      const deco = Number.isInteger(n.deco) && n.deco >= 0 && n.deco <= 3 ? n.deco : undefined;
      const gender = (n.gender === 'm' || n.gender === 'f') ? n.gender : undefined;
      if (nick || memo || look || deco !== undefined || gender) {
        notes[id] = { ...(nick && { nick }), ...(memo && { memo }), ...(look && { look }), ...(deco !== undefined && { deco }), ...(gender && { gender }), t: Number(n.t) || Date.now() };
      } else if (notes[id]) delete notes[id];   // 휴대폰에서 둘 다 지운 것(빈 기록 {t})
    }
    lookCache.clear();
    store.set('notes', notes);
    const t = saved.teams;   // 팀 이름·색·순서: 이 화면에 아무것도 없을 때만 사본 것으로
    if (t && typeof t === 'object' && !Object.keys(teamPrefs).length && !teamOrder.length && !seatOrder.length) {
      if (t.prefs && typeof t.prefs === 'object') Object.assign(teamPrefs, t.prefs);
      if (Array.isArray(t.order)) teamOrder = t.order.filter((x) => typeof x === 'string');
      if (Array.isArray(t.seats)) seatOrder = t.seats.filter((x) => typeof x === 'string');
      store.set('teams', teamPrefs); store.set('teamOrder', teamOrder); store.set('seatOrder', seatOrder);
      teamRev++; layoutKey = '';
    }
    if (cleanQuick(saved.quick) && store.get('quick', null) === null) store.set('quick', cleanQuick(saved.quick));
    if (!officeName && typeof saved.office === 'string' && saved.office.trim()) setOfficeName(saved.office.slice(0, 30));
    if (Array.isArray(saved.furniture) && saved.furniture.length > 0) {
      const local = typeof getOwnedFurniture === 'function' ? getOwnedFurniture() : [];
      const merged = Array.from(new Set([...local, ...saved.furniture]));
      localStorage.setItem(FURNITURE_KEY, JSON.stringify(merged));
    }
    if (Array.isArray(saved.disabledFurniture)) {
      const disabledKey = STORE_PREFIX + 'disabled_furniture';
      localStorage.setItem(disabledKey, JSON.stringify([...new Set(saved.disabledFurniture)]));
    }
    if (saved.cat && typeof saved.cat === 'object') {
      officeCatState = Object.assign(officeCatState, saved.cat);
      if (!Array.isArray(officeCatState.disabledCats)) officeCatState.disabledCats = [];
      if (!officeCatState.adoptDates || typeof officeCatState.adoptDates !== 'object') officeCatState.adoptDates = {};
      if (!officeCatState.growthBonus || typeof officeCatState.growthBonus !== 'object') officeCatState.growthBonus = {};
      saveOfficeCatState();
    }
    if (typeof saved.coins === 'number' && saved.coins > (typeof getCoins === 'function' ? getCoins() : 0)) {
      localStorage.setItem(COIN_KEY, String(saved.coins));
      updateCoinDisplay();
    }
  }
  lookCache.clear();
  if (selectedId) { noteFor = null; renderPanel(); }
  refreshSettings();
  if (WIDGET_WINDOW || petOn()) renderPet();
  if (appMode === 'office') renderCleanOffice();
}

/** 설정 초기화(앱이 확인을 받은 뒤): 화면 설정을 지우고 다시 읽는다. 별명·메모·사무실 이름·팀 이름·순서(사람이 쓴 것)와 모은 코인·업적·오늘 받은 기록은 남긴다(기록을 지우면 같은 코인을 또 받는다). */
function resetScreenSettings() {
  const keep = new Set(['notes', 'officeName', 'teams', 'teamOrder', 'seatOrder', 'coins', 'quests', 'achSettled', 'userStreak', 'dailyQuestsData'].map((k) => STORE_PREFIX + k));
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(STORE_PREFIX) && !keep.has(k)) localStorage.removeItem(k);
  } catch { /* 저장소를 못 쓰면 그대로 */ }
  location.reload();
}

// ─────────────────────────── 레트로 8비트 효과음 (Web Audio) ───────────────────────────
let retroAudioCtx = null;
let lastSoundTime = 0;

function getRetroAudioCtx() {
  try {
    if (!retroAudioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) retroAudioCtx = new AC();
    }
    if (retroAudioCtx && retroAudioCtx.state !== 'running') {
      try {
        const silentBuf = retroAudioCtx.createBuffer(1, 1, 22050);
        const silentSrc = retroAudioCtx.createBufferSource();
        silentSrc.buffer = silentBuf;
        silentSrc.connect(retroAudioCtx.destination);
        silentSrc.start(0);
      } catch {}
      retroAudioCtx.resume().catch(() => {});
    }
    return retroAudioCtx;
  } catch {
    return null;
  }
}

function isQuietNow() {
  if (!appSettings?.quietEnabled) return false;
  const start = appSettings.quietStart ?? 22, end = appSettings.quietEnd ?? 8;
  if (start === end) return false;
  const h = new Date().getHours();
  return start < end ? (h >= start && h < end) : (h >= start || h < end);
}

function playRetroSound(kind, force = false) {
  if (!force) {
    if (appSettings && appSettings.notifySound === false) return;
    if (isQuietNow()) return;
    const now = Date.now();
    if (now - lastSoundTime < 1500) return;
    try {
      const lastShared = parseInt(localStorage.getItem('co.last_sound') || '0', 10);
      if (now - lastShared < 1000) return;
      localStorage.setItem('co.last_sound', String(now));
    } catch {}
    lastSoundTime = now;
  }
  const ctx = getRetroAudioCtx();
  if (!ctx) return;

  const t0 = ctx.currentTime + 0.03;
  if (kind === 'ask') {
    // ✋ 승인·질문 대기: 경쾌한 2단 띵-동 (D5 587Hz -> A5 880Hz)
    playTone(ctx, 587.33, t0, 0.075, 'triangle', 0.15);
    playTone(ctx, 880.00, t0 + 0.08, 0.16, 'triangle', 0.18);
  } else if (kind === 'done') {
    // ✅ 작업 완료: 4음 아르페지오 (C5 -> E5 -> G5 -> C6)
    playTone(ctx, 523.25, t0, 0.055, 'triangle', 0.12);
    playTone(ctx, 659.25, t0 + 0.055, 0.055, 'triangle', 0.13);
    playTone(ctx, 783.99, t0 + 0.11, 0.055, 'triangle', 0.14);
    playTone(ctx, 1046.50, t0 + 0.165, 0.22, 'triangle', 0.16);
  } else if (kind === 'send') {
    // 🚀 지시 전송: 짧고 가벼운 45ms 픽셀 블립 (880Hz -> 1320Hz)
    playSweep(ctx, 880, 1320, t0, 0.045, 'triangle', 0.10);
  } else if (kind === 'coin') {
    // 🪙 코인 획득: 마리오/RPG 풍 경쾌한 2단 상승 차임벨 (B5 -> E6)
    playTone(ctx, 987.77, t0, 0.065, 'square', 0.12);
    playTone(ctx, 1318.51, t0 + 0.07, 0.18, 'square', 0.15);
  } else if (kind === 'buy') {
    // 🛍️ 상점 구매 / 팡파레: 5음 상승 (C5 -> E5 -> G5 -> C6 -> E6)
    playTone(ctx, 523.25, t0, 0.05, 'square', 0.11);
    playTone(ctx, 659.25, t0 + 0.05, 0.05, 'square', 0.12);
    playTone(ctx, 783.99, t0 + 0.10, 0.05, 'square', 0.13);
    playTone(ctx, 1046.50, t0 + 0.15, 0.05, 'square', 0.14);
    playTone(ctx, 1318.51, t0 + 0.20, 0.22, 'triangle', 0.16);
  } else if (kind === 'cat') {
    // 🐱 고양이 야옹: 귀여운 주파수 스윕 (880Hz -> 660Hz)
    playSweep(ctx, 880, 660, t0, 0.18, 'triangle', 0.14);
  } else if (kind === 'purr') {
    // 🐱 고양이 골골송: 기분 좋은 저음 진동음 (140~160Hz)
    playTone(ctx, 160, t0, 0.08, 'triangle', 0.08);
    playTone(ctx, 135, t0 + 0.10, 0.08, 'triangle', 0.07);
    playTone(ctx, 160, t0 + 0.20, 0.09, 'triangle', 0.08);
  } else if (kind === 'stretch') {
    // 으라차 기지개: 상쾌한 2음 상승
    playTone(ctx, 659.25, t0, 0.06, 'triangle', 0.10);
    playTone(ctx, 880.00, t0 + 0.06, 0.09, 'triangle', 0.11);
  } else if (kind === 'stop') {
    // 🛑 비상정지: 하강 경고음 (440Hz -> 160Hz)
    playSweep(ctx, 440, 160, t0, 0.16, 'sawtooth', 0.15);
  } else if (kind === 'coffee') {
    // ☕ 커피 따르기 / 마시기: 따뜻한 픽셀 멜로디
    playTone(ctx, 587.33, t0, 0.05, 'triangle', 0.10);
    playTone(ctx, 740.00, t0 + 0.06, 0.08, 'triangle', 0.12);
  } else if (kind === 'arcade') {
    // 🕹️ 아케이드 뿅뿅: 빠른 레이저 펄스
    playSweep(ctx, 1200, 300, t0, 0.08, 'square', 0.12);
    playSweep(ctx, 800, 1600, t0 + 0.09, 0.10, 'square', 0.12);
  } else if (kind === 'vending') {
    // 🥤 자판기 덜컹: 캔 떨어지는 둔탁한 소리 후 차랑
    playTone(ctx, 220, t0, 0.06, 'sawtooth', 0.14);
    playTone(ctx, 110, t0 + 0.07, 0.12, 'sawtooth', 0.16);
    playTone(ctx, 880, t0 + 0.14, 0.06, 'square', 0.10);
  } else if (kind === 'test') {
    // ▶ 미리듣기: ask -> done -> coin 메들리
    playTone(ctx, 587.33, t0, 0.075, 'triangle', 0.15);
    playTone(ctx, 880.00, t0 + 0.08, 0.16, 'triangle', 0.18);
    playTone(ctx, 523.25, t0 + 0.35, 0.055, 'triangle', 0.12);
    playTone(ctx, 659.25, t0 + 0.405, 0.055, 'triangle', 0.13);
    playTone(ctx, 783.99, t0 + 0.46, 0.055, 'triangle', 0.14);
    playTone(ctx, 1046.50, t0 + 0.515, 0.22, 'triangle', 0.16);
    playTone(ctx, 987.77, t0 + 0.80, 0.065, 'square', 0.12);
    playTone(ctx, 1318.51, t0 + 0.87, 0.20, 'square', 0.15);
  }
}

function playTone(ctx, freq, start, dur, type = 'triangle', vol = 0.15) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  } catch {}
}

function playSweep(ctx, startFreq, endFreq, start, dur, type = 'triangle', vol = 0.10) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, start);
    osc.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  } catch {}
}

/** 알림이나 메뉴를 눌러 창을 열었을 때: 그 직원(또는 @today 근무 일지)의 패널을 연다. */
function openDrawer(s) {
  if (!s) return;
  const sid = typeof s === 'string' ? s : s.id;
  selectSession(sid);
}

function selectSession(id) {
  if (id !== REPORT_ID && !data.sessions.some((s) => s.id === id)) return;
  if (!settingsEl.hidden) setSettingsOpen(false);
  selectedId = id;
  drawerFolded = false;
  markSeen(data.sessions.find((s) => s.id === id));
  renderPanel();
  if (appMode === 'office') renderCleanOffice();
}
let selectedId = params.get('select');   // 화면 점검용: ?demo&select=demo-b1 이면 상세 패널을, select=settings 면 설정을 연 채로 시작
let hoverId = null;
let curWhiteboardBox = null;

let prevWork = null;   // 직원별 { act, done } — 바로 앞 상태

/**
 * 일을 마치면(답을 끝낸 시각이 새로 생기면) 코인 15, 내가 승인하거나 답해서 다시 일하기 시작하면 5.
 * 본창에서만 — 위젯 창과 휴대폰도 같은 소식을 받으므로 함께 세면 두세 번 쌓인다.
 */
function rewardWork(snap) {
  if (REMOTE || WIDGET_WINDOW || SETTINGS_WINDOW) return;
  const before = prevWork;
  prevWork = new Map(snap.sessions.map((s) => [s.id, { act: s.act, done: Math.max(s.done || 0, before?.get(s.id)?.done || 0) }]));
  settleDay(snap);
  if (!before || appMode === 'office') return;
  for (const s of snap.sessions) {
    const p = before.get(s.id);
    if (!p) continue;
    if ((s.done || 0) > p.done) {
      addCoins(15, T('작업 완료', 'Task completed'));
      playRetroSound('coin');
      const h = new Date().getHours();
      if (h >= 22 || h < 6) markQuest('night_shift');
    } else if ((p.act === 'asking' || p.act === 'waiting') && ACT[s.act]?.busy) {
      addCoins(5, T('도구 승인 및 지시 전달', 'Tool approved'));
      playRetroSound('coin');
    }
  }
}

function onSnapshot(snap) {
  if (!snap || !Array.isArray(snap.sessions)) return;

  rewardWork(snap);
  ensureSessionsGender(snap.sessions);
  data = snap;
  adoptTeams(snap.sessions);
  noteHabits();
  skew = (snap.now || Date.now()) - Date.now();
  if (SETTINGS_WINDOW) { refreshSettings(); return; }
  if (WIDGET_WINDOW) { renderPet(); return; }
  if (appMode === 'office') renderCleanOffice();
  refreshHud();
  refreshHookButton();
  refreshSettings();
  if (selectedId && !drawerFolded && document.hasFocus()) markSeen(data.sessions.find((s) => s.id === selectedId));   // 열어 놓고 보는 중에 끝난 일
  if (selectedId) renderPanel();
  renderInbox();
  renderBroadcast();
  onChatSnapshot();
  if (whiteboardModalEl && !whiteboardModalEl.hidden) renderWhiteboardCards();
  if (achieveModalEl && !achieveModalEl.hidden) renderAchieveModal();
  if (DEMO && petOn()) renderPet();
}

// ───────────────────────────── 상태별 표현 ─────────────────────────────
// pose: 사람 자세 / screen: 모니터 화면 / bubble: 말풍선 모양 / tone: 상태 글자색

const ACT = {
  thinking:   { label: T('생각 중', 'Thinking'),               pose: 'think', screen: 'cursor', bubble: 'thought', tone: '#a9c8ff', busy: true },
  talking:    { label: T('답변 작성', 'Answering'),            pose: 'type',  screen: 'doc',    bubble: 'normal',  tone: '#a9c8ff', busy: true },
  reading:    { label: T('읽는 중', 'Reading'),                pose: 'read',  screen: 'doc',    bubble: 'normal',  tone: '#a8e6a1', busy: true },
  searching:  { label: T('찾는 중', 'Searching'),              pose: 'type',  screen: 'search', bubble: 'normal',  tone: '#a8e6a1', busy: true },
  writing:    { label: T('코드 작성', 'Writing code'),         pose: 'type',  screen: 'code',   bubble: 'normal',  tone: '#ffd27a', busy: true },
  running:    { label: T('명령 실행', 'Running'),              pose: 'run',   screen: 'term',   bubble: 'normal',  tone: '#7dffa0', busy: true },
  browsing:   { label: T('웹 보는 중', 'On the web'),             pose: 'type',  screen: 'web',    bubble: 'normal',  tone: '#a9c8ff', busy: true },
  delegating: { label: T('인턴 지휘', 'Leading interns'),      pose: 'type',  screen: 'team',   bubble: 'normal',  tone: '#d7a6ff', busy: true },
  planning:   { label: T('계획 정리', 'Planning'),             pose: 'think', screen: 'todo',   bubble: 'thought', tone: '#ffd27a', busy: true },
  working:    { label: T('작업 중', 'Working'),                pose: 'type',  screen: 'code',   bubble: 'normal',  tone: '#ffd27a', busy: true },
  asking:     { label: T('질문 답변 대기', 'Waiting for answer'), pose: 'raise', screen: 'alert',  bubble: 'alert',   tone: '#ff9a8a', wait: true },
  waiting:    { label: T('승인 대기', 'Needs approval'),       pose: 'raise', screen: 'alert',  bubble: 'alert',   tone: '#ff9a8a', wait: true },
  failed:     { label: T('오류로 멈춤', 'Stopped'),            pose: 'idle',  screen: 'alert',  bubble: 'alert',   tone: '#ff9a8a', wait: true },
  idle:       { label: T('대기', 'Idle'),                      pose: 'idle',  screen: 'saver',  bubble: 'calm',    tone: '#c9c3d9' },
  sleeping:   { label: T('졸음', 'Dozing'),                    pose: 'sleep', screen: 'off',    bubble: 'zzz',     tone: '#8f88a8' },
  away:       { label: T('퇴근', 'Gone home'),                 pose: 'away',  screen: 'off',    bubble: 'none',    tone: '#6f6987' },
};
const actOf = (s) => ACT[s.act] || ACT.working;

/**
 * 세션의 현재 활동에 따른 직관적인 한글/영어 상태명과 픽셀 아이콘 재정의
 * (불명확한 이모지 대신 직관적인 도트 아이콘 및 상태 라벨 1:1 매핑)
 */
function sessionStatus(s) {
  if (!s) return { label: T('대기', 'Idle'), icon: '☕' };
  if (needsReview(s)) return { label: reviewLabel(s), icon: s.ask ? '❓' : '📋' };
  if (s.act === 'away') return { label: T('퇴근', 'Gone home'), icon: '🌙' };
  if (s.act === 'sleeping') return { label: T('졸음', 'Dozing'), icon: '💤' };
  const a = actOf(s);
  if (s.act === 'failed') return { label: a.label, icon: '⚠️' };
  if (a.wait || s.act === 'waiting' || s.act === 'asking') {
    return { label: a.label || T('승인 대기', 'Needs approval'), icon: '✋' };
  }
  switch (s.act) {
    case 'writing': return { label: a.label || T('코드 작성', 'Writing code'), icon: '✏️' };
    case 'running': return { label: a.label || T('명령 실행', 'Running'), icon: '⌨️' };
    case 'reading': return { label: a.label || T('읽는 중', 'Reading'), icon: '📄' };
    case 'searching': return { label: a.label || T('찾는 중', 'Searching'), icon: '🔍' };
    case 'browsing': return { label: a.label || T('웹 검색', 'Web search'), icon: '🌐' };
    case 'thinking': return { label: a.label || T('생각 중', 'Thinking'), icon: '💡' };
    case 'talking': return { label: a.label || T('답변 작성', 'Answering'), icon: '💬' };
    case 'delegating': return { label: a.label || T('인턴 지휘', 'Leading interns'), icon: '👥' };
    case 'planning': return { label: a.label || T('계획 정리', 'Planning'), icon: '📄' };
    case 'working': return { label: a.label || T('작업 중', 'Working'), icon: '💻' };
    case 'idle': return { label: a.label || T('대기', 'Idle'), icon: '☕' };
    default: return { label: a.label || T('작업 중', 'Working'), icon: s.icon || '💻' };
  }
}


const BUBBLE = {
  normal:  { bg: '#ffffff', border: '#2a2440', fg: '#221d33' },
  thought: { bg: '#f1f0ff', border: '#5a5180', fg: '#3a3360', thought: true },
  alert:   { bg: '#ff7467', border: '#7a1410', fg: '#2b0503', pulse: true },   // 빨강: 지금 답을 기다림
  review:  { bg: '#ffd36b', border: '#8a4b00', fg: '#3a2000' },                 // 노랑: 결재 대기
  calm:    { bg: 'rgba(255,255,255,0.80)', border: 'rgba(42,36,64,0.55)', fg: '#4a4560' },
};

// ───────────────────────────── 색 ─────────────────────────────

const PAL = {
  wall: '#3d3558', wallStripe: '#38304f', wainscot: '#2f2843', wainscotHi: '#4a4068', base: '#221d33',
  floorA: '#6f5139', floorB: '#674b35', floorLine: '#57402e',
  frame: '#e9e2cf', frameDark: '#b9ae93', sill: '#d8cfb6',
  plaque: '#5a3d26', plaqueIn: '#7d5536',
  deskTop: '#b0814f', deskTopHi: '#c99a66', deskFront: '#8a5f39', deskShade: '#6e4a2c', deskLeg: '#5a3d24',
  monitor: '#2a2a36', monitorHi: '#45455a',
  chair: '#40507a', chairHi: '#566aa0', chairDark: '#2b3553',
  shoe: '#2b2b33', keyboard: '#d5d9e2',
};
const SKINS = ['#f6d5b8', '#efc39c', '#d9a57a', '#b97f55', '#8d5a3a'];
const HAIRS = ['#2b1d16', '#4a2f1e', '#7a4a25', '#c48a3a', '#1e1e2a', '#9b3b2b', '#77778a', '#e3c78f', '#3b2a4a'];
const SHIRTS = ['#4f86c6', '#d9665b', '#5fa37a', '#d1a530', '#8e6cc9', '#e07a9b', '#3fa9a6', '#d98c3f', '#6b7a8f', '#5c6bd6'];
const PANTS = ['#2e3a55', '#3a3a44', '#4a3b2e', '#27344a', '#3f2f45'];
const RUGS = ['#4b5c86', '#6e4c70', '#4a6f5b', '#7a6142', '#5a4c80', '#7a4c4c', '#3f6a78'];

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const shadeCache = new Map();
function shade(hex, f) {
  const key = hex + f;
  let v = shadeCache.get(key);
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  const c = (x) => Math.max(0, Math.min(255, Math.round(x * f)));
  v = '#' + ((c((n >> 16) & 255) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).padStart(6, '0');
  shadeCache.set(key, v);
  return v;
}

function getSessionGender(id) {
  const n = noteOf(id);
  if (n.gender === 'm' || n.gender === 'f') return n.gender;
  const globalSetting = store.get('staff_gender', 'random');
  if (globalSetting === 'male') return 'm';
  if (globalSetting === 'female') return 'f';
  return (hash(id + ':gender') % 2 === 0) ? 'm' : 'f';
}

function ensureSessionsGender(sessions) {
  if (!sessions || !Array.isArray(sessions) || REMOTE) return;
  let changed = false;
  const globalSetting = store.get('staff_gender', 'random');
  for (const s of sessions) {
    if (!s || !s.id) continue;
    const n = noteOf(s.id);
    if (!n.gender) {
      let g;
      if (globalSetting === 'male') g = 'm';
      else if (globalSetting === 'female') g = 'f';
      else g = (hash(s.id + ':gender') % 2 === 0) ? 'm' : 'f';
      notes[s.id] = { ...n, gender: g, t: Date.now() };
      changed = true;
    }
  }
  if (changed) {
    store.set('notes', notes);
    shareToApp();
  }
}

// 세션 ID(또는 사용자가 바꾼 모습 번호·소품·성별)로 정해지는 생김새
const lookCache = new Map();
function looks(id) {
  const n = noteOf(id);
  const gender = getSessionGender(id);
  const lookIdx = Number.isInteger(n.look) && n.look > 0 ? n.look : 0;
  const decoOverride = Number.isInteger(n.deco) && n.deco >= 0 && n.deco <= 3 ? n.deco : null;
  const key = `${id}:${gender}:${lookIdx}:${decoOverride ?? ''}`;
  let L = lookCache.get(key);
  if (L) return L;
  const seed = lookIdx ? `${id}@${lookIdx}` : id;
  const h = hash(seed), h2 = hash(seed + '#');
  const hairStyleCount = gender === 'f' ? 10 : 3;
  L = {
    gender,
    skin: SKINS[h % SKINS.length],
    hair: HAIRS[(h >>> 4) % HAIRS.length],
    shirt: SHIRTS[(h >>> 9) % SHIRTS.length],
    pants: PANTS[(h >>> 14) % PANTS.length],
    hairStyle: (h2 >>> 2) % hairStyleCount,
    glasses: (h2 >>> 6) % 4 === 0,
    deco: decoOverride !== null ? decoOverride : (h2 >>> 9) % 4,
    blink: h2 % 3200,
  };
  lookCache.set(key, L);
  return L;
}

// ───────────────────────────── 캔버스 / 레이아웃 ─────────────────────────────

const canvas = document.getElementById('office');
const ctx = canvas.getContext('2d');
const hudEl = document.getElementById('hud');
// 넓은 화면의 비즈니스 모드는 사무실 머리가 상단 표시(#hud)와 같은 줄에 온다 — 그 폭을 알려 머리 오른쪽을 비우게(office.css --hud-w).
// 버튼이 숨겨지거나 검색칸이 열려 폭이 바뀔 때마다 따라간다
if (hudEl && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => document.body.style.setProperty('--hud-w', innerWidth <= 600 ? '0px' : `${hudEl.offsetWidth}px`)).observe(hudEl);
}
const art = document.createElement('canvas');
const g = art.getContext('2d');

const FONT = '"Malgun Gothic", "Segoe UI", "Segoe UI Emoji", sans-serif';
const CELL_W = 66, CELL_H = 64;       // 책상 한 칸(아트 픽셀)
const WALL_H = 46;
const ZONE_PAD = 6, ZONE_HEAD = 15, ZONE_GAP = 8, ROW_GAP = 8, MAX_COLS = 5;

let dpr = 1, K = 3, U = 3;            // K: 화면픽셀/아트픽셀(정수), U: CSS픽셀/아트픽셀
let logicalW = 0, logicalH = 0, cssW = 0;
let zones = [], desks = [];
let fontName = 12, fontSmall = 11, fontBubble = 12;
let searchQuery = '';

function matchSearch(s, q) {
  if (!q) return true;
  const n = noteOf(s.id);
  const hay = [displayName(s), s.name, s.title, teamLabel(s.team), s.team, s.text, s.branch, s.cwd, n.memo].filter(Boolean).join(' ').toLowerCase();
  return hay.includes(q);
}

// 책상에 앉힐 직원: 퇴근 숨김 → 검색 필터 → (직접 고르기면) 체크한 직원만 → 최대 인원을 넘으면 최근에 일한 순으로 자른다.
// 자르기만 하고 순서는 바꾸지 않는다 — 자리는 언제나 출근 순서(C#이 보낸 순서)라 책상이 뒤섞이지 않는다.
function visibleSessions() {
  let list = data.sessions.filter((s) => showAway || s.act !== 'away');
  if (searchQuery) {
    const q = searchQuery.trim().toLowerCase();
    if (q) list = list.filter((s) => matchSearch(s, q));
  }
  if (waitOnly) list = list.filter(isWaiting);
  if (pickMode === 'manual') list = list.filter((s) => pickedIds.has(s.id));
  if (list.length <= maxShown) return list;
  const keep = new Set([...list].sort((a, b) => (b.last || 0) - (a.last || 0)).slice(0, maxShown).map((s) => s.id));
  return list.filter((s) => keep.has(s.id));
}

function isWaiting(s) { return s.act === 'waiting' || s.act === 'asking' || s.act === 'failed'; }   // failed: 오류로 멈춤 — 다시 시켜야 움직인다

/** 체크한 직원 중 지금 기록이 있는 사람 수(12시간이 지나 사라진 세션은 세지 않는다). */
const pickedCount = () => data.sessions.filter((s) => pickedIds.has(s.id)).length;

function ensureLayout() {
  const list = visibleSessions();
  const vw = viewW();   // 펼친 서랍(상세 패널·설정) 자리를 뺀 폭 — 서랍이 직원을 가리지 않게
  const key = [vw, innerHeight, devicePixelRatio, zoom, teamRev, roomsOn(), ...list.map((s) => s.id + '|' + s.team)].join(',');
  if (key === layoutKey) return;
  layoutKey = key;

  dpr = window.devicePixelRatio || 1;
  // 팀별로 묶기 — 먼저 출근한 순서 유지
  const teams = new Map();
  for (const s of list) {
    if (!teams.has(s.team)) teams.set(s.team, []);
    teams.get(s.team).push(s);
  }
  orderTeams(teams);

  // 화면에 다 들어가는 가장 큰 배율을 고른다(아트 1픽셀 = 화면 k픽셀, k는 정수). 그래도 넘치면 세로 스크롤.
  // 고해상도(배율 125% 등)에서는 k를 1씩 내려가며 더 촘촘하게 맞춘다.
  // 휴게실·회의실과 말풍선 여백은 다 들어갈 때만 — 직원이 많아 가장 작게 해도 넘치면 방을 빼고, 그래도 넘치면 여백도 뺀다.
  let tight = null, withRooms = false, airy = true;
  const isMobile = (typeof REMOTE !== 'undefined' && REMOTE) || innerWidth <= 600;
  const minScale = isMobile ? 1 : 2;
  const kMax = Math.max(minScale, Math.round(4 * dpr)), kMin = Math.max(minScale, Math.round(minScale * dpr));
  const planFor = (k) => planZones([...teams.entries()], Math.floor((vw * dpr) / k), cellHFor(k), airy ? zoneHeadFor(k) : ZONE_HEAD, withRooms);
  for ([withRooms, airy] of [[true, true], [false, true], [false, false]]) {
    if (withRooms && !(roomsOn() && !isMobile && list.length)) continue;
    for (let k = kMax; k >= kMin; k--) {
      tight = { k, lw: Math.floor((vw * dpr) / k), viewLh: Math.floor((innerHeight * dpr) / k), plan: planFor(k) };
      if (tight.plan.height <= tight.viewLh) break;
    }
    if (tight.plan.height <= tight.viewLh && (!withRooms || tight.plan.rooms)) break;
  }
  if (!tight) {
    const lw = Math.floor((vw * dpr) / minScale);
    tight = { k: minScale, lw, viewLh: Math.floor((innerHeight * dpr) / minScale), plan: planFor(minScale) };
  }

  // 기본 맞춤(Fit, zoom=0)은 화면에 다 들어가는 최적 배율(tight.k)
  const baseK = tight.k;
  const targetK = Math.max(minScale, baseK + zoom);
  let best;
  if (targetK === tight.k) {
    best = tight;
  } else {
    const lw = Math.floor((vw * dpr) / targetK);
    best = { k: targetK, lw, viewLh: Math.floor((innerHeight * dpr) / targetK), plan: planFor(targetK) };
  }
  K = best.k;
  U = K / dpr;
  logicalW = best.lw;
  logicalH = Math.max(best.viewLh, best.plan.height);
  zones = best.plan.zones;
  desks = best.plan.desks;
  rooms = best.plan.rooms;
  cssW = logicalW * U;

  art.width = logicalW;
  art.height = logicalH;
  canvas.width = logicalW * K;
  canvas.height = logicalH * K;
  canvas.style.width = cssW + 'px';
  canvas.style.height = logicalH * U + 'px';

  fontName = clamp(Math.round(4.2 * U), 11, 16);
  fontSmall = clamp(Math.round(3.7 * U), 10, 14);
  fontBubble = clamp(Math.round(4 * U), 11, 15);
}

// ── 팀 이름·색·순서, 직원 자리 순서 ──
const prefsOf = () => (REMOTE ? remoteShare?.teams?.prefs || {} : teamPrefs);
const teamLabel = (team) => prefsOf()[team]?.name || team;
function teamColor(team) {
  const c = prefsOf()[team]?.color;
  return Number.isInteger(c) && c >= 0 && c < RUGS.length ? RUGS[c] : RUGS[hash(team) % RUGS.length];
}

/** 정해 둔 팀 순서·자리 순서대로(정하지 않은 것은 출근 순서 그대로 뒤에). teams: Map(팀 → 직원들) 을 그 자리에서 바꾼다. */
function orderTeams(teams) {
  const tOrder = REMOTE ? remoteShare?.teams?.order || [] : teamOrder;
  const sOrder = REMOTE ? remoteShare?.teams?.seats || [] : seatOrder;
  const rank = (arr, k) => { const i = arr.indexOf(k); return i < 0 ? Infinity : i; };
  const entries = [...teams.entries()];
  entries.forEach(([, members], i) => {
    const pos = new Map(members.map((s, j) => [s.id, j]));
    members.sort((a, b) => (rank(sOrder, a.id) - rank(sOrder, b.id)) || (pos.get(a.id) - pos.get(b.id)));
  });
  const first = new Map(entries.map(([t], i) => [t, i]));
  entries.sort(([a], [b]) => (rank(tOrder, a) - rank(tOrder, b)) || (first.get(a) - first.get(b)));
  teams.clear();
  for (const [t, m] of entries) teams.set(t, m);
}

/** 지금 사무실에 있는 팀(보이는 순서). */
function currentTeams() {
  const m = new Map();
  for (const s of data.sessions) { if (!m.has(s.team)) m.set(s.team, []); m.get(s.team).push(s); }
  orderTeams(m);
  return [...m.keys()];
}

/**
 * 1.9.98 부터 같은 저장소의 직원은 한 팀이다. 그전에 하위 폴더 팀에 정해 둔 이름·색·순서는 저장소 팀으로 옮긴다
 * (저장소 팀에 이미 정한 것이 있으면 그것을 따른다). 예전 것은 지우지 않는다.
 */
function adoptTeams(sessions) {
  if (REMOTE || DEMO || WIDGET_WINDOW || SETTINGS_WINDOW) return;
  let changed = false;
  for (const s of sessions) {
    const old = (s.cwd || '').replace(/\//g, '\\').split('\\').filter(Boolean).slice(-2).join('/');
    if (!old || old === s.team) continue;
    if (teamPrefs[old] && !teamPrefs[s.team]) { teamPrefs[s.team] = { ...teamPrefs[old] }; changed = true; }
    const at = teamOrder.indexOf(old);
    if (at >= 0 && !teamOrder.includes(s.team)) { teamOrder[at] = s.team; changed = true; }
  }
  if (changed) saveTeams();
}

function saveTeams() {
  store.set('teams', teamPrefs);
  store.set('teamOrder', teamOrder);
  store.set('seatOrder', seatOrder);
  teamRev++;
  layoutKey = '';
  shareToApp();   // 휴대폰에도 같은 이름·색·순서
}

function setTeamPref(team, patch) {
  const p = { ...(teamPrefs[team] || {}), ...patch };
  if (!p.name) delete p.name;
  if (!Number.isInteger(p.color)) delete p.color;
  if (Object.keys(p).length) teamPrefs[team] = p; else delete teamPrefs[team];
  saveTeams();
}

/** 팀을 한 칸 앞(-1)·뒤(+1)로. 지금 보이는 순서를 통째로 저장한다. */
function moveTeam(team, dir) {
  const order = currentTeams();
  const i = order.indexOf(team), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  teamOrder = [...order, ...teamOrder.filter((t) => !order.includes(t))].slice(0, 100);
  saveTeams();
}

/** 직원 자리를 같은 팀 안에서 한 칸 앞(-1)·뒤(+1)로. */
function moveSeat(id, dir) {
  const s = data.sessions.find((x) => x.id === id);
  if (!s) return;
  const m = new Map([[s.team, data.sessions.filter((x) => x.team === s.team)]]);
  orderTeams(m);
  const order = m.get(s.team).map((x) => x.id);
  const i = order.indexOf(id), j = i + dir;
  if (j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  seatOrder = [...order, ...seatOrder.filter((x) => !order.includes(x))].slice(0, 300);
  saveTeams();
  renderPanel();
}

/**
 * 책상 한 줄 높이(아트 픽셀). 배율이 작으면(휴대폰 등) 글자는 최소 크기에 걸려 그대로인데 줄 간격만 줄어,
 * 아랫줄 직원의 말풍선이 윗줄 이름표·상태 글을 덮는다 → 그만큼 줄 사이를 벌린다.
 * 윗줄 상태 글 아래 끝 = (53 아트 + 이름 + 상태 + 5px), 아랫줄 손 든 머리(15 아트) 위 말풍선 위 끝 = (CELL_H + 15 아트 − 말풍선 − 23px)
 */
function cellHFor(k) {
  const u = k / dpr;
  const fn = clamp(Math.round(4.2 * u), 11, 16), fs = clamp(Math.round(3.7 * u), 10, 14), fb = clamp(Math.round(4 * u), 11, 15);
  const shortBy = fb + fn + fs + 30 - (CELL_H + 15 - 53) * u;   // 모자란 CSS 픽셀(여유 2px 포함)
  return CELL_H + Math.max(0, Math.ceil(shortBy / u));
}

/** 팀 이름표 자리 높이. 작게 그릴수록 글자가 상대적으로 커져, 첫 줄 직원의 두 줄 말풍선이 팀 이름을 덮는다 → 그만큼 벌린다. */
function zoneHeadFor(k) {
  const u = k / dpr, fb = clamp(Math.round(4 * u), 11, 15), label = clamp(Math.round((ZONE_HEAD - 6) * u), 16, 24);
  return Math.max(ZONE_HEAD, Math.ceil((2 * (fb + 4) + 26 + label) / u) - 12);
}

// ───────────────────────────── 🛋️ 휴게실 · 🤝 회의실 ─────────────────────────
// 1분 넘게 쉬는 직원은 휴게실로, 인턴에게 일을 맡긴 직원은 인턴과 함께 회의실로 걸어간다. 지시를 받거나 승인이 필요하면 자리로 돌아온다.
const ROOM_H = 56, SEAT_W = 30, TABLE_W = 98, LOUNGE_AFTER = 60000;
let rooms = null;             // { lounge: {x,y,w,h,cap}, meeting: {…} } · 자리가 모자라면 null
const places = new Map();     // 세션 ID → { where, idx, x, y, walk }
let placesKey = '';
const roomsOn = () => store.get('rooms', true) !== false;

/** 책상 아래에 방 두 개를 놓는다. 폭이 모자라면 null. */
function planRooms(lw, y, deskW) {
  const total = Math.min(lw - 16, Math.max(deskW, 330));
  const tables = total >= 420 ? 2 : 1;
  const mw = 10 + tables * TABLE_W, w = total - ZONE_GAP - mw;
  const cap = Math.min(8, Math.floor((w - 8) / SEAT_W));
  if (cap < 2) return null;
  const x = Math.floor((lw - total) / 2);
  return { lounge: { x, y, w, h: ROOM_H, cap, pitch: Math.min(46, Math.floor((w - 8) / cap)) }, meeting: { x: x + w + ZONE_GAP, y, w: mw, h: ROOM_H, cap: tables } };
}

const loungeX = (i) => rooms.lounge.x + Math.floor((rooms.lounge.w - rooms.lounge.cap * rooms.lounge.pitch) / 2) + i * rooms.lounge.pitch + Math.floor((rooms.lounge.pitch - 24) / 2);
const seatXY = (where, i) => (where === 'lounge'
  ? { x: loungeX(i) + 5, y: rooms.lounge.y + 18 }
  : { x: rooms.meeting.x + 8 + i * TABLE_W, y: rooms.meeting.y + 19 });

function wantedRoom(s) {
  if (isWaiting(s) || needsReview(s) || s.act === 'away') return 'desk';   // 나를 기다리는 직원은 늘 자기 자리에서 보이게
  const resting = s.act === 'idle' || s.act === 'sleeping';
  if ((s.interns || []).some((it) => it.act !== 'idle') && (s.act === 'delegating' || resting)) return 'meeting';
  return s.act === 'sleeping' || (resting && s.since && now() - s.since > LOUNGE_AFTER) ? 'lounge' : 'desk';
}

/** 직원마다 지금 있을 곳을 정하고, 바뀌었으면 걸어가게 한다. 자리에 앉아 있으면 d.pos = null. */
function updatePlaces(t) {
  const snap = placesKey !== layoutKey;   // 처음 켰거나 배치가 바뀌었으면 걷지 않고 바로 그 자리에
  placesKey = layoutKey;
  const here = new Set(desks.map((d) => d.s.id));
  for (const id of places.keys()) if (!rooms || !here.has(id)) places.delete(id);
  if (!rooms) { for (const d of desks) d.pos = null; return; }

  const want = new Map(desks.map((d) => [d, wantedRoom(d.s)]));
  const taken = { lounge: new Set(), meeting: new Set() };
  for (const [d, w] of want) {
    const p = places.get(d.s.id);
    if (!p || p.where !== w || w === 'desk') continue;
    if (p.idx < rooms[w].cap) taken[w].add(p.idx); else places.delete(d.s.id);
  }
  for (const [d, w0] of want) {
    let w = w0, p = places.get(d.s.id), idx = p?.idx || 0;
    if (w !== 'desk' && p?.where !== w) {
      idx = 0;
      while (taken[w].has(idx)) idx++;
      if (idx >= rooms[w].cap) w = 'desk'; else taken[w].add(idx);   // 빈자리가 없으면 제자리에서
    }
    if (w === 'desk' && !p) { d.pos = null; continue; }
    const seat = { x: d.x + 12, y: d.y + 27 };
    const to = w === 'desk' ? seat : seatXY(w, idx);
    if (snap) p = { where: w, idx, ...to, walk: null };
    else if (!p || p.where !== w) {
      const from = p ? { x: p.x, y: p.y } : seat;
      const way = rooms.lounge.y - 22;   // 책상과 방 사이 복도를 지나간다
      const pts = [from, { x: from.x, y: way }, { x: to.x, y: way }, to];
      const len = pts.slice(1).reduce((n, q, i) => n + Math.abs(q.x - pts[i].x) + Math.abs(q.y - pts[i].y), 0);
      p = { where: w, idx, ...from, vx: 1, walk: { pts, len, t0: t, ms: clamp(len * 11, 700, 3600) } };
    }
    if (p.walk) {
      let left = p.walk.len * Math.min(1, (t - p.walk.t0) / p.walk.ms);
      for (let i = 1; i < p.walk.pts.length; i++) {
        const a = p.walk.pts[i - 1], b = p.walk.pts[i], n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        const f = n ? Math.min(1, left / n) : 1;
        p.x = Math.round(a.x + (b.x - a.x) * f); p.y = Math.round(a.y + (b.y - a.y) * f);
        if (b.x !== a.x) p.vx = b.x < a.x ? -1 : 1;
        if (f < 1) break;
        left -= n;
      }
      if (t - p.walk.t0 >= p.walk.ms) p.walk = null;
    } else Object.assign(p, to);
    if (w === 'desk' && !p.walk) { places.delete(d.s.id); d.pos = null; continue; }
    places.set(d.s.id, p);
    d.pos = p;
  }
}

function drawRooms(t) {
  if (!rooms) return;
  const { lounge: l, meeting: m } = rooms;
  drawZone({ ...l, color: '#4f5f52' });
  drawZone({ ...m, color: '#46506e' });
  for (let i = 0; i < l.cap; i++) {   // 1인용 소파
    const x = loungeX(i), y = l.y + 21;
    R(x, y, 24, 14, '#8a4f5c'); R(x, y, 24, 1, '#a8667a');
    R(x + 2, y + 13, 20, 8, '#a8667a'); R(x + 2, y + 13, 20, 1, '#c07f92');
    R(x, y + 10, 3, 12, '#7a4450'); R(x + 21, y + 10, 3, 12, '#7a4450');
    R(x + 1, y + 22, 2, 2, '#3a2228'); R(x + 21, y + 22, 2, 2, '#3a2228');
  }
  for (let i = 0; i < m.cap; i++) drawMeetingTable(m.x + 22 + i * TABLE_W, m.y + 25, t);
}

/** 자리를 비운 직원(걷는 중·휴게실·회의실)과 따라다니는 인턴. 아래쪽 사람이 앞에 오게 그린다. */
function drawRoomPeople(t) {
  for (const d of desks.filter((x) => x.pos).sort((a, b) => a.pos.y - b.pos.y)) {
    const p = d.pos, L = looks(d.s.id);
    if (p.where === 'meeting' || p.walk) (d.s.interns || []).slice(0, 3).forEach((it, i) => { const q = internPos(d, i); drawIntern(q.x, q.y, it, t, i); });
    const state = p.walk ? 'walk' : p.where === 'lounge' ? 'sit' : 'stand';
    drawShimejiPerson(p.x, p.y, L, p.walk ? p.vx : 1, t, d.s, state);
    if (state === 'sit' && d.s.act !== 'sleeping') { R(p.x + 11, p.y + 14, 3, 3, '#ececec'); P(p.x + 14, p.y + 15, '#ececec'); }   // 머그
  }
}

/** 방 이름과 앉아 있는 직원 이름. */
function drawRoomLabels() {
  if (!rooms) return;
  const at = (w) => desks.filter((d) => d.pos?.where === w && !d.pos.walk);
  for (const [w, icon, name] of [['lounge', '🛋️', T('휴게실', 'Lounge')], ['meeting', '🤝', T('회의실', 'Meeting room')]]) {
    const list = at(w);
    drawTagLabel(rooms[w], `${icon} ${name}` + (list.length ? T(`  ·  ${list.length}명`, `  ·  ${list.length}`) : ''), true);   // 왼쪽 자리부터 앉아 말풍선이 이름표를 덮어서 오른쪽에 둔다
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${fontSmall}px ${FONT}`;
    for (const d of list) {
      const text = ellipsize(displayName(d.s), (SEAT_W + 6) * U), x = (d.pos.x + 7) * U, y = (rooms[w].y + 46) * U;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(text, x + 1, y + 1);
      ctx.fillStyle = '#f1ecff'; ctx.fillText(text, x, y);
    }
  }
}

function planZones(teams, lw, cellH = CELL_H, head = ZONE_HEAD, withRooms = false) {
  const avail = lw - 16;
  const maxCols = Math.max(1, Math.min(MAX_COLS, Math.floor((avail - ZONE_PAD * 2) / CELL_W)));

  const boxes = teams.map(([team, members]) => {
    const cols = Math.min(members.length, maxCols);
    const rows = Math.ceil(members.length / cols);
    return { team, members, cols, w: cols * CELL_W + ZONE_PAD * 2, h: head + rows * cellH + ZONE_PAD };
  });

  // 한 줄에 들어가는 만큼 팀 영역을 나란히 놓고, 줄마다 가운데 정렬
  const rows = [];
  let cur = [], curW = 0;
  for (const b of boxes) {
    const need = (cur.length ? ZONE_GAP : 0) + b.w;
    if (cur.length && curW + need > avail) { rows.push(cur); cur = []; curW = 0; }
    curW += (cur.length ? ZONE_GAP : 0) + b.w;
    cur.push(b);
  }
  if (cur.length) rows.push(cur);

  const zonesOut = [], desksOut = [];
  let y = WALL_H + ROW_GAP, deskW = 0;
  for (const row of rows) {
    const rowW = row.reduce((sum, b) => sum + b.w, 0) + ZONE_GAP * (row.length - 1);
    deskW = Math.max(deskW, rowW);
    let x = Math.max(8, Math.floor((lw - rowW) / 2));
    let rowH = 0;
    for (const b of row) {
      zonesOut.push({ team: b.team, x, y, w: b.w, h: b.h, count: b.members.length, color: teamColor(b.team) });
      b.members.forEach((s, i) => {
        desksOut.push({ s, x: x + ZONE_PAD + (i % b.cols) * CELL_W, y: y + head + Math.floor(i / b.cols) * cellH });
      });
      x += b.w + ZONE_GAP;
      rowH = Math.max(rowH, b.h);
    }
    y += rowH + ROW_GAP;
  }
  const roomsOut = withRooms ? planRooms(lw, y + 4, deskW) : null;
  return { zones: zonesOut, desks: desksOut, rooms: roomsOut, height: roomsOut ? y + 4 + ROOM_H + ROW_GAP : y };
}

// 배치는 직원 구성이 바뀔 때만 다시 계산하지만, 상태는 스냅샷마다 바뀌므로
// 책상이 붙들고 있는 세션 객체를 매번 최신 것으로 바꿔 끼운다.
function syncDesks() {
  const byId = new Map(data.sessions.map((s) => [s.id, s]));
  for (const d of desks) {
    const s = byId.get(d.s.id);
    if (s) d.s = s;
  }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ───────────────────────────── 픽셀아트 기본 도구 ─────────────────────────────

function R(x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function P(x, y, c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); }
const tick = (t, ms, n = 2) => ((t / ms) | 0) % n;

function line(x0, y0, x1, y1, c) {
  x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    P(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

// ───────────────────────────── 🛋️ 가구/인테리어 상점 & 코인 시스템 ─────────────────────────────

const COIN_KEY = STORE_PREFIX + 'coins';
const FURNITURE_KEY = STORE_PREFIX + 'furniture';
const OFFICE_CAT_KEY = STORE_PREFIX + 'office_cat_state';


// ── 🎨 오피스 비주얼 인테리어 테마 시스템 (v1.9.4) ──
const OFFICE_THEMES = {
  default: {
    id: 'default',
    name: '클래식 오피스',
    enName: 'Classic Office',
    swatches: ['#3d3558', '#6f5139'],
    pal: {
      wall: '#3d3558', wallStripe: '#38304f', wainscot: '#2f2843', wainscotHi: '#4a4068', base: '#221d33',
      floorA: '#6f5139', floorB: '#674b35', floorLine: '#57402e',
      plaque: '#5a3d26', plaqueIn: '#7d5536'
    }
  },
  cyberpunk: {
    id: 'cyberpunk',
    name: '사이버펑크 네온',
    enName: 'Cyberpunk Neon',
    swatches: ['#1b1433', '#00f0ff'],
    pal: {
      wall: '#1b1433', wallStripe: '#251b47', wainscot: '#120d24', wainscotHi: '#00f0ff', base: '#090614',
      floorA: '#16192b', floorB: '#1a1f36', floorLine: '#ff007f',
      plaque: '#2a1b4e', plaqueIn: '#3e2475'
    }
  },
  cozy_wood: {
    id: 'cozy_wood',
    name: '따스한 우드 카페',
    enName: 'Cozy Wood Cafe',
    swatches: ['#443831', '#7d532c'],
    pal: {
      wall: '#443831', wallStripe: '#3c312a', wainscot: '#2e2520', wainscotHi: '#5c4b42', base: '#211a16',
      floorA: '#7d532c', floorB: '#734c27', floorLine: '#5c3c1e',
      plaque: '#4a2f1c', plaqueIn: '#6b4529'
    }
  },
  hanok: {
    id: 'hanok',
    name: '고즈넉한 한옥',
    enName: 'Traditional Hanok',
    swatches: ['#e6ded3', '#995c35'],
    pal: {
      wall: '#e6ded3', wallStripe: '#d8cfc2', wainscot: '#5c3a21', wainscotHi: '#8b5a2b', base: '#3d2514',
      floorA: '#995c35', floorB: '#8c522e', floorLine: '#6b3d1f',
      plaque: '#3d2514', plaqueIn: '#5c3a21'
    }
  },
  space: {
    id: 'space',
    name: '스페이스 정거장',
    enName: 'Space Station',
    swatches: ['#1e2638', '#38bdf8'],
    pal: {
      wall: '#1e2638', wallStripe: '#161d2d', wainscot: '#101624', wainscotHi: '#38bdf8', base: '#0a0e17',
      floorA: '#2b354c', floorB: '#252e42', floorLine: '#0284c7',
      plaque: '#1e293b', plaqueIn: '#334155'
    }
  },
  cherry_blossom: {
    id: 'cherry_blossom',
    name: '화사한 벚꽃 엔딩',
    enName: 'Cherry Blossom',
    swatches: ['#4a303e', '#f472b6'],
    pal: {
      wall: '#4a303e', wallStripe: '#422b37', wainscot: '#331e2b', wainscotHi: '#f472b6', base: '#24141e',
      floorA: '#8a4f47', floorB: '#7e463f', floorLine: '#66342e',
      plaque: '#542839', plaqueIn: '#7a3b53'
    }
  },
  botanic_forest: {
    id: 'botanic_forest',
    name: '싱그러운 보타닉 포레스트',
    enName: 'Botanic Forest Garden',
    swatches: ['#21382e', '#4ade80'],
    pal: {
      wall: '#21382e', wallStripe: '#1a2e25', wainscot: '#15241d', wainscotHi: '#4ade80', base: '#0e1813',
      floorA: '#5c4a36', floorB: '#52412e', floorLine: '#403222',
      plaque: '#1a2e25', plaqueIn: '#2d4a3d'
    }
  },
  sunset_ocean: {
    id: 'sunset_ocean',
    name: '노을빛 오션 라운지',
    enName: 'Sunset Ocean Lounge',
    swatches: ['#3b2d4a', '#fb923c'],
    pal: {
      wall: '#3b2d4a', wallStripe: '#322540', wainscot: '#211f38', wainscotHi: '#fb923c', base: '#171529',
      floorA: '#785c45', floorB: '#6e533e', floorLine: '#57402e',
      plaque: '#2b203c', plaqueIn: '#46335f'
    }
  },
  midnight_library: {
    id: 'midnight_library',
    name: '고풍스러운 심야 도서관',
    enName: 'Antique Midnight Library',
    swatches: ['#2c1f1d', '#eab308'],
    pal: {
      wall: '#2c1f1d', wallStripe: '#241817', wainscot: '#1c1211', wainscotHi: '#eab308', base: '#120a09',
      floorA: '#4f2b1d', floorB: '#462518', floorLine: '#33190e',
      plaque: '#381c12', plaqueIn: '#592d1c'
    }
  },
  pixel_arcade: {
    id: 'pixel_arcade',
    name: '레트로 8비트 아케이드',
    enName: 'Retro 8-Bit Arcade',
    swatches: ['#18122b', '#a855f7'],
    pal: {
      wall: '#18122b', wallStripe: '#21183c', wainscot: '#0f0b1c', wainscotHi: '#a855f7', base: '#090612',
      floorA: '#232238', floorB: '#181726', floorLine: '#06b6d4',
      plaque: '#2e1065', plaqueIn: '#581c87'
    }
  },
  nordic_snow: {
    id: 'nordic_snow',
    name: '포근한 북유럽 화이트 스노우',
    enName: 'Nordic Cozy Snow',
    swatches: ['#3a4454', '#cbd5e1'],
    pal: {
      wall: '#3a4454', wallStripe: '#323b49', wainscot: '#282f3a', wainscotHi: '#cbd5e1', base: '#1c2129',
      floorA: '#71695f', floorB: '#665f56', floorLine: '#4f4942',
      plaque: '#242b35', plaqueIn: '#3d495a'
    }
  }
};

function getCurOfficeTheme() {
  const tid = store.get('officeTheme', 'default');
  return OFFICE_THEMES[tid] || OFFICE_THEMES.default;
}

function setOfficeTheme(tid) {
  if (!OFFICE_THEMES[tid]) return;
  store.set('officeTheme', tid);
  markQuest('theme_stylist');
  showToast(T(`🎨 "${T(OFFICE_THEMES[tid].name, OFFICE_THEMES[tid].enName)}" 테마가 적용되었습니다!`, `🎨 Applied "${T(OFFICE_THEMES[tid].name, OFFICE_THEMES[tid].enName)}" theme!`), '🎨');
  playRetroSound('buy');
  renderShopModal();
}

function feedCatTreat(type) {
  const treats = store.get('officeTreats', { churu: 0, catnip: 0 });
  if ((treats[type] || 0) <= 0) {
    showToast(T('보유한 간식이 없습니다! 상점에서 먼저 구매해주세요.', 'No treats available! Buy from shop.'), '⚠️');
    return;
  }
  treats[type]--;
  store.set('officeTreats', treats);

  playRetroSound('cat');
  playRetroSound('purr');
  recordDailyQuestProgress('daily_cat');
  markQuest('cat_treat_master');

  for (const cat of (officeCats || [])) {
    spawnHearts(cat.x + 4, cat.y, 'heart');
    spawnHearts(cat.x + 6, cat.y - 2, 'sparkle');
    if (type === 'churu') {
      officeCatState.growthBonus = officeCatState.growthBonus || {};
      officeCatState.growthBonus[cat.type] = (officeCatState.growthBonus[cat.type] || 0) + 15;
    }
    cat.state = 'walk';
    cat.vx = cat.dir * (type === 'catnip' ? 2.2 : 1.2);
  }
  saveOfficeCatState();

  const msg = type === 'churu'
    ? T('🐟 츄르를 맛있게 챱챱 먹었습니다! 골골송을 부르며 애교를 부립니다. 💕 (+성장 보너스)', '🐟 Enjoyed the delicious Churu treat! Purring happily. 💕')
    : T('🌿 캣닢 파우더를 솔솔 뿌렸습니다! 고양이들이 뒹굴뒹굴 신나게 활보합니다! 🐾', '🌿 Sprinkled catnip! Cats are tumbling and dashing happily! 🐾');
  showToast(msg, type === 'churu' ? '🐟' : '🌿');
  renderShopModal();
}

const CAT_BREEDS = {
  cheese: {
    id: 'cheese',
    name: '치즈태비 「나비」',
    enName: 'Cheese Tabby "Nabi"',
    defaultName: '나비',
    palette: {
      base: '#f59e0b',
      dark: '#d97706',
      white: '#ffffff',
      nose: '#fb7185',
      eye: '#78350f',
      ear: '#f43f5e',
    },
  },
  tuxedo: {
    id: 'tuxedo',
    name: '턱시도 「까망이」',
    enName: 'Tuxedo "Kkamang"',
    defaultName: '까망이',
    palette: {
      base: '#1e293b',
      dark: '#0f172a',
      white: '#ffffff',
      nose: '#f472b6',
      eye: '#facc15',
      ear: '#fb7185',
    },
  },
  calico: {
    id: 'calico',
    name: '삼색이 「미미」',
    enName: 'Calico "Mimi"',
    defaultName: '미미',
    palette: {
      base: '#ffffff',
      dark: '#ea580c',
      black: '#1f2937',
      white: '#ffffff',
      nose: '#fb7185',
      eye: '#10b981',
      ear: '#f43f5e',
    },
  },
  white: {
    id: 'white',
    name: '터키시앙고라 「구름이」',
    enName: 'Turkish Angora "Gureum"',
    defaultName: '구름이',
    palette: {
      base: '#f8fafc',
      dark: '#e2e8f0',
      white: '#ffffff',
      nose: '#f472b6',
      eye: '#38bdf8',
      eyeR: '#fbbf24',
      ear: '#fbcfe8',
    },
  },
  mackerel: {
    id: 'mackerel',
    name: '고등어태비 「호야」',
    enName: 'Mackerel Tabby "Hoya"',
    defaultName: '호야',
    palette: {
      base: '#6b665c',
      dark: '#3d3830',
      white: '#f5f5f5',
      nose: '#f472b6',
      eye: '#84cc16',
      ear: '#fb7185',
    },
  },
  russian_blue: {
    id: 'russian_blue',
    name: '러시안블루 「라떼」',
    enName: 'Russian Blue "Latte"',
    defaultName: '라떼',
    palette: {
      base: '#64748b',
      dark: '#334155',
      white: '#94a3b8',
      nose: '#475569',
      eye: '#10b981',
      ear: '#cbd5e1',
    },
  },
};

function loadOfficeCatState() {
  try {
    const raw = localStorage.getItem(OFFICE_CAT_KEY);
    if (raw) {
      const obj = JSON.parse(raw);
      if (!obj.adoptedCats && obj.adopted && obj.type) {
        obj.adoptedCats = [obj.type];
      } else if (Array.isArray(obj.adoptedCats)) {
        obj.adoptedCats = [...new Set(obj.adoptedCats)];
      }
      const loaded = Object.assign({
        adopted: false,
        adoptedCats: [],
        disabledCats: [],
        affection: 50,
        pettedTotal: 0,
        poopCleanedTotal: 0,
        foodEmpty: false,
        foodPortions: 10,
        poopCount: 0,
        lastPetDate: '',
        names: {},
        adoptDates: {},
        growthBonus: {},
        primaryCat: 'cheese',
      }, obj);
      if (!Array.isArray(loaded.disabledCats)) {
        loaded.disabledCats = [];
      }
      if (!loaded.adoptDates || typeof loaded.adoptDates !== 'object') {
        loaded.adoptDates = {};
      }
      if (!loaded.growthBonus || typeof loaded.growthBonus !== 'object') {
        loaded.growthBonus = {};
      }
      if (typeof loaded.foodPortions !== 'number') {
        loaded.foodPortions = loaded.foodEmpty ? 0 : 10;
      }
      if (!loaded.primaryCat) {
        loaded.primaryCat = 'cheese';
      }
      return loaded;
    }
  } catch {}
  return {
    adopted: false,
    adoptedCats: [],
    disabledCats: [],
    affection: 50,
    pettedTotal: 0,
    poopCleanedTotal: 0,
    foodEmpty: false,
    foodPortions: 10,
    poopCount: 0,
    lastPetDate: '',
    names: {},
    adoptDates: {},
    growthBonus: {},
    primaryCat: 'cheese',
  };
}

let officeCatState = loadOfficeCatState();

function saveOfficeCatState() {
  try {
    localStorage.setItem(OFFICE_CAT_KEY, JSON.stringify(officeCatState));
  } catch {}
}

function getPrimaryCatType() {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (state.primaryCat) return state.primaryCat;
  const adopted = getAdoptedCatTypes();
  if (adopted.length > 0 && CAT_BREEDS[adopted[0]]) return adopted[0];
  return 'cheese';
}

function setPrimaryCatType(type) {
  if (officeCatState.primaryCat === type) return;
  officeCatState.primaryCat = type;
  saveOfficeCatState();
  if (!REMOTE) shareToApp();
}

function isCompanionCatEnabled() {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  return state.primaryCat !== 'none';
}

function getCatName(type) {
  const breed = CAT_BREEDS[type];
  if (!breed) return type;
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  return state.names?.[type] || breed.defaultName;
}

function getAdoptedCatTypes() {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adopted) return [];
  if (Array.isArray(state.adoptedCats) && state.adoptedCats.length > 0) {
    return [...new Set(state.adoptedCats)];
  }
  if (state.type) return [state.type];
  return [];
}

/** 가진 코인. 처음 설치하면 0개에서 시작한다(실제로 일한 만큼 모은다). 체험 화면만 상점을 눌러 볼 수 있게 넉넉히. */
function getCoins() {
  if (remoteShare && typeof remoteShare.coins === 'number') return remoteShare.coins;
  let v = null;
  try { v = localStorage.getItem(COIN_KEY); } catch { /* 저장소를 못 쓰면 처음 값 */ }
  if (v === null) return DEMO ? 100000 : 0;
  return parseInt(v, 10) || 0;
}

function addCoins(n, reason = '') {
  if (n <= 0) return;
  const cur = getCoins();
  const next = cur + n;
  localStorage.setItem(COIN_KEY, String(next));
  updateCoinDisplay();
  if (!REMOTE) shareToApp();
}

function spendCoins(n) {
  const cur = getCoins();
  if (cur < n) return false;
  localStorage.setItem(COIN_KEY, String(cur - n));
  updateCoinDisplay();
  if (!REMOTE) shareToApp();
  return true;
}

function updateCoinDisplay() {
  const coins = getCoins();
  const hudCoinsEl = $('hudCoins');
  if (hudCoinsEl) hudCoinsEl.textContent = coins.toLocaleString();
  const shopCoinsEl = $('shopCoinsTotal');
  if (shopCoinsEl) shopCoinsEl.textContent = coins.toLocaleString();
}

function getOwnedFurniture() {
  let list = [];
  if (remoteShare && Array.isArray(remoteShare.furniture)) {
    list = [...remoteShare.furniture];
  } else {
    try {
      list = JSON.parse(localStorage.getItem(FURNITURE_KEY) || '[]');
    } catch {
      list = [];
    }
  }
  // 기본 지급 아이템: turntable (LP 턴테이블) 및 theme_default (기본 배경) 항상 보유 상태 유지
  let changed = false;
  if (!list.includes('turntable')) { list.push('turntable'); changed = true; }
  if (!list.includes('theme_default')) { list.push('theme_default'); changed = true; }
  if (changed && !remoteShare) {
    try { localStorage.setItem(FURNITURE_KEY, JSON.stringify(list)); } catch {}
  }
  return list;
}

function isFurnitureOwned(id) {
  if (id === 'theme_default' || id === 'turntable') return true;
  return getOwnedFurniture().includes(id);
}

const FURNITURE_DISABLED_KEY = STORE_PREFIX + 'disabled_furniture';

function getDisabledFurniture() {
  if (remoteShare && Array.isArray(remoteShare.disabledFurniture)) {
    return remoteShare.disabledFurniture;
  }
  try {
    return JSON.parse(localStorage.getItem(FURNITURE_DISABLED_KEY) || '[]');
  } catch {
    return [];
  }
}

function setDisabledFurniture(list) {
  try {
    localStorage.setItem(FURNITURE_DISABLED_KEY, JSON.stringify([...new Set(list)]));
  } catch {}
  if (!REMOTE) shareToApp();
}

function isFurnitureEnabledGlobal() {
  return store.get('showFurniture', true);
}

function isCatsEnabledGlobal() {
  return store.get('showCats', true);
}

function isFurniturePlaced(id) {
  if (!isFurnitureOwned(id)) return false;
  if (!isFurnitureEnabledGlobal()) return false;
  const disabled = getDisabledFurniture();
  return !disabled.includes(id);
}

function isCatActive(type) {
  if (!isCatsEnabledGlobal()) return false;
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adopted) return false;
  const adopted = Array.isArray(state.adoptedCats) ? state.adoptedCats : (state.type ? [state.type] : []);
  if (!adopted.includes(type)) return false;
  const disabled = Array.isArray(state.disabledCats) ? state.disabledCats : [];
  return !disabled.includes(type);
}

function getShopItemName(id) {
  const item = SHOP_ITEMS.find((x) => x.id === id);
  if (!item) return id;
  return T(item.name, item.enName);
}

function toggleFurniturePlaced(id, place) {
  let disabled = getDisabledFurniture();
  if (place) {
    disabled = disabled.filter((x) => x !== id);
    store.set('showFurniture', true);
    showToast(T(`🛋️ [${getShopItemName(id)}]을(를) 사무실에 배치했습니다.`, `🛋️ Placed [${getShopItemName(id)}] in office.`), '🛋️');
    playRetroSound('buy');
  } else {
    if (!disabled.includes(id)) disabled.push(id);
    showToast(T(`📦 [${getShopItemName(id)}]을(를) 보관함에 넣었습니다.`, `📦 Stored [${getShopItemName(id)}] in inventory.`), '📦');
    playRetroSound('click');
  }
  setDisabledFurniture(disabled);
  renderShopModal();
  refreshSettings();
}

function toggleCatActive(type, active) {
  if (!officeCatState.disabledCats) officeCatState.disabledCats = [];
  const catObj = CAT_BREEDS[type];
  const catName = officeCatState.names?.[type] || catObj?.defaultName || type;
  if (active) {
    officeCatState.disabledCats = officeCatState.disabledCats.filter((x) => x !== type);
    store.set('showCats', true);
    showToast(T(`🐾 「${catName}」이(가) 사무실로 돌아와 활동합니다! 🐱`, `🐾 "${catName}" is back in the office! 🐱`), '🐱');
    playRetroSound('cat');
  } else {
    if (!officeCatState.disabledCats.includes(type)) {
      officeCatState.disabledCats.push(type);
    }
    showToast(T(`💤 「${catName}」이(가) 방에서 휴식을 취합니다.`, `💤 "${catName}" is resting now.`), '💤');
    playRetroSound('click');
  }
  saveOfficeCatState();
  if (!REMOTE) shareToApp();
  renderShopModal();
  refreshSettings();
}

function getCatAgeDays(type) {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adoptDates) state.adoptDates = {};
  if (!state.growthBonus) state.growthBonus = {};
  let adoptTs = state.adoptDates[type];
  if (!adoptTs) {
    adoptTs = Date.now();
    state.adoptDates[type] = adoptTs;
  }
  const daysPassed = Math.max(0, Math.floor((Date.now() - adoptTs) / 86400000));
  const bonus = typeof state.growthBonus[type] === 'number' ? state.growthBonus[type] : 0;
  return daysPassed + bonus;
}

function getCatGrowthStage(type) {
  const days = getCatAgeDays(type);
  if (days < 60) return 'baby';
  if (days < 120) return 'junior';
  return 'adult';
}

function getCatGrowthStageName(stage) {
  if (stage === 'baby') return T('🍼 아깽이', '🍼 Kitten');
  if (stage === 'junior') return T('⚡ 캣초딩', '⚡ Junior');
  return T('👑 성묘', '👑 Adult');
}

function setCatGrowthStage(type, targetStage) {
  if (!officeCatState.adoptDates) officeCatState.adoptDates = {};
  if (!officeCatState.growthBonus) officeCatState.growthBonus = {};
  const targetDays = targetStage === 'baby' ? 0 : targetStage === 'junior' ? 60 : 120;
  officeCatState.adoptDates[type] = Date.now() - targetDays * 86400000;
  officeCatState.growthBonus[type] = 0;
  saveOfficeCatState();
  if (!REMOTE) shareToApp();

  const breed = CAT_BREEDS[type];
  const catName = officeCatState.names?.[type] || breed?.defaultName || type;
  const stageName = getCatGrowthStageName(targetStage);
  showToast(T(`✨ 「${catName}」(이)가 ${stageName}(으)로 성장 단계를 변경했습니다!`, `✨ "${catName}" changed growth stage to ${stageName}!`), '🐾');
  playRetroSound('cat');
  renderShopModal();
}

function addCatGrowthBonus(type, days) {
  if (!officeCatState.growthBonus) officeCatState.growthBonus = {};
  const prevStage = getCatGrowthStage(type);
  officeCatState.growthBonus[type] = (officeCatState.growthBonus[type] || 0) + days;
  const newStage = getCatGrowthStage(type);
  saveOfficeCatState();
  if (!REMOTE) shareToApp();

  if (prevStage !== newStage) {
    const breed = CAT_BREEDS[type];
    const catName = officeCatState.names?.[type] || breed?.defaultName || type;
    const stageName = getCatGrowthStageName(newStage);
    playRetroSound('done');
    playRetroSound('cat');
    showToast(T(`🎉 축하합니다! 「${catName}」(이)가 쑥쑥 자라 ${stageName}(으)로 진화했습니다! ✨`, `🎉 Congratulations! "${catName}" grew into ${stageName}! ✨`), '🐱');
  }
}

function adoptCat(item) {
  const owned = getOwnedFurniture();
  // 필수 조건: 화장실과 식기 모두 소유
  if (item.reqItems && !item.reqItems.every((r) => owned.includes(r))) {
    playRetroSound('ask');
    showToast(T('🚨 고양이를 맞이하려면 먼저 [모래 화장실 🚽]과 [식기 & 물그릇 🥣]을 구매해주세요!', '🚨 Please buy the Litter Box 🚽 and Food Bowl 🥣 first!'), '🚨');
    return false;
  }
  if (!spendCoins(item.price)) {
    showToast(T(`코인이 부족합니다! (필요: 🪙 ${item.price} 코인)`, `Not enough coins! (Need: 🪙 ${item.price} coins)`), '🪙');
    return false;
  }
  if (!owned.includes(item.id)) {
    owned.push(item.id);
    localStorage.setItem(FURNITURE_KEY, JSON.stringify(owned));
  }
  if (!officeCatState.adoptedCats) officeCatState.adoptedCats = [];
  if (!officeCatState.adoptedCats.includes(item.catType)) {
    officeCatState.adoptedCats.push(item.catType);
  }
  if (Array.isArray(officeCatState.disabledCats)) {
    officeCatState.disabledCats = officeCatState.disabledCats.filter((x) => x !== item.catType);
  }
  if (!officeCatState.adoptDates) officeCatState.adoptDates = {};
  officeCatState.adoptDates[item.catType] = Date.now();
  if (!officeCatState.growthBonus) officeCatState.growthBonus = {};
  officeCatState.growthBonus[item.catType] = 0;

  officeCatState.adopted = true;
  store.set('showCats', true);
  saveOfficeCatState();
  if (!REMOTE) shareToApp();

  playRetroSound('cat');
  playRetroSound('done');
  spawnHearts(Math.round(logicalW / 2), WALL_H + 20);
  markQuest('first_cat_adopt');
  showToast(T(`🎉 축하합니다! 새로운 아깽이 「${item.catName}」(이)가 입주했습니다! 🍼💕`, `🎉 Welcome your new kitten "${item.catName}"! 🍼💕`), '🐱');
  renderShopModal();
  updateCoinDisplay();
  return true;
}

function buyFurniture(id) {
  const item = SHOP_ITEMS.find((x) => x.id === id);
  if (!item) return false;
  if (item.catType) {
    return adoptCat(item);
  }
  const owned = getOwnedFurniture();
  if (owned.includes(id)) return true;
  if (!spendCoins(item.price)) {
    showToast(T(`코인이 부족합니다! (필요: 🪙 ${item.price} 코인)`, `Not enough coins! (Need: 🪙 ${item.price} coins)`), '🪙');
    return false;
  }
  owned.push(id);
  localStorage.setItem(FURNITURE_KEY, JSON.stringify(owned));
  let disabled = getDisabledFurniture().filter((x) => x !== id);
  setDisabledFurniture(disabled);
  store.set('showFurniture', true);
  playRetroSound('buy');
  markQuest('first_furniture');
  if (isFurnitureOwned('cat_litter_box') && isFurnitureOwned('cat_food_bowl')) {
    markQuest('responsible_butler');
  }
  renderShopModal();
  updateCoinDisplay();
  if (!REMOTE) shareToApp();
  return true;
}

const SHOP_ITEMS = [
  // ── 🐾 고양이 필수 용품 ──
  {
    id: 'cat_litter_box',
    catGroup: 'pet',
    name: '모래 고양이 화장실',
    enName: 'Cat Litter Box',
    price: 60,
    icon: '🚽',
    desc: '먼지 없는 벤토나이트 모래 화장실. 응가(💩) 청소 시 +10 코인! ★ 고양이 입양 필수품',
    enDesc: 'Odor-free litter box. Clean poop for +10 coins! ★ Essential for cat adoption',
  },
  {
    id: 'cat_food_bowl',
    catGroup: 'pet',
    name: '식기 & 신선한 물그릇',
    enName: 'Food & Water Bowls',
    price: 50,
    icon: '🥣',
    desc: '오독오독 사료와 물그릇. 클릭하여 사료 리필 시 +5 코인! ★ 고양이 입양 필수품',
    enDesc: 'Kibble and fresh water bowls. Click to refill for +5 coins! ★ Essential for cat adoption',
  },

  // ── 🐱 고양이 분양 & 입양 (화장실과 식기 둘 다 소유해야 분양 가능!) ──
  {
    id: 'cat_adopt_cheese',
    catGroup: 'cat',
    catType: 'cheese',
    catName: '나비',
    name: '치즈태비 「나비」 입양',
    enName: 'Adopt Cheese Tabby "Nabi"',
    price: 120,
    icon: '🐱',
    desc: '애교 만점 호기심 대장! 책상과 모니터를 훌쩍 올라타며 골골송을 부릅니다. (화장실 & 식기 필요)',
    enDesc: 'Affectionate & curious! Climbs desks and monitors. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },
  {
    id: 'cat_adopt_tuxedo',
    catGroup: 'cat',
    catType: 'tuxedo',
    catName: '까망이',
    name: '턱시도 「까망이」 입양',
    enName: 'Adopt Tuxedo "Kkamang"',
    price: 150,
    icon: '🐱',
    desc: '하얀 양말을 신은 젠틀한 냥이. 개발자의 모니터 위를 가장 좋아합니다. (화장실 & 식기 필요)',
    enDesc: 'Gentleman cat with white socks. Loves sleeping on monitors. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },
  {
    id: 'cat_adopt_calico',
    catGroup: 'cat',
    catType: 'calico',
    catName: '미미',
    name: '삼색이 「미미」 입양',
    enName: 'Adopt Calico "Mimi"',
    price: 160,
    icon: '🐱',
    desc: '행운을 부르는 사랑스러운 삼색냥. 바닥을 신나게 우다다 뛰어다닙니다. (화장실 & 식기 필요)',
    enDesc: 'Brings good luck! Loves dashing around the office floor. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },
  {
    id: 'cat_adopt_white',
    catGroup: 'cat',
    catType: 'white',
    catName: '구름이',
    name: '터키시앙고라 「구름이」 입양',
    enName: 'Adopt White "Gureum"',
    price: 180,
    icon: '🐱',
    desc: '신비로운 오드아이를 가진 새하얀 고양이. 도도하면서도 쓰다듬기를 좋아합니다. (화장실 & 식기 필요)',
    enDesc: 'White fur with charming odd-eyes. Elegant and loves gentle pats. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },
  {
    id: 'cat_adopt_mackerel',
    catGroup: 'cat',
    catType: 'mackerel',
    catName: '호야',
    name: '고등어태비 「호야」 입양',
    enName: 'Adopt Mackerel Tabby "Hoya"',
    price: 170,
    icon: '🐱',
    desc: '영리하고 호기심 많은 토종 고등어냥. 책상 위를 날렵하게 뛰어넘습니다. (화장실 & 식기 필요)',
    enDesc: 'Smart & agile mackerel tabby. Loves jumping between desks. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },
  {
    id: 'cat_adopt_russian_blue',
    catGroup: 'cat',
    catType: 'russian_blue',
    catName: '라떼',
    name: '러시안블루 「라떼」 입양',
    enName: 'Adopt Russian Blue "Latte"',
    price: 200,
    icon: '🐱',
    desc: '은빛 털과 에메랄드 눈망울의 귀족 냥이. 조용히 집사 곁을 지킵니다. (화장실 & 식기 필요)',
    enDesc: 'Noble cat with silver-blue fur & emerald eyes. Stays quietly by your side. (Requires Litter Box & Bowls)',
    reqItems: ['cat_litter_box', 'cat_food_bowl'],
  },

  // ── 🍖 고양이 간식 & 소모품 (v1.9.4) ──
  {
    id: 'cat_churu',
    catGroup: 'treat',
    name: '🐟 프리미엄 츄르 간식',
    enName: 'Premium Churu Treat',
    price: 25,
    icon: '🐟',
    desc: '고양이들의 특급 영양 간식! 급여 시 모든 고양이에게 하트 폭발과 골골송, +50 보너스 성장치를 선물합니다.',
    enDesc: 'Beloved cat paste treat! Gives hearts, purrs, and +50 bonus growth points to all cats.',
  },
  {
    id: 'cat_catnip',
    catGroup: 'treat',
    name: '🌿 특급 캣닢 파우더',
    enName: 'Organic Catnip Powder',
    price: 30,
    icon: '🌿',
    desc: '은은한 캣닢 향기! 냥이들의 스트레스를 해소하고 기분 좋은 우다다를 유도합니다.',
    enDesc: 'Fragrant catnip powder! Relieves stress and induces joyful room dashes.',
  },

  // ── 🎨 사무실 인테리어 테마 (v1.9.4 / v1.9.19) ──
  {
    id: 'theme_default',
    catGroup: 'theme',
    name: '클래식 오피스 (기본 테마)',
    enName: 'Classic Office (Default)',
    price: 0,
    icon: '🏢',
    desc: '언제든 돌아올 수 있는 아늑하고 편안한 Claude Office의 기본 클래식 인테리어 배경.',
    enDesc: 'The cozy, classic default Claude Office interior background. Switch back anytime.',
  },
  {
    id: 'theme_cozy_wood',
    catGroup: 'theme',
    name: '따스한 우드 카페 테마',
    enName: 'Cozy Wood Cafe Theme',
    price: 200,
    icon: '☕',
    desc: '향긋한 커피 향이 어울리는 따뜻한 원목 브라운 벽면과 고급 마루 바닥재.',
    enDesc: 'Warm natural wood walls and parquet floor creating a peaceful cafe atmosphere.',
  },
  {
    id: 'theme_cyberpunk',
    catGroup: 'theme',
    name: '사이버펑크 네온 테마',
    enName: 'Cyberpunk Neon Theme',
    price: 250,
    icon: '🌆',
    desc: '심야 코딩 감성의 다크 바이올렛 벽지와 네온 사이언/마젠타 발광 그리드 바닥재.',
    enDesc: 'Dark violet cyber walls and glowing neon cyan/magenta grid flooring.',
  },
  {
    id: 'theme_hanok',
    catGroup: 'theme',
    name: '고즈넉한 한옥 테마',
    enName: 'Traditional Hanok Theme',
    price: 220,
    icon: '🏮',
    desc: '우아한 한지 창살 무늬 벽지와 기품 있는 대청마루 바닥재의 전통 한국식 오피스.',
    enDesc: 'Traditional Hanji wallpaper pattern and Korean wooden Daecheong floor.',
  },
  {
    id: 'theme_space',
    catGroup: 'theme',
    name: '스페이스 정거장 테마',
    enName: 'Space Station Theme',
    price: 260,
    icon: '🚀',
    desc: '우주선 조종석 느낌의 다크 네이비 메탈 패널과 푸른 LED 라인 인테리어.',
    enDesc: 'Sci-Fi spaceship dark navy metal panels and neon blue LED line interior.',
  },
  {
    id: 'theme_cherry_blossom',
    catGroup: 'theme',
    name: '화사한 벚꽃 엔딩 테마',
    enName: 'Cherry Blossom Theme',
    price: 240,
    icon: '🌸',
    desc: '살랑이는 봄바람과 벚꽃 잎이 흩날리는 듯한 로즈 플럼 벽면과 따뜻한 벚나무 원목 마루.',
    enDesc: 'Spring blossom ambiance with soft rose-plum walls and warm cherry-tinted oak floor.',
  },
  {
    id: 'theme_botanic_forest',
    catGroup: 'theme',
    name: '싱그러운 보타닉 포레스트 테마',
    enName: 'Botanic Forest Garden Theme',
    price: 230,
    icon: '🌿',
    desc: '울창한 숲속 식물원에 온 듯한 딥 에메랄드 벽면과 내추럴 오크 마루의 피톤치드 힐링 오피스.',
    enDesc: 'Deep emerald botanical walls and natural oak flooring creating an indoor plant sanctuary.',
  },
  {
    id: 'theme_sunset_ocean',
    catGroup: 'theme',
    name: '노을빛 오션 라운지 테마',
    enName: 'Sunset Ocean Lounge Theme',
    price: 250,
    icon: '🌅',
    desc: '황혼의 노을빛 오렌지와 심해 네이비가 어우러진 감성적인 휴양지 비치 라운지 인테리어.',
    enDesc: 'Romantic sunset gradient ambiance with twilight purple walls and coastal beach deck flooring.',
  },
  {
    id: 'theme_midnight_library',
    catGroup: 'theme',
    name: '고풍스러운 심야 도서관 테마',
    enName: 'Antique Midnight Library Theme',
    price: 260,
    icon: '📚',
    desc: '오래된 고서와 황동 램프가 어울리는 앤틱 마호가니 벽면과 품격 있는 다크 월넛 헤링본 바닥재.',
    enDesc: 'Antique mahogany walls with brass gold accents and rich dark walnut parquet flooring.',
  },
  {
    id: 'theme_pixel_arcade',
    catGroup: 'theme',
    name: '레트로 8비트 아케이드 테마',
    enName: 'Retro 8-Bit Arcade Theme',
    price: 270,
    icon: '👾',
    desc: '오락실 감성의 다크 바이올렛 벽지와 네온 퍼플 레이저 몰딩, 힙한 체커보드 타일 바닥재.',
    enDesc: 'Vintage arcade game room with dark purple walls, neon laser lines, and checkerboard tiles.',
  },
  {
    id: 'theme_nordic_snow',
    catGroup: 'theme',
    name: '포근한 북유럽 화이트 스노우 테마',
    enName: 'Nordic Cozy Snow Theme',
    price: 220,
    icon: '❄️',
    desc: '눈 덮인 북유럽 숲의 포근함! 쿨 슬레이트 그레이 벽면과 부드러운 애쉬 그레이 원목 바닥재.',
    enDesc: 'Minimalist Nordic winter style with cool slate gray walls and soft ash gray wood flooring.',
  },

  // ── 🎄 겨울 & 크리스마스 시즌 한정 (v1.9.4) ──
  {
    id: 'xmas_tree',
    catGroup: 'seasonal',
    name: '🎄 반짝이는 크리스마스 트리',
    enName: 'Sparkling Christmas Tree',
    price: 180,
    icon: '🎄',
    desc: '색색의 전구 불빛이 깜빡이며 선물 상자가 가득한 따뜻한 연말 크리스마스 트리.',
    enDesc: 'Christmas tree with twinkling fairy lights and colorful holiday gifts.',
  },
  {
    id: 'snow_globe',
    catGroup: 'seasonal',
    name: '🔮 낭만 스노우볼',
    enName: 'Winter Snow Globe',
    price: 90,
    icon: '🔮',
    desc: '흔들면 펄 눈송이가 아름답게 흩날리는 겨울 낭만 스노우볼 오브제.',
    enDesc: 'Shimmering winter snow globe with drifting pearl snowflakes inside.',
  },

  // ── 🧶 고양이 추가 놀이 용품 ──
  {
    id: 'cat_box',
    catGroup: 'pet',
    name: '마성의 택배 상자',
    enName: 'Amazon Courier Box',
    price: 35,
    icon: '📦',
    desc: '어떤 비싼 가구보다 좋아하는 마성의 택배 상자! 쏙 들어가서 얼굴만 빼꼼 내밉니다.',
    enDesc: 'Cats love cardboard boxes! Hides inside with ears poking out.',
  },
  {
    id: 'cat_scratch_post',
    catGroup: 'pet',
    name: '원목 기둥 스크래처',
    enName: 'Wooden Scratch Post',
    price: 45,
    icon: '🪵',
    desc: '앞발톱을 벅벅 긁으며 스트레스를 시원하게 푸는 고양이 필수 놀이기구.',
    enDesc: 'Satisfies scratching instincts to relieve feline stress.',
  },
  {
    id: 'cat_tower',
    catGroup: 'pet',
    name: '다단 원목 캣타워',
    enName: 'Multi-level Cat Tower',
    price: 220,
    icon: '🏰',
    desc: '고양이들의 지상 낙원! 캣타워 꼭대기 전망대에 올라가 사무실 전체를 내려다봅니다.',
    enDesc: 'The ultimate cat kingdom! Snoozes on top perch and oversees the office.',
  },

  // ── 🛋️ 오피스 인테리어 & 휴게 가구 ──
  {
    id: 'coffee_bar',
    catGroup: 'interior',
    name: '원두 에스프레소 머신 & 바',
    enName: 'Espresso Bar',
    price: 150,
    icon: '☕',
    desc: '갓 내린 원두 향이 솔솔! 클릭 시 따뜻한 커피를 내립니다.',
    enDesc: 'Fresh espresso bar for the office. Click to brew hot coffee.',
  },
  {
    id: 'vending_machine',
    catGroup: 'interior',
    name: '레트로 음료 자판기',
    enName: 'Retro Vending Machine',
    price: 180,
    icon: '🥤',
    desc: '시원한 캔음료와 에너지 드링크 가득. 클릭 시 덜컹 소리와 가끔 잔돈 코인 발견!',
    enDesc: 'Filled with cold drinks. Click to vend a can & occasionally find coins!',
  },
  {
    id: 'arcade_cabinet',
    catGroup: 'interior',
    name: '8비트 레트로 아케이드 오락기',
    enName: 'Retro Arcade Cabinet',
    price: 220,
    icon: '🕹️',
    desc: '휴식 시간에 스트리트 파이터 한 판! 클릭하면 신나는 8비트 게임 사운드가 울립니다.',
    enDesc: 'Take a quick gaming break! Click for nostalgic 8-bit sound effects.',
  },
  {
    id: 'tech_bookshelf',
    catGroup: 'interior',
    name: '개발 서적 서가',
    enName: 'Tech Bookshelf',
    price: 120,
    icon: '📚',
    desc: '클린 코드와 알고리즘 서적이 꽂혀 있어 집중력 향상! 클릭 시 책갈피 코인 발견.',
    enDesc: 'Clean Code classics to boost concentration. Click to find bookmark coins.',
  },
  {
    id: 'monstera_plant',
    catGroup: 'interior',
    name: '대형 몬스테라 관엽식물',
    enName: 'Monstera Plant',
    price: 80,
    icon: '🌿',
    desc: '공기 정화와 눈의 피로를 풀어주는 싱그러운 대형 화분.',
    enDesc: 'A lush green monstera pot to purify office air and refresh tired eyes.',
  },
  {
    id: 'lounge_sofa',
    catGroup: 'interior',
    name: '푹신한 패브릭 휴게 소파',
    enName: 'Lounge Sofa',
    price: 200,
    icon: '🛋️',
    desc: '휴식할 때 기분 좋게 쉴 수 있는 편안한 2인용 패브릭 소파. 고양이도 냥모나이트로 잡니다.',
    enDesc: 'A cozy fabric sofa for the team and cats to relax.',
  },
  {
    id: 'neon_sign',
    catGroup: 'interior',
    name: '사이버 네온사인 「CODE & CATS」',
    enName: 'Cyber Neon Sign',
    price: 140,
    icon: '💡',
    desc: '벽면을 화려하게 수놓는 사이버펑크 핑크&시안 네온사인! 클릭 시 눈부신 네온 애니메이션.',
    enDesc: 'Cyberpunk pink & cyan glowing neon sign on the wall. Click for vibrant neon glow.',
  },
  {
    id: 'aquarium',
    catGroup: 'interior',
    name: '열대어 네온 수조 & 어항',
    enName: 'Tropical Neon Aquarium',
    price: 170,
    icon: '🐠',
    desc: '헤엄치는 네온 테트라와 수초가 있는 물멍 힐링 수조. 클릭하여 먹이 주기 & 가끔 진주 코인 발견!',
    enDesc: 'Glowing aquarium with swimming neon tetras. Click to feed fish & occasionally find pearls!',
  },
  {
    id: 'server_rack',
    catGroup: 'interior',
    name: '엔터프라이즈 미니 서버 랙',
    enName: 'Mini Server Rack',
    price: 210,
    icon: '🖧',
    desc: '초당 수만 건의 요청을 처리하는 고성능 랙! 깜빡이는 LED와 쿨링팬. 클릭 시 정기 점검 보너스(+5🪙).',
    enDesc: 'High-performance 19-inch rack with blinking LEDs. Click for maintenance bonus (+5🪙).',
  },
  {
    id: 'coffee_table',
    catGroup: 'interior',
    name: '원목 티테이블 & 북유럽 러그',
    enName: 'Coffee Table & Rug',
    price: 90,
    icon: '🍵',
    desc: '휴게 소파와 완벽한 조화를 이루는 아늑한 라운지 테이블. 따뜻한 허브티와 매거진 구비.',
    enDesc: 'Cozy round coffee table with steaming herbal tea and magazines on a patterned rug.',
  },
  {
    id: 'turntable',
    catGroup: 'interior',
    name: '레트로 LP 턴테이블 & 스피커 (기본 제공)',
    enName: 'Vinyl Turntable & Speaker (Default)',
    price: 0,
    icon: '🎵',
    desc: '아날로그 감성의 LP 레코드 플레이어. 클릭 시 지지직- 편안한 로파이 코딩 비트가 흐릅니다.',
    enDesc: 'Analog vinyl turntable playing relaxing lofi coding beats with floating music notes.',
  },
  {
    id: 'bean_bag',
    catGroup: 'interior',
    name: '마약 빈백 힐링 쿠션',
    enName: 'Cozy Bean Bag',
    price: 110,
    icon: '🛋️',
    desc: '한번 누우면 일어날 수 없는 마성의 푹신한 빈백! 고양이와 직원이 가장 사랑하는 멍때리기 명당.',
    enDesc: 'Ultra-soft plush bean bag where employees and cats take restful naps.',
  },
  {
    id: 'cat_wheel',
    catGroup: 'pet',
    name: '원목 캣휠 런닝머신',
    enName: 'Wooden Cat Wheel',
    price: 190,
    icon: '🎡',
    desc: '무소음 베어링으로 쌩쌩 돌아가는 대형 캣휠! 우다다 에너지 방출 필수 운동기구.',
    enDesc: 'Whisper-quiet wooden running wheel for energetic cats to dash and stay fit.',
  },
  {
    id: 'cat_tunnel',
    catGroup: 'pet',
    name: '도넛 펠트 캣 터널',
    enName: 'Donut Felt Cat Tunnel',
    price: 85,
    icon: '🍩',
    desc: '바스락거리는 소리가 매력적인 둥근 펠트 터널. 숨바꼭질과 기습 장난을 치기 안성맞춤!',
    enDesc: 'Round donut-shaped felt tunnel with peek holes for playful hide-and-seek.',
  },
];

let curFurnitureBoxes = [];

// ── 가구별 픽셀아트 렌더링 ──


function drawNeonSign(x, y, t) {
  curFurnitureBoxes.push({
    id: 'neon_sign',
    x, y, w: 26, h: 12,
    name: T('💡 네온사인 「CODE & CATS」', '💡 Neon Sign "CODE & CATS"')
  });
  // 걸이 체인
  P(x + 4, y - 2, '#64748b'); P(x + 21, y - 2, '#64748b');
  // 아크릴 블랙 백패널
  R(x, y, 26, 12, '#090d16');
  R(x, y, 26, 1, '#1e293b'); R(x, y + 11, 26, 1, '#1e293b');

  // 사이버 네온 튜브: 시안 < > 괄호 & 핫핑크 CODE + 고양이 실루엣
  const pulse = tick(t, 350);
  const cyan = pulse ? '#38bdf8' : '#0284c7';
  const pink = pulse ? '#f43f5e' : '#be123c';
  const pinkHi = pulse ? '#fda4af' : '#fb7185';

  // 좌측 <
  P(x + 3, y + 4, cyan); P(x + 2, y + 5, cyan); P(x + 3, y + 6, cyan);
  // 우측 >
  P(x + 22, y + 4, cyan); P(x + 23, y + 5, cyan); P(x + 22, y + 6, cyan);

  // 중앙 핫핑크 CODE 글자 (픽셀 아트)
  // C
  R(x + 5, y + 4, 3, 1, pink); P(x + 5, y + 5, pink); R(x + 5, y + 6, 3, 1, pink);
  // O
  R(x + 9, y + 4, 3, 1, pink); P(x + 9, y + 5, pink); P(x + 11, y + 5, pink); R(x + 9, y + 6, 3, 1, pink);
  // D
  R(x + 13, y + 4, 2, 3, pink); P(x + 15, y + 5, pink);
  // E
  R(x + 17, y + 4, 3, 1, pink); P(x + 17, y + 5, pink); R(x + 17, y + 6, 3, 1, pink); P(x + 18, y + 5, pinkHi);

  // 미니 네온 하트
  P(x + 12, y + 8, '#f43f5e'); P(x + 14, y + 8, '#f43f5e'); P(x + 13, y + 9, '#fb7185');
}

function drawAquarium(x, y, t) {
  curFurnitureBoxes.push({
    id: 'aquarium',
    x, y, w: 20, h: 20,
    name: T('🐠 열대어 네온 수조 (클릭: 먹이주기 & 힐링)', '🐠 Tropical Neon Aquarium (Click: Feed fish)')
  });
  // 모던 블랙 상단 후드 & 하단 받침
  R(x, y, 20, 3, '#1e293b');
  R(x, y + 17, 20, 3, '#0f172a');
  // 유리 어항 수조 본체
  R(x + 1, y + 3, 18, 14, '#0284c7');
  R(x + 2, y + 4, 16, 12, '#0369a1');
  // 바닥 고운 모래 & 자갈
  R(x + 2, y + 14, 16, 2, '#d97706');
  P(x + 4, y + 15, '#b45309'); P(x + 10, y + 14, '#fde68a'); P(x + 14, y + 15, '#b45309');

  // 하늘거리는 수초
  const sway = tick(t, 600) ? 1 : 0;
  R(x + 3, y + 10, 2, 4, '#15803d'); P(x + 3 + sway, y + 8, '#22c55e');
  R(x + 15, y + 11, 2, 3, '#16a34a'); P(x + 15 - sway, y + 9, '#4ade80');

  // 뽀글뽀글 기포
  const bStep = Math.floor(t / 240) % 8;
  P(x + 8, y + 13 - bStep, 'rgba(255,255,255,0.7)');

  // 유영하는 네온 테트라 (파랑/빨강)
  const fx = x + 5 + Math.round(Math.sin(t / 650) * 4);
  const fdir = Math.cos(t / 650) >= 0 ? 1 : -1;
  P(fx, y + 7, '#38bdf8');
  P(fx + (fdir > 0 ? -1 : 1), y + 7, '#ef4444');

  // 골든 구피 (노랑)
  const gx = x + 11 + Math.round(Math.cos(t / 550) * 3);
  P(gx, y + 10, '#fbbf24'); P(gx + 1, y + 10, '#f59e0b');
}

function drawServerRack(x, y, t) {
  curFurnitureBoxes.push({
    id: 'server_rack',
    x, y, w: 14, h: 28,
    name: T('🖧 엔터프라이즈 미니 서버 랙', '🖧 Enterprise Mini Server Rack')
  });
  // 19인치 서버 랙 메탈 바디
  R(x, y, 14, 28, '#0f172a');
  R(x + 1, y + 1, 12, 26, '#1e293b');

  // 서버 유닛 슬롯 (1U, 2U 블록)
  for (let sy = y + 2; sy < y + 26; sy += 4) {
    R(x + 2, sy, 10, 3, '#334155');
    R(x + 2, sy + 3, 10, 1, '#0f172a');
  }

  // 깜빡이는 LED 매트릭스
  P(x + 3, y + 3, tick(t, 250) ? '#22c55e' : '#15803d');
  P(x + 5, y + 3, tick(t, 400) ? '#38bdf8' : '#0369a1');
  P(x + 3, y + 7, tick(t, 320) ? '#22c55e' : '#15803d');
  P(x + 5, y + 7, tick(t, 500) ? '#f59e0b' : '#b45309');
  P(x + 3, y + 11, tick(t, 180) ? '#22c55e' : '#15803d');
  P(x + 5, y + 11, tick(t, 300) ? '#38bdf8' : '#0369a1');
  P(x + 3, y + 15, tick(t, 450) ? '#22c55e' : '#15803d');
  P(x + 5, y + 15, tick(t, 600) ? '#22c55e' : '#15803d');
  P(x + 3, y + 19, tick(t, 350) ? '#22c55e' : '#15803d');
  P(x + 5, y + 19, tick(t, 220) ? '#38bdf8' : '#0369a1');

  // 강화유리 반사광
  if (tick(t, 1200)) R(x + 8, y + 2, 1, 24, 'rgba(255,255,255,0.18)');
}

function drawCoffeeTable(x, y, t) {
  curFurnitureBoxes.push({
    id: 'coffee_table',
    x, y, w: 16, h: 14,
    name: T('🍵 원목 티테이블 & 북유럽 러그 (티타임 휴식)', '🍵 Coffee Table & Nordic Rug (Tea Break)')
  });
  // 북유럽 스타일 패턴 러그
  R(x - 2, y + 3, 20, 11, '#3b4252');
  R(x - 3, y + 4, 1, 9, '#d8dee9');
  R(x + 18, y + 4, 1, 9, '#d8dee9');
  P(x + 1, y + 6, '#88c0d0'); P(x + 3, y + 7, '#81a1c1'); P(x + 14, y + 6, '#88c0d0');

  // 라운드 원목 테이블
  R(x + 1, y + 2, 14, 7, '#78350f');
  R(x + 2, y + 1, 12, 1, '#92400e');
  R(x + 3, y + 3, 10, 4, '#1e293b');
  P(x + 3, y + 9, '#451a03'); P(x + 12, y + 9, '#451a03');

  // 김 모락모락 허브티 머그잔
  R(x + 4, y + 2, 3, 3, '#ffffff');
  P(x + 5, y + 2, '#047857');
  P(x + 5, y, tick(t, 300) ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.3)');

  // 테크 매거진
  R(x + 9, y + 3, 4, 3, '#38bdf8');
  P(x + 10, y + 4, '#ffffff');
}


// ── 🎵 5곡 4분 플레이리스트 & 실시간 4대 악기 스택 오디오 엔진 (v1.9.11) ──

const LOFI_TRACKS = [
  // ─────────────────────────────────────────────────────────
  // [1] ☕ Midnight Coffee (Jazz Chillhop / 72 BPM / ~4:00)
  // ─────────────────────────────────────────────────────────
  {
    id: 1,
    name: 'Midnight Coffee ☕',
    enName: 'Midnight Coffee ☕',
    genre: 'Jazz Chillhop',
    tempo: 72,
    barDuration: 3333,
    totalBars: 72, // 72 * 3.333s = 240s (04:00)
    timbre: {
      chordOsc: 'sine',
      chordFilterType: 'lowpass',
      chordFilterFreq: 680,
      chordVol: 0.042,
      melodyOsc: 'triangle',
      melodyFilterType: 'lowpass',
      melodyFilterFreq: 1100,
      melodyVol: 0.035,
      vibratoFreq: 5.2,
      vibratoDepth: 3.5,
      bassOsc: 'sine',
      bassFilterFreq: 220,
      bassVol: 0.065,
      drumStyle: 'boombap',
      hasVinyl: true
    },
    sections: {
      intro: {
        name: '재즈 도입부 (Intro)',
        drumDensity: 0.35,
        chords: [
          [146.83, 174.61, 220.00, 261.63, 329.63], // Dm9
          [98.00, 174.61, 246.94, 329.63],          // G13
          [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
          [110.00, 174.61, 261.63, 329.63]          // Am7
        ],
        bass: [
          [[73.42, 0.0, 0.8]],
          [[49.00, 0.0, 0.8]],
          [[65.41, 0.0, 0.8]],
          [[55.00, 0.0, 0.8]]
        ],
        melody: [
          [[440.0, 0.0, 0.5], [523.25, 0.7, 0.4]],
          [[493.88, 0.0, 0.5], [587.33, 0.8, 0.5]],
          [[523.25, 0.0, 0.7], [659.25, 1.1, 0.5]],
          [[440.0, 0.0, 1.0]]
        ]
      },
      verseA: {
        name: '감미로운 재즈 테마 A (Verse)',
        drumDensity: 1.0,
        chords: [
          [146.83, 174.61, 220.00, 261.63, 329.63], // Dm9
          [98.00, 174.61, 246.94, 329.63],          // G13
          [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
          [110.00, 174.61, 261.63, 329.63],         // Am7
          [116.54, 146.83, 174.61, 220.00, 261.63], // Bbmaj7
          [110.00, 146.83, 185.00, 220.00],         // A7alt
          [146.83, 174.61, 220.00, 261.63],         // Dm7
          [82.41, 123.47, 164.81, 207.65]           // E7#9
        ],
        bass: [
          [[73.42, 0.0, 0.7], [110.00, 1.5, 0.4], [98.00, 2.3, 0.4]],
          [[49.00, 0.0, 0.7], [98.00, 1.5, 0.4], [87.31, 2.3, 0.4]],
          [[65.41, 0.0, 0.7], [98.00, 1.5, 0.4], [130.81, 2.3, 0.4]],
          [[55.00, 0.0, 0.7], [110.00, 1.5, 0.4], [130.81, 2.3, 0.4]],
          [[58.27, 0.0, 0.7], [87.31, 1.5, 0.4], [116.54, 2.3, 0.4]],
          [[55.00, 0.0, 0.7], [82.41, 1.5, 0.4], [110.00, 2.3, 0.4]],
          [[73.42, 0.0, 0.7], [110.00, 1.5, 0.4], [146.83, 2.3, 0.4]],
          [[82.41, 0.0, 0.7], [123.47, 1.5, 0.4], [164.81, 2.3, 0.4]]
        ],
        melody: [
          [[440.0, 0.0, 0.45], [523.25, 0.55, 0.4], [587.33, 1.1, 0.65], [659.25, 2.0, 0.45], [523.25, 2.5, 0.45]],
          [[493.88, 0.0, 0.5], [587.33, 0.7, 0.45], [659.25, 1.25, 0.55], [783.99, 2.0, 0.55], [587.33, 2.6, 0.4]],
          [[523.25, 0.0, 0.6], [493.88, 0.8, 0.4], [440.0, 1.25, 0.45], [392.0, 1.8, 0.55], [523.25, 2.5, 0.45]],
          [[440.0, 0.0, 0.55], [392.0, 0.7, 0.45], [329.63, 1.25, 0.55], [440.0, 2.0, 0.8]],
          [[466.16, 0.0, 0.5], [523.25, 0.6, 0.45], [587.33, 1.2, 0.6], [659.25, 2.1, 0.45], [698.46, 2.6, 0.45]],
          [[739.99, 0.0, 0.6], [659.25, 0.8, 0.45], [587.33, 1.3, 0.5], [523.25, 1.9, 0.5], [440.0, 2.5, 0.5]],
          [[587.33, 0.0, 0.6], [523.25, 0.7, 0.45], [440.0, 1.3, 0.5], [392.0, 1.9, 0.5], [329.63, 2.5, 0.6]],
          [[440.0, 0.0, 0.7], [392.0, 0.8, 0.5], [440.0, 1.5, 0.9]]
        ]
      },
      chorusB: {
        name: '감성 코러스 B (Hook)',
        drumDensity: 1.15,
        chords: [
          [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
          [123.47, 164.81, 196.00, 246.94],         // Bm7b5
          [110.00, 146.83, 174.61, 220.00],         // Am7
          [98.00, 146.83, 196.00, 246.94],          // G7
          [87.31, 130.81, 174.61, 220.00],          // Fmaj7
          [82.41, 123.47, 164.81, 196.00],          // Em7
          [73.42, 110.00, 146.83, 174.61],          // Dm7
          [98.00, 146.83, 196.00, 246.94]           // G7sus4
        ],
        bass: [
          [[65.41, 0.0, 0.7], [98.00, 1.5, 0.4], [130.81, 2.3, 0.4]],
          [[61.74, 0.0, 0.7], [98.00, 1.5, 0.4], [123.47, 2.3, 0.4]],
          [[55.00, 0.0, 0.7], [82.41, 1.5, 0.4], [110.00, 2.3, 0.4]],
          [[49.00, 0.0, 0.7], [73.42, 1.5, 0.4], [98.00, 2.3, 0.4]],
          [[43.65, 0.0, 0.7], [65.41, 1.5, 0.4], [87.31, 2.3, 0.4]],
          [[41.20, 0.0, 0.7], [61.74, 1.5, 0.4], [82.41, 2.3, 0.4]],
          [[36.71, 0.0, 0.7], [55.00, 1.5, 0.4], [73.42, 2.3, 0.4]],
          [[49.00, 0.0, 0.7], [73.42, 1.5, 0.4], [98.00, 2.3, 0.4]]
        ],
        melody: [
          [[659.25, 0.0, 0.6], [783.99, 0.7, 0.45], [880.00, 1.3, 0.7], [783.99, 2.1, 0.45], [659.25, 2.6, 0.45]],
          [[739.99, 0.0, 0.55], [659.25, 0.65, 0.45], [587.33, 1.25, 0.6], [493.88, 2.0, 0.6]],
          [[523.25, 0.0, 0.6], [587.33, 0.7, 0.45], [659.25, 1.3, 0.7], [587.33, 2.1, 0.45], [523.25, 2.6, 0.45]],
          [[493.88, 0.0, 0.6], [440.0, 0.7, 0.45], [392.0, 1.3, 0.6], [329.63, 2.0, 0.6]],
          [[440.0, 0.0, 0.6], [523.25, 0.7, 0.45], [587.33, 1.3, 0.7], [659.25, 2.1, 0.45], [523.25, 2.6, 0.45]],
          [[493.88, 0.0, 0.6], [440.0, 0.7, 0.45], [392.0, 1.3, 0.6], [329.63, 2.0, 0.6]],
          [[349.23, 0.0, 0.6], [440.0, 0.7, 0.45], [523.25, 1.3, 0.6], [587.33, 2.0, 0.5]],
          [[493.88, 0.0, 0.7], [440.0, 0.8, 0.5], [392.0, 1.5, 0.9]]
        ]
      },
      bridgeC: {
        name: '감미로운 브릿지 C (Bridge)',
        drumDensity: 0.85,
        chords: [
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [130.81, 164.81, 196.00, 246.94], // C7
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [146.83, 174.61, 220.00, 293.66], // Dm9
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [130.81, 164.81, 196.00, 246.94], // C7
          [110.00, 146.83, 185.00, 220.00], // A7
          [98.00, 146.83, 196.00, 246.94]   // G7
        ],
        bass: [
          [[58.27, 0.0, 0.8], [87.31, 1.5, 0.4]],
          [[65.41, 0.0, 0.8], [98.00, 1.5, 0.4]],
          [[73.42, 0.0, 0.8], [110.00, 1.5, 0.4]],
          [[73.42, 0.0, 0.8], [146.83, 1.5, 0.4]],
          [[58.27, 0.0, 0.8], [87.31, 1.5, 0.4]],
          [[65.41, 0.0, 0.8], [98.00, 1.5, 0.4]],
          [[55.00, 0.0, 0.8], [82.41, 1.5, 0.4]],
          [[49.00, 0.0, 0.8], [73.42, 1.5, 0.4]]
        ],
        melody: [
          [[587.33, 0.0, 0.6], [659.25, 0.8, 0.45], [698.46, 1.4, 0.8], [659.25, 2.3, 0.45]],
          [[659.25, 0.0, 0.6], [587.33, 0.8, 0.45], [523.25, 1.4, 0.8], [493.88, 2.3, 0.45]],
          [[587.33, 0.0, 0.8], [440.0, 1.2, 0.5], [523.25, 1.8, 0.5], [587.33, 2.4, 0.6]],
          [[659.25, 0.0, 0.8], [587.33, 1.2, 0.5], [523.25, 1.8, 0.5], [440.0, 2.4, 0.6]],
          [[466.16, 0.0, 0.6], [523.25, 0.8, 0.45], [587.33, 1.4, 0.8], [659.25, 2.3, 0.45]],
          [[783.99, 0.0, 0.7], [698.46, 0.8, 0.45], [659.25, 1.4, 0.7], [587.33, 2.2, 0.5]],
          [[554.37, 0.0, 0.7], [659.25, 0.8, 0.45], [739.99, 1.4, 0.8]],
          [[493.88, 0.0, 0.8], [440.0, 1.0, 0.5], [392.0, 1.6, 0.9]]
        ]
      },
      outro: {
        name: '여운 아웃트로 (Outro)',
        drumDensity: 0.35,
        chords: [
          [146.83, 174.61, 220.00, 261.63, 329.63], // Dm9
          [98.00, 174.61, 246.94, 329.63],          // G13
          [130.81, 164.81, 196.00, 246.94, 293.66], // Cmaj9
          [146.83, 174.61, 220.00, 261.63, 329.63]  // Dm9
        ],
        bass: [
          [[73.42, 0.0, 1.0]],
          [[49.00, 0.0, 1.0]],
          [[65.41, 0.0, 1.0]],
          [[73.42, 0.0, 1.2]]
        ],
        melody: [
          [[523.25, 0.0, 0.8], [440.0, 1.0, 0.6]],
          [[493.88, 0.0, 0.8], [392.0, 1.0, 0.6]],
          [[440.0, 0.0, 0.8], [329.63, 1.0, 0.6]],
          [[293.66, 0.0, 1.8]]
        ]
      }
    },
    arrangement: [
      { sec: 'intro', bars: 4 },
      { sec: 'verseA', bars: 8 },
      { sec: 'verseA', bars: 8 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'verseA', bars: 8 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'bridgeC', bars: 8 },
      { sec: 'verseA', bars: 8 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'outro', bars: 4 }
    ]
  },

  // ─────────────────────────────────────────────────────────
  // [2] 🌆 City Neon Drive (80s Synthwave / 116 BPM / ~4:00)
  // ─────────────────────────────────────────────────────────
  {
    id: 2,
    name: 'City Neon Drive 🌆',
    enName: 'City Neon Drive 🌆',
    genre: '80s Synthwave',
    tempo: 116,
    barDuration: 2068,
    totalBars: 116, // 116 * 2.068s = 239.8s (04:00)
    timbre: {
      chordOsc: 'sawtooth',
      chordFilterType: 'lowpass',
      chordFilterFreq: 1400,
      chordFilterQ: 1.8,
      chordVol: 0.038,
      melodyOsc: 'sawtooth',
      melodyFilterType: 'lowpass',
      melodyFilterFreq: 2400,
      melodyVol: 0.045,
      vibratoFreq: 6.0,
      vibratoDepth: 4.5,
      bassOsc: 'sawtooth',
      bassFilterFreq: 420,
      bassFilterQ: 2.5,
      bassVol: 0.075,
      drumStyle: 'synthwave',
      hasVinyl: false
    },
    sections: {
      intro: {
        name: '네온 도입부 (Intro)',
        drumDensity: 0.5,
        chords: [
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [130.81, 164.81, 196.00, 246.94], // C
          [110.00, 146.83, 174.61, 220.00]  // Am
        ],
        bass: [
          [[73.42, 0.0, 0.2], [73.42, 0.25, 0.2], [73.42, 0.5, 0.2], [73.42, 0.75, 0.2], [73.42, 1.0, 0.2], [73.42, 1.25, 0.2], [73.42, 1.5, 0.2], [73.42, 1.75, 0.2]],
          [[58.27, 0.0, 0.2], [58.27, 0.25, 0.2], [58.27, 0.5, 0.2], [58.27, 0.75, 0.2], [58.27, 1.0, 0.2], [58.27, 1.25, 0.2], [58.27, 1.5, 0.2], [58.27, 1.75, 0.2]],
          [[65.41, 0.0, 0.2], [65.41, 0.25, 0.2], [65.41, 0.5, 0.2], [65.41, 0.75, 0.2], [65.41, 1.0, 0.2], [65.41, 1.25, 0.2], [65.41, 1.5, 0.2], [65.41, 1.75, 0.2]],
          [[55.00, 0.0, 0.2], [55.00, 0.25, 0.2], [55.00, 0.5, 0.2], [55.00, 0.75, 0.2], [55.00, 1.0, 0.2], [55.00, 1.25, 0.2], [55.00, 1.5, 0.2], [55.00, 1.75, 0.2]]
        ],
        melody: [
          [[587.33, 0.0, 0.8]],
          [[466.16, 0.0, 0.8]],
          [[523.25, 0.0, 0.8]],
          [[440.0, 0.0, 0.8]]
        ]
      },
      verseA: {
        name: '질주 메인 드라이브 A (Verse)',
        drumDensity: 1.0,
        chords: [
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [130.81, 164.81, 196.00, 246.94], // C
          [110.00, 146.83, 174.61, 220.00], // Am
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [98.00, 146.83, 174.61, 220.00],  // Gm7
          [110.00, 146.83, 185.00, 220.00]  // A7
        ],
        bass: [
          [[73.42, 0.0, 0.2], [73.42, 0.25, 0.2], [73.42, 0.5, 0.2], [73.42, 0.75, 0.2], [73.42, 1.0, 0.2], [73.42, 1.25, 0.2], [73.42, 1.5, 0.2], [73.42, 1.75, 0.2]],
          [[58.27, 0.0, 0.2], [58.27, 0.25, 0.2], [58.27, 0.5, 0.2], [58.27, 0.75, 0.2], [58.27, 1.0, 0.2], [58.27, 1.25, 0.2], [58.27, 1.5, 0.2], [58.27, 1.75, 0.2]],
          [[65.41, 0.0, 0.2], [65.41, 0.25, 0.2], [65.41, 0.5, 0.2], [65.41, 0.75, 0.2], [65.41, 1.0, 0.2], [65.41, 1.25, 0.2], [65.41, 1.5, 0.2], [65.41, 1.75, 0.2]],
          [[55.00, 0.0, 0.2], [55.00, 0.25, 0.2], [55.00, 0.5, 0.2], [55.00, 0.75, 0.2], [55.00, 1.0, 0.2], [55.00, 1.25, 0.2], [55.00, 1.5, 0.2], [55.00, 1.75, 0.2]],
          [[73.42, 0.0, 0.2], [73.42, 0.25, 0.2], [73.42, 0.5, 0.2], [73.42, 0.75, 0.2], [73.42, 1.0, 0.2], [73.42, 1.25, 0.2], [73.42, 1.5, 0.2], [73.42, 1.75, 0.2]],
          [[58.27, 0.0, 0.2], [58.27, 0.25, 0.2], [58.27, 0.5, 0.2], [58.27, 0.75, 0.2], [58.27, 1.0, 0.2], [58.27, 1.25, 0.2], [58.27, 1.5, 0.2], [58.27, 1.75, 0.2]],
          [[49.00, 0.0, 0.2], [49.00, 0.25, 0.2], [49.00, 0.5, 0.2], [49.00, 0.75, 0.2], [49.00, 1.0, 0.2], [49.00, 1.25, 0.2], [49.00, 1.5, 0.2], [49.00, 1.75, 0.2]],
          [[55.00, 0.0, 0.2], [55.00, 0.25, 0.2], [55.00, 0.5, 0.2], [55.00, 0.75, 0.2], [55.00, 1.0, 0.2], [55.00, 1.25, 0.2], [55.00, 1.5, 0.2], [55.00, 1.75, 0.2]]
        ],
        melody: [
          [[587.33, 0.0, 0.45], [659.25, 0.5, 0.4], [587.33, 1.0, 0.4], [523.25, 1.5, 0.4]],
          [[466.16, 0.0, 0.45], [523.25, 0.5, 0.4], [587.33, 1.0, 0.4], [698.46, 1.5, 0.45]],
          [[659.25, 0.0, 0.5], [587.33, 0.5, 0.4], [523.25, 1.0, 0.4], [440.0, 1.5, 0.4]],
          [[440.0, 0.0, 0.7], [392.0, 0.8, 0.4], [440.0, 1.4, 0.6]],
          [[587.33, 0.0, 0.45], [659.25, 0.5, 0.4], [698.46, 1.0, 0.4], [783.99, 1.5, 0.45]],
          [[880.00, 0.0, 0.5], [783.99, 0.5, 0.4], [698.46, 1.0, 0.4], [587.33, 1.5, 0.4]],
          [[523.25, 0.0, 0.5], [587.33, 0.5, 0.4], [659.25, 1.0, 0.4], [523.25, 1.5, 0.4]],
          [[554.37, 0.0, 0.7], [659.25, 0.8, 0.4], [739.99, 1.3, 0.7]]
        ]
      },
      chorusB: {
        name: '화려한 신스웨이브 코러스 B (Hook)',
        drumDensity: 1.25,
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [130.81, 164.81, 196.00, 261.63], // C
          [146.83, 174.61, 220.00, 293.66], // Dm
          [116.54, 146.83, 174.61, 220.00], // Bb
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [130.81, 164.81, 196.00, 261.63], // C
          [116.54, 146.83, 174.61, 220.00], // Bb
          [130.81, 164.81, 196.00, 246.94]  // C
        ],
        bass: [
          [[87.31, 0.0, 0.2], [87.31, 0.25, 0.2], [87.31, 0.5, 0.2], [87.31, 0.75, 0.2], [87.31, 1.0, 0.2], [87.31, 1.25, 0.2], [87.31, 1.5, 0.2], [87.31, 1.75, 0.2]],
          [[65.41, 0.0, 0.2], [65.41, 0.25, 0.2], [65.41, 0.5, 0.2], [65.41, 0.75, 0.2], [65.41, 1.0, 0.2], [65.41, 1.25, 0.2], [65.41, 1.5, 0.2], [65.41, 1.75, 0.2]],
          [[73.42, 0.0, 0.2], [73.42, 0.25, 0.2], [73.42, 0.5, 0.2], [73.42, 0.75, 0.2], [73.42, 1.0, 0.2], [73.42, 1.25, 0.2], [73.42, 1.5, 0.2], [73.42, 1.75, 0.2]],
          [[58.27, 0.0, 0.2], [58.27, 0.25, 0.2], [58.27, 0.5, 0.2], [58.27, 0.75, 0.2], [58.27, 1.0, 0.2], [58.27, 1.25, 0.2], [58.27, 1.5, 0.2], [58.27, 1.75, 0.2]],
          [[87.31, 0.0, 0.2], [87.31, 0.25, 0.2], [87.31, 0.5, 0.2], [87.31, 0.75, 0.2], [87.31, 1.0, 0.2], [87.31, 1.25, 0.2], [87.31, 1.5, 0.2], [87.31, 1.75, 0.2]],
          [[65.41, 0.0, 0.2], [65.41, 0.25, 0.2], [65.41, 0.5, 0.2], [65.41, 0.75, 0.2], [65.41, 1.0, 0.2], [65.41, 1.25, 0.2], [65.41, 1.5, 0.2], [65.41, 1.75, 0.2]],
          [[58.27, 0.0, 0.2], [58.27, 0.25, 0.2], [58.27, 0.5, 0.2], [58.27, 0.75, 0.2], [58.27, 1.0, 0.2], [58.27, 1.25, 0.2], [58.27, 1.5, 0.2], [58.27, 1.75, 0.2]],
          [[65.41, 0.0, 0.2], [65.41, 0.25, 0.2], [65.41, 0.5, 0.2], [65.41, 0.75, 0.2], [65.41, 1.0, 0.2], [65.41, 1.25, 0.2], [65.41, 1.5, 0.2], [65.41, 1.75, 0.2]]
        ],
        melody: [
          [[880.00, 0.0, 0.6], [783.99, 0.5, 0.4], [698.46, 1.0, 0.4], [659.25, 1.4, 0.5]],
          [[659.25, 0.0, 0.6], [587.33, 0.5, 0.4], [523.25, 1.0, 0.4], [440.0, 1.4, 0.5]],
          [[587.33, 0.0, 0.6], [659.25, 0.5, 0.4], [698.46, 1.0, 0.4], [880.0, 1.4, 0.6]],
          [[783.99, 0.0, 0.7], [698.46, 0.7, 0.4], [659.25, 1.3, 0.7]],
          [[880.00, 0.0, 0.6], [783.99, 0.5, 0.4], [987.77, 1.0, 0.4], [880.0, 1.4, 0.6]],
          [[1046.50, 0.0, 0.7], [880.0, 0.7, 0.4], [783.99, 1.3, 0.6]],
          [[698.46, 0.0, 0.6], [783.99, 0.5, 0.4], [880.00, 1.0, 0.4], [698.46, 1.4, 0.5]],
          [[783.99, 0.0, 0.7], [698.46, 0.7, 0.4], [659.25, 1.3, 0.7]]
        ]
      },
      bridgeC: {
        name: '신스 브릿지 하프타임 C (Bridge)',
        drumDensity: 0.75,
        chords: [
          [116.54, 146.83, 174.61, 220.00], // Bb
          [130.81, 164.81, 196.00, 246.94], // C
          [146.83, 174.61, 220.00, 261.63], // Dm
          [110.00, 146.83, 174.61, 220.00]  // Am
        ],
        bass: [
          [[58.27, 0.0, 0.8], [58.27, 1.0, 0.8]],
          [[65.41, 0.0, 0.8], [65.41, 1.0, 0.8]],
          [[73.42, 0.0, 0.8], [73.42, 1.0, 0.8]],
          [[55.00, 0.0, 0.8], [55.00, 1.0, 0.8]]
        ],
        melody: [
          [[466.16, 0.0, 0.7], [523.25, 0.5, 0.4], [587.33, 1.0, 0.6]],
          [[523.25, 0.0, 0.7], [587.33, 0.5, 0.4], [659.25, 1.0, 0.6]],
          [[698.46, 0.0, 0.7], [783.99, 0.5, 0.4], [880.00, 1.0, 0.8]],
          [[783.99, 0.0, 0.8], [698.46, 0.7, 0.4], [659.25, 1.2, 0.7]]
        ]
      },
      outro: {
        name: '고속도로 아웃트로 (Outro)',
        drumDensity: 0.5,
        chords: [
          [146.83, 174.61, 220.00, 261.63], // Dm
          [116.54, 146.83, 174.61, 220.00], // Bb
          [130.81, 164.81, 196.00, 246.94], // C
          [146.83, 174.61, 220.00, 261.63]  // Dm
        ],
        bass: [
          [[73.42, 0.0, 0.8]],
          [[58.27, 0.0, 0.8]],
          [[65.41, 0.0, 0.8]],
          [[73.42, 0.0, 1.5]]
        ],
        melody: [
          [[587.33, 0.0, 0.8], [440.0, 1.0, 0.6]],
          [[466.16, 0.0, 0.8], [392.0, 1.0, 0.6]],
          [[523.25, 0.0, 0.8], [440.0, 1.0, 0.6]],
          [[587.33, 0.0, 1.6]]
        ]
      }
    },
    arrangement: [
      { sec: 'intro', bars: 6 },
      { sec: 'verseA', bars: 16 },
      { sec: 'chorusB', bars: 16 },
      { sec: 'verseA', bars: 16 },
      { sec: 'chorusB', bars: 16 },
      { sec: 'bridgeC', bars: 16 },
      { sec: 'chorusB', bars: 16 },
      { sec: 'outro', bars: 16 }
    ]
  },

  // ─────────────────────────────────────────────────────────
  // [3] 🌿 Sunny Bossa (Acoustic Bossanova / 122 BPM / ~4:00)
  // ─────────────────────────────────────────────────────────
  {
    id: 3,
    name: 'Sunny Bossa 🌿',
    enName: 'Sunny Bossa 🌿',
    genre: 'Acoustic Bossa Nova',
    tempo: 122,
    barDuration: 2620,
    totalBars: 92, // 92 * 2.620s = 241s (04:01)
    timbre: {
      chordOsc: 'triangle',
      chordFilterType: 'bandpass',
      chordFilterFreq: 950,
      chordFilterQ: 1.5,
      chordStrum: 0.045, // 나일론 기타 스트럼 느낌
      chordVol: 0.045,
      melodyOsc: 'sine',
      melodyFilterType: 'lowpass',
      melodyFilterFreq: 1400,
      melodyVol: 0.038,
      vibratoFreq: 4.8,
      vibratoDepth: 2.5,
      bassOsc: 'triangle',
      bassFilterFreq: 280,
      bassVol: 0.065,
      drumStyle: 'bossanova',
      hasVinyl: false
    },
    sections: {
      intro: {
        name: '아침 테라스 도입부 (Intro)',
        drumDensity: 0.4,
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [220.00, 261.63, 329.63, 392.00], // Am7
          [196.00, 233.08, 293.66, 349.23]  // Gm7
        ],
        bass: [
          [[87.31, 0.0, 0.6], [130.81, 1.3, 0.5]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.5]],
          [[110.00, 0.0, 0.6], [164.81, 1.3, 0.5]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.5]]
        ],
        melody: [
          [[523.25, 0.0, 0.5], [659.25, 0.8, 0.4]],
          [[587.33, 0.0, 0.5], [698.46, 0.8, 0.4]],
          [[659.25, 0.0, 0.6], [783.99, 0.8, 0.5]],
          [[587.33, 0.0, 0.8]]
        ]
      },
      verseA: {
        name: '살랑살랑 보사 테마 A (Verse)',
        drumDensity: 1.0,
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [220.00, 261.63, 329.63, 392.00], // Am7
          [146.83, 185.00, 220.00, 277.18], // D7b9
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [130.81, 164.81, 196.00, 233.08], // C7
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [130.81, 164.81, 196.00, 261.63]  // C9sus4
        ],
        bass: [
          [[87.31, 0.0, 0.6], [130.81, 1.3, 0.4], [116.54, 2.0, 0.3]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.4], [130.81, 2.0, 0.3]],
          [[110.00, 0.0, 0.6], [164.81, 1.3, 0.4], [146.83, 2.0, 0.3]],
          [[73.42, 0.0, 0.6], [110.00, 1.3, 0.4], [98.00, 2.0, 0.3]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.4], [130.81, 2.0, 0.3]],
          [[65.41, 0.0, 0.6], [98.00, 1.3, 0.4], [87.31, 2.0, 0.3]],
          [[87.31, 0.0, 0.6], [130.81, 1.3, 0.4], [116.54, 2.0, 0.3]],
          [[65.41, 0.0, 0.6], [98.00, 1.3, 0.4], [130.81, 2.0, 0.3]]
        ],
        melody: [
          [[659.25, 0.0, 0.45], [587.33, 0.6, 0.35], [523.25, 1.2, 0.5], [659.25, 1.8, 0.4]],
          [[587.33, 0.0, 0.45], [523.25, 0.6, 0.35], [466.16, 1.2, 0.5], [587.33, 1.8, 0.4]],
          [[523.25, 0.0, 0.45], [440.0, 0.6, 0.35], [392.0, 1.2, 0.5], [523.25, 1.8, 0.4]],
          [[739.99, 0.0, 0.6], [659.25, 0.7, 0.35], [587.33, 1.3, 0.6]],
          [[587.33, 0.0, 0.45], [523.25, 0.6, 0.35], [466.16, 1.2, 0.5], [440.0, 1.8, 0.4]],
          [[392.0, 0.0, 0.5], [466.16, 0.6, 0.35], [523.25, 1.2, 0.5], [587.33, 1.8, 0.4]],
          [[523.25, 0.0, 0.6], [440.0, 0.7, 0.4], [349.23, 1.3, 0.7]],
          [[392.0, 0.0, 0.6], [440.0, 0.7, 0.4], [523.25, 1.3, 0.8]]
        ]
      },
      chorusB: {
        name: '햇살 가득 보사 코러스 B (Hook)',
        drumDensity: 1.15,
        chords: [
          [220.00, 261.63, 329.63, 392.00], // Am7
          [146.83, 185.00, 220.00, 261.63], // D7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [130.81, 164.81, 196.00, 233.08], // C7
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [116.54, 146.83, 174.61, 220.00], // Bbmaj7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [130.81, 164.81, 196.00, 261.63]  // C7
        ],
        bass: [
          [[110.00, 0.0, 0.6], [164.81, 1.3, 0.4]],
          [[73.42, 0.0, 0.6], [110.00, 1.3, 0.4]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.4]],
          [[65.41, 0.0, 0.6], [98.00, 1.3, 0.4]],
          [[87.31, 0.0, 0.6], [130.81, 1.3, 0.4]],
          [[58.27, 0.0, 0.6], [87.31, 1.3, 0.4]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.4]],
          [[65.41, 0.0, 0.6], [130.81, 1.3, 0.5]]
        ],
        melody: [
          [[783.99, 0.0, 0.5], [698.46, 0.5, 0.35], [659.25, 1.0, 0.5], [587.33, 1.6, 0.4]],
          [[739.99, 0.0, 0.6], [587.33, 0.6, 0.4], [523.25, 1.2, 0.6]],
          [[698.46, 0.0, 0.5], [659.25, 0.5, 0.35], [587.33, 1.0, 0.5], [523.25, 1.6, 0.4]],
          [[659.25, 0.0, 0.6], [523.25, 0.6, 0.4], [466.16, 1.2, 0.6]],
          [[659.25, 0.0, 0.5], [587.33, 0.5, 0.35], [523.25, 1.0, 0.5], [440.0, 1.6, 0.4]],
          [[587.33, 0.0, 0.6], [466.16, 0.6, 0.4], [392.0, 1.2, 0.6]],
          [[440.0, 0.0, 0.5], [523.25, 0.6, 0.4], [587.33, 1.2, 0.6]],
          [[523.25, 0.0, 0.8], [440.0, 0.8, 0.5], [349.23, 1.4, 0.9]]
        ]
      },
      bridgeC: {
        name: '감성 마이너 브릿지 C (Bridge)',
        drumDensity: 0.8,
        chords: [
          [146.83, 174.61, 220.00, 261.63], // Dm7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [110.00, 146.83, 185.00, 220.00], // A7
          [146.83, 174.61, 220.00, 261.63]  // Dm7
        ],
        bass: [
          [[73.42, 0.0, 0.6], [110.00, 1.3, 0.4]],
          [[98.00, 0.0, 0.6], [146.83, 1.3, 0.4]],
          [[55.00, 0.0, 0.6], [110.00, 1.3, 0.4]],
          [[73.42, 0.0, 0.6], [146.83, 1.3, 0.5]]
        ],
        melody: [
          [[587.33, 0.0, 0.6], [659.25, 0.7, 0.4], [698.46, 1.3, 0.7]],
          [[698.46, 0.0, 0.6], [659.25, 0.7, 0.4], [587.33, 1.3, 0.7]],
          [[554.37, 0.0, 0.6], [659.25, 0.7, 0.4], [739.99, 1.3, 0.7]],
          [[587.33, 0.0, 0.8], [440.0, 0.9, 0.5], [293.66, 1.5, 0.9]]
        ]
      },
      outro: {
        name: '나른한 오후 아웃트로 (Outro)',
        drumDensity: 0.35,
        chords: [
          [174.61, 220.00, 261.63, 329.63], // Fmaj7
          [196.00, 233.08, 293.66, 349.23], // Gm7
          [130.81, 164.81, 196.00, 233.08], // C7
          [174.61, 220.00, 261.63, 329.63]  // Fmaj7
        ],
        bass: [
          [[87.31, 0.0, 0.8]],
          [[98.00, 0.0, 0.8]],
          [[65.41, 0.0, 0.8]],
          [[87.31, 0.0, 1.4]]
        ],
        melody: [
          [[659.25, 0.0, 0.7], [523.25, 0.8, 0.5]],
          [[587.33, 0.0, 0.7], [466.16, 0.8, 0.5]],
          [[523.25, 0.0, 0.7], [392.0, 0.8, 0.5]],
          [[349.23, 0.0, 1.6]]
        ]
      }
    },
    arrangement: [
      { sec: 'intro', bars: 4 },
      { sec: 'verseA', bars: 16 },
      { sec: 'chorusB', bars: 16 },
      { sec: 'verseA', bars: 16 },
      { sec: 'chorusB', bars: 16 },
      { sec: 'bridgeC', bars: 8 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'outro', bars: 8 }
    ]
  },

  // ─────────────────────────────────────────────────────────
  // [4] 🌌 Deep Orbit (Space Ambient / 50 BPM / ~4:00)
  // ─────────────────────────────────────────────────────────
  {
    id: 4,
    name: 'Deep Orbit 🌌',
    enName: 'Deep Orbit 🌌',
    genre: 'Ambient Space Chillout',
    tempo: 50,
    barDuration: 4800,
    totalBars: 50, // 50 * 4.800s = 240s (04:00)
    timbre: {
      chordOsc: 'sine',
      chordFilterType: 'lowpass',
      chordFilterFreq: 520,
      chordFilterQ: 1.2,
      chordVol: 0.045,
      melodyOsc: 'sine',
      melodyFilterType: 'bandpass',
      melodyFilterFreq: 2200,
      melodyFilterQ: 1.8,
      melodyVol: 0.032,
      vibratoFreq: 3.5,
      vibratoDepth: 3.0,
      bassOsc: 'sine',
      bassFilterFreq: 120,
      bassVol: 0.085,
      drumStyle: 'ambient',
      hasVinyl: false
    },
    sections: {
      intro: {
        name: '우주 정적 도입부 (Intro)',
        drumDensity: 0.2,
        chords: [
          [164.81, 196.00, 246.94, 293.66, 370.00], // Em9
          [130.81, 164.81, 196.00, 277.18],         // Cmaj7#11
          [196.00, 246.94, 293.66, 392.00],         // Gmaj7
          [123.47, 146.83, 185.00, 220.00]          // Bm7
        ],
        bass: [
          [[41.20, 0.0, 2.5]],
          [[32.70, 0.0, 2.5]],
          [[49.00, 0.0, 2.5]],
          [[30.87, 0.0, 2.5]]
        ],
        melody: [
          [[987.77, 0.0, 1.8]],
          [[880.00, 0.0, 1.8]],
          [[783.99, 0.0, 1.8]],
          [[739.99, 0.0, 2.2]]
        ]
      },
      verseA: {
        name: '성운의 유영 A (Ambient Flow)',
        drumDensity: 0.6,
        chords: [
          [164.81, 196.00, 246.94, 293.66, 370.00], // Em9
          [130.81, 164.81, 196.00, 277.18],         // Cmaj7#11
          [196.00, 246.94, 293.66, 392.00],         // Gmaj7
          [123.47, 146.83, 185.00, 220.00],         // Bm7
          [110.00, 164.81, 220.00, 293.66],         // Asus2
          [146.83, 185.00, 220.00, 277.18],         // Dmaj7
          [130.81, 164.81, 196.00, 246.94],         // Cmaj7
          [123.47, 164.81, 196.00, 246.94]          // Bm7b6
        ],
        bass: [
          [[41.20, 0.0, 2.0], [82.41, 2.4, 1.5]],
          [[32.70, 0.0, 2.0], [65.41, 2.4, 1.5]],
          [[49.00, 0.0, 2.0], [98.00, 2.4, 1.5]],
          [[30.87, 0.0, 2.0], [61.74, 2.4, 1.5]],
          [[55.00, 0.0, 2.0], [110.00, 2.4, 1.5]],
          [[36.71, 0.0, 2.0], [73.42, 2.4, 1.5]],
          [[32.70, 0.0, 2.0], [65.41, 2.4, 1.5]],
          [[30.87, 0.0, 2.0], [61.74, 2.4, 1.5]]
        ],
        melody: [
          [[1174.66, 0.0, 1.2], [987.77, 1.5, 1.0], [880.00, 2.8, 1.4]],
          [[1046.50, 0.0, 1.2], [880.00, 1.5, 1.0], [783.99, 2.8, 1.4]],
          [[987.77, 0.0, 1.2], [783.99, 1.5, 1.0], [739.99, 2.8, 1.4]],
          [[880.00, 0.0, 1.4], [739.99, 1.6, 1.2], [659.25, 3.0, 1.5]],
          [[880.00, 0.0, 1.2], [987.77, 1.5, 1.0], [1174.66, 2.8, 1.4]],
          [[1108.73, 0.0, 1.4], [987.77, 1.6, 1.0], [880.00, 2.8, 1.4]],
          [[783.99, 0.0, 1.4], [880.00, 1.6, 1.0], [987.77, 2.8, 1.4]],
          [[987.77, 0.0, 1.5], [880.00, 1.8, 1.2], [659.25, 3.2, 1.5]]
        ]
      },
      chorusB: {
        name: '성간 교신 코러스 B (Hook)',
        drumDensity: 0.85,
        chords: [
          [130.81, 164.81, 196.00, 246.94], // Cmaj7
          [146.83, 185.00, 220.00, 293.66], // D
          [164.81, 196.00, 246.94, 329.63], // Em
          [123.47, 146.83, 185.00, 246.94]  // Bm
        ],
        bass: [
          [[32.70, 0.0, 3.0]],
          [[36.71, 0.0, 3.0]],
          [[41.20, 0.0, 3.0]],
          [[30.87, 0.0, 3.0]]
        ],
        melody: [
          [[1318.51, 0.0, 1.6], [1174.66, 1.8, 1.2], [987.77, 3.2, 1.2]],
          [[1479.98, 0.0, 1.6], [1318.51, 1.8, 1.2], [1174.66, 3.2, 1.2]],
          [[1661.22, 0.0, 1.8], [1479.98, 2.0, 1.2], [1318.51, 3.2, 1.4]],
          [[1174.66, 0.0, 2.0], [987.77, 2.2, 1.5], [880.00, 3.5, 1.2]]
        ]
      },
      outro: {
        name: '심우주 소멸 아웃트로 (Outro)',
        drumDensity: 0.15,
        chords: [
          [164.81, 196.00, 246.94, 329.63], // Em
          [130.81, 164.81, 196.00, 246.94], // Cmaj7
          [164.81, 196.00, 246.94, 370.00]  // Em9
        ],
        bass: [
          [[41.20, 0.0, 3.5]],
          [[32.70, 0.0, 3.5]],
          [[41.20, 0.0, 4.2]]
        ],
        melody: [
          [[987.77, 0.0, 2.2]],
          [[783.99, 0.0, 2.2]],
          [[659.25, 0.0, 3.5]]
        ]
      }
    },
    arrangement: [
      { sec: 'intro', bars: 4 },
      { sec: 'verseA', bars: 16 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'verseA', bars: 8 },
      { sec: 'chorusB', bars: 8 },
      { sec: 'outro', bars: 6 }
    ]
  },

  // ─────────────────────────────────────────────────────────
  // [5] 🕹️ Pixel Arcade (16-bit Retro Gaming / 138 BPM / ~4:00)
  // ─────────────────────────────────────────────────────────
  {
    id: 5,
    name: 'Pixel Arcade 🕹️',
    enName: 'Pixel Arcade 🕹️',
    genre: '16-bit Retro Gaming',
    tempo: 138,
    barDuration: 1739,
    totalBars: 138, // 138 * 1.739s = 240s (04:00)
    timbre: {
      chordOsc: 'square',
      chordFilterType: 'lowpass',
      chordFilterFreq: 2600,
      chordVol: 0.034,
      melodyOsc: 'square',
      melodyFilterType: 'lowpass',
      melodyFilterFreq: 3400,
      melodyVol: 0.048,
      vibratoFreq: 7.2,
      vibratoDepth: 6.5,
      bassOsc: 'triangle',
      bassFilterFreq: 620,
      bassFilterQ: 2.0,
      bassVol: 0.075,
      drumStyle: 'arcade',
      hasVinyl: false
    },
    sections: {
      intro: {
        name: '동전 투입 스테이지 시작! (Intro)',
        drumDensity: 0.6,
        chords: [
          [220.00, 261.63, 329.63], // Am
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
          [261.63, 329.63, 392.00]  // C
        ],
        bass: [
          [[110.00, 0.0, 0.2], [220.00, 0.25, 0.2], [110.00, 0.5, 0.2], [220.00, 0.75, 0.2], [110.00, 1.0, 0.2], [220.00, 1.25, 0.2]],
          [[87.31, 0.0, 0.2], [174.61, 0.25, 0.2], [87.31, 0.5, 0.2], [174.61, 0.75, 0.2], [87.31, 1.0, 0.2], [174.61, 1.25, 0.2]],
          [[98.00, 0.0, 0.2], [196.00, 0.25, 0.2], [98.00, 0.5, 0.2], [196.00, 0.75, 0.2], [98.00, 1.0, 0.2], [196.00, 1.25, 0.2]],
          [[130.81, 0.0, 0.2], [261.63, 0.25, 0.2], [130.81, 0.5, 0.2], [261.63, 0.75, 0.2], [130.81, 1.0, 0.2], [261.63, 1.25, 0.2]]
        ],
        melody: [
          [[440.0, 0.0, 0.25], [523.25, 0.3, 0.25], [659.25, 0.6, 0.3], [880.0, 1.0, 0.5]],
          [[349.23, 0.0, 0.25], [440.0, 0.3, 0.25], [523.25, 0.6, 0.3], [698.46, 1.0, 0.5]],
          [[392.0, 0.0, 0.25], [493.88, 0.3, 0.25], [587.33, 0.6, 0.3], [783.99, 1.0, 0.5]],
          [[523.25, 0.0, 0.25], [659.25, 0.3, 0.25], [783.99, 0.6, 0.3], [1046.5, 1.0, 0.7]]
        ]
      },
      stageA: {
        name: '질주 아케이드 스테이지 A (Theme)',
        drumDensity: 1.0,
        chords: [
          [220.00, 261.63, 329.63], // Am
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
          [261.63, 329.63, 392.00], // C
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
          [164.81, 196.00, 246.94], // Em
          [220.00, 261.63, 329.63]  // Am
        ],
        bass: [
          [[110.00, 0.0, 0.18], [220.00, 0.22, 0.18], [110.00, 0.44, 0.18], [220.00, 0.66, 0.18], [110.00, 0.88, 0.18], [220.00, 1.1, 0.18], [110.00, 1.32, 0.18], [220.00, 1.54, 0.18]],
          [[87.31, 0.0, 0.18], [174.61, 0.22, 0.18], [87.31, 0.44, 0.18], [174.61, 0.66, 0.18], [87.31, 0.88, 0.18], [174.61, 1.1, 0.18], [87.31, 1.32, 0.18], [174.61, 1.54, 0.18]],
          [[98.00, 0.0, 0.18], [196.00, 0.22, 0.18], [98.00, 0.44, 0.18], [196.00, 0.66, 0.18], [98.00, 0.88, 0.18], [196.00, 1.1, 0.18], [98.00, 1.32, 0.18], [196.00, 1.54, 0.18]],
          [[130.81, 0.0, 0.18], [261.63, 0.22, 0.18], [130.81, 0.44, 0.18], [261.63, 0.66, 0.18], [130.81, 0.88, 0.18], [261.63, 1.1, 0.18], [130.81, 1.32, 0.18], [261.63, 1.54, 0.18]],
          [[87.31, 0.0, 0.18], [174.61, 0.22, 0.18], [87.31, 0.44, 0.18], [174.61, 0.66, 0.18], [87.31, 0.88, 0.18], [174.61, 1.1, 0.18], [87.31, 1.32, 0.18], [174.61, 1.54, 0.18]],
          [[98.00, 0.0, 0.18], [196.00, 0.22, 0.18], [98.00, 0.44, 0.18], [196.00, 0.66, 0.18], [98.00, 0.88, 0.18], [196.00, 1.1, 0.18], [98.00, 1.32, 0.18], [196.00, 1.54, 0.18]],
          [[82.41, 0.0, 0.18], [164.81, 0.22, 0.18], [82.41, 0.44, 0.18], [164.81, 0.66, 0.18], [82.41, 0.88, 0.18], [164.81, 1.1, 0.18], [82.41, 1.32, 0.18], [164.81, 1.54, 0.18]],
          [[110.00, 0.0, 0.18], [220.00, 0.22, 0.18], [110.00, 0.44, 0.18], [220.00, 0.66, 0.18], [110.00, 0.88, 0.18], [220.00, 1.1, 0.18], [110.00, 1.32, 0.18], [220.00, 1.54, 0.18]]
        ],
        melody: [
          [[659.25, 0.0, 0.3], [587.33, 0.35, 0.3], [523.25, 0.7, 0.3], [659.25, 1.1, 0.5]],
          [[698.46, 0.0, 0.3], [659.25, 0.35, 0.3], [587.33, 0.7, 0.3], [698.46, 1.1, 0.5]],
          [[783.99, 0.0, 0.3], [698.46, 0.35, 0.3], [659.25, 0.7, 0.3], [783.99, 1.1, 0.5]],
          [[1046.50, 0.0, 0.4], [880.0, 0.45, 0.3], [783.99, 0.8, 0.3], [659.25, 1.1, 0.5]],
          [[698.46, 0.0, 0.35], [783.99, 0.4, 0.3], [880.00, 0.8, 0.4], [698.46, 1.2, 0.4]],
          [[783.99, 0.0, 0.35], [880.00, 0.4, 0.3], [987.77, 0.8, 0.4], [783.99, 1.2, 0.4]],
          [[880.00, 0.0, 0.35], [783.99, 0.4, 0.3], [659.25, 0.8, 0.4], [587.33, 1.2, 0.4]],
          [[659.25, 0.0, 0.5], [587.33, 0.5, 0.3], [523.25, 0.9, 0.3], [440.0, 1.2, 0.5]]
        ]
      },
      bossHookB: {
        name: '보스 배틀 16비트 코러스 B (Hook)',
        drumDensity: 1.3,
        chords: [
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
          [164.81, 196.00, 246.94], // Em
          [220.00, 261.63, 329.63], // Am
          [146.83, 174.61, 220.00], // Dm
          [196.00, 246.94, 293.66], // G
          [261.63, 329.63, 392.00], // C
          [261.63, 329.63, 392.00]  // C7
        ],
        bass: [
          [[87.31, 0.0, 0.2], [174.61, 0.25, 0.2], [87.31, 0.5, 0.2], [174.61, 0.75, 0.2], [87.31, 1.0, 0.2], [174.61, 1.25, 0.2]],
          [[98.00, 0.0, 0.2], [196.00, 0.25, 0.2], [98.00, 0.5, 0.2], [196.00, 0.75, 0.2], [98.00, 1.0, 0.2], [196.00, 1.25, 0.2]],
          [[82.41, 0.0, 0.2], [164.81, 0.25, 0.2], [82.41, 0.5, 0.2], [164.81, 0.75, 0.2], [82.41, 1.0, 0.2], [164.81, 1.25, 0.2]],
          [[110.00, 0.0, 0.2], [220.00, 0.25, 0.2], [110.00, 0.5, 0.2], [220.00, 0.75, 0.2], [110.00, 1.0, 0.2], [220.00, 1.25, 0.2]],
          [[73.42, 0.0, 0.2], [146.83, 0.25, 0.2], [73.42, 0.5, 0.2], [146.83, 0.75, 0.2], [73.42, 1.0, 0.2], [146.83, 1.25, 0.2]],
          [[98.00, 0.0, 0.2], [196.00, 0.25, 0.2], [98.00, 0.5, 0.2], [196.00, 0.75, 0.2], [98.00, 1.0, 0.2], [196.00, 1.25, 0.2]],
          [[130.81, 0.0, 0.2], [261.63, 0.25, 0.2], [130.81, 0.5, 0.2], [261.63, 0.75, 0.2], [130.81, 1.0, 0.2], [261.63, 1.25, 0.2]],
          [[130.81, 0.0, 0.2], [261.63, 0.25, 0.2], [130.81, 0.5, 0.2], [261.63, 0.75, 0.2], [130.81, 1.0, 0.2], [261.63, 1.25, 0.2]]
        ],
        melody: [
          [[880.00, 0.0, 0.4], [987.77, 0.4, 0.3], [1046.50, 0.8, 0.5], [880.0, 1.3, 0.4]],
          [[783.99, 0.0, 0.4], [880.00, 0.4, 0.3], [987.77, 0.8, 0.5], [783.99, 1.3, 0.4]],
          [[659.25, 0.0, 0.4], [783.99, 0.4, 0.3], [880.00, 0.8, 0.5], [659.25, 1.3, 0.4]],
          [[880.00, 0.0, 0.5], [783.99, 0.5, 0.3], [659.25, 0.9, 0.3], [587.33, 1.2, 0.5]],
          [[698.46, 0.0, 0.4], [783.99, 0.4, 0.3], [880.00, 0.8, 0.5], [698.46, 1.3, 0.4]],
          [[783.99, 0.0, 0.4], [880.00, 0.4, 0.3], [987.77, 0.8, 0.5], [1046.50, 1.3, 0.4]],
          [[1046.50, 0.0, 0.5], [987.77, 0.4, 0.3], [880.00, 0.8, 0.3], [783.99, 1.1, 0.4]],
          [[1046.50, 0.0, 0.7], [783.99, 0.6, 0.4], [1046.50, 1.1, 0.6]]
        ]
      },
      specialStageC: {
        name: '보너스 스피드 존 C (Speed Run)',
        drumDensity: 1.15,
        chords: [
          [220.00, 261.63, 329.63], // Am
          [196.00, 246.94, 293.66], // G
          [174.61, 220.00, 261.63], // F
          [164.81, 207.65, 246.94]  // E7
        ],
        bass: [
          [[110.00, 0.0, 0.18], [220.00, 0.22, 0.18], [110.00, 0.44, 0.18], [220.00, 0.66, 0.18], [110.00, 0.88, 0.18], [220.00, 1.1, 0.18]],
          [[98.00, 0.0, 0.18], [196.00, 0.22, 0.18], [98.00, 0.44, 0.18], [196.00, 0.66, 0.18], [98.00, 0.88, 0.18], [196.00, 1.1, 0.18]],
          [[87.31, 0.0, 0.18], [174.61, 0.22, 0.18], [87.31, 0.44, 0.18], [174.61, 0.66, 0.18], [87.31, 0.88, 0.18], [174.61, 1.1, 0.18]],
          [[82.41, 0.0, 0.18], [164.81, 0.22, 0.18], [82.41, 0.44, 0.18], [164.81, 0.66, 0.18], [82.41, 0.88, 0.18], [164.81, 1.1, 0.18]]
        ],
        melody: [
          [[880.00, 0.0, 0.2], [783.99, 0.22, 0.2], [659.25, 0.44, 0.2], [587.33, 0.66, 0.2], [523.25, 0.88, 0.2], [659.25, 1.1, 0.4]],
          [[783.99, 0.0, 0.2], [659.25, 0.22, 0.2], [587.33, 0.44, 0.2], [523.25, 0.66, 0.2], [493.88, 0.88, 0.2], [587.33, 1.1, 0.4]],
          [[698.46, 0.0, 0.2], [587.33, 0.22, 0.2], [523.25, 0.44, 0.2], [440.0, 0.66, 0.2], [392.0, 0.88, 0.2], [523.25, 1.1, 0.4]],
          [[659.25, 0.0, 0.3], [783.99, 0.3, 0.25], [880.00, 0.6, 0.3], [1046.50, 0.9, 0.6]]
        ]
      },
      stageClear: {
        name: '승리의 스테이지 클리어! (Outro)',
        drumDensity: 0.5,
        chords: [
          [174.61, 220.00, 261.63], // F
          [196.00, 246.94, 293.66], // G
          [261.63, 329.63, 392.00], // C
          [261.63, 329.63, 392.00]  // C
        ],
        bass: [
          [[87.31, 0.0, 0.5], [174.61, 0.6, 0.5]],
          [[98.00, 0.0, 0.5], [196.00, 0.6, 0.5]],
          [[130.81, 0.0, 0.8]],
          [[130.81, 0.0, 1.5]]
        ],
        melody: [
          [[698.46, 0.0, 0.35], [880.00, 0.35, 0.35], [1046.50, 0.7, 0.45]],
          [[783.99, 0.0, 0.35], [987.77, 0.35, 0.35], [1174.66, 0.7, 0.45]],
          [[1046.50, 0.0, 0.8], [783.99, 0.7, 0.3], [1046.50, 1.1, 0.5]],
          [[1046.50, 0.0, 1.5]]
        ]
      }
    },
    arrangement: [
      { sec: 'intro', bars: 6 },
      { sec: 'stageA', bars: 24 },
      { sec: 'bossHookB', bars: 24 },
      { sec: 'stageA', bars: 24 },
      { sec: 'specialStageC', bars: 16 },
      { sec: 'bossHookB', bars: 24 },
      { sec: 'stageA', bars: 12 },
      { sec: 'stageClear', bars: 8 }
    ]
  }
];


const YOUTUBE_TRACKS = [
  {
    id: 1,
    videoId: 'Xc1Le3CSdrM',
    title: '[ Playlist ] 코딩할때 듣기 좋은 노래',
    enTitle: 'Coding Lofi Hip Hop Mix ~ Jazzhop',
    author: 'Lofi 코딩',
    duration: '3시간 (3 Hours)',
    badge: '☕ 재즈 칠합'
  },
  {
    id: 2,
    videoId: 'v66yDEGA9nk',
    title: '코딩할때 듣기 좋은 노래 • lofi type beat',
    enTitle: 'Coding Lofi Type Beat Mix',
    author: '내 안의음악',
    duration: '3시간 (3 Hours)',
    badge: '🎧 칠 바이브'
  },
  {
    id: 3,
    videoId: 'qMwzWk81tVM',
    title: '공부/작업 할 때 집중해서 듣기 좋은 음악',
    enTitle: 'Deep Study & Focus Piano Lofi',
    author: '인프런 inflearn',
    duration: '4시간 (4 Hours)',
    badge: '✍️ 피아노 몰입'
  },
  {
    id: 4,
    videoId: 'wAPCSnAhhC8',
    title: '2 A.M Study Session 📚 [lofi hip hop]',
    enTitle: '2 A.M Study Session 📚 [lofi hip hop]',
    author: 'Lofi Girl · 2,502만 뷰',
    duration: '1시간 2분',
    badge: '🌌 새벽 2시 몰입'
  },
  {
    id: 5,
    videoId: 'lTRiuFIWV54',
    title: '1 A.M Study Session 📚 [lofi hip hop]',
    enTitle: '1 A.M Study Session 📚 [lofi hip hop]',
    author: 'Lofi Girl · 1.3억 뷰',
    duration: '1시간 1분',
    badge: '🌙 새벽 1시 몰입'
  },
  {
    id: 6,
    videoId: '4xDzrJKXOOY',
    title: 'synthwave radio 🌌 beats to chill/game to',
    enTitle: 'synthwave radio 🌌 beats to chill/game to',
    author: 'Lofi Girl · 7,199만 뷰',
    duration: '24/7 LIVE',
    badge: '🌌 신스웨이브'
  },
  {
    id: 7,
    videoId: 'n61ULEU7CO0',
    title: 'Best of lofi hip hop ✨ [6시간 베스트 믹스]',
    enTitle: 'Best of lofi hip hop ✨ [beats to relax/study to]',
    author: 'Lofi Girl · 5,885만 뷰',
    duration: '6시간 10분',
    badge: '✨ 베스트 로파이'
  },
  {
    id: 8,
    videoId: 'M5QY2_8704o',
    title: 'Lock In and Start Coding — Deep Focus Chillstep',
    enTitle: 'Lock In and Start Coding — Deep Focus Chillstep',
    author: 'Chill Music Lab · 1,326만 뷰',
    duration: '1시간 42분',
    badge: '⚡ 칠스텝 코딩'
  },
  {
    id: 9,
    videoId: 'f02mOEt11OQ',
    title: 'code-fi / lofi beats to code/relax to',
    enTitle: 'code-fi / lofi beats to code/relax to',
    author: 'The AMP Channel · 908만 뷰',
    duration: '1시간',
    badge: '💻 코드파이'
  },
  {
    id: 10,
    videoId: '_ITiwPMUzho',
    title: '3 AM Coding Session — Lofi Hip Hop Mix',
    enTitle: '3 AM Coding Session — Lofi Hip Hop Mix',
    author: 'Lofi Ghostie · 554만 뷰',
    duration: '1시간 34분',
    badge: '🌃 새벽 3시 코딩'
  }
];
const ALL_YT_TRACK_IDS = YOUTUBE_TRACKS.map((t) => t.id);

let ytPlayer = null;
let ytApiLoaded = false;
let ytPendingPlay = false;
let ytContainerMinimized = false;

let lofiBgmState = {
  enabled: store.get('bgmAutoPlay', false),   // 마스터 온/오프 상태 (사용자 의도)
  source: store.get('bgmSource', 'internal'), // 'internal' | 'youtube'
  playing: false,                             // 내장 BGM Web Audio 재생 중 여부
  curTrackId: store.get('lofiCurTrack', 1),   // 1 ~ 5
  barIndex: 0,
  activeTracks: store.get('lofiActiveTracks', [1, 2, 3, 4, 5]),
  layers: store.get('lofiLayers', { chords: true, melody: true, bass: true, drums: true }),
  timer: null,
  crackleNode: null,
  furniturePos: null,
  // 볼륨 & 메인화면 플레이바 상태
  volume: Math.max(0, Math.min(100, Number(store.get('bgmVolume', 70)) ?? 70)),
  muted: !!store.get('bgmMuted', false),
  showMainBar: store.get('bgmShowMainBar', true) !== false,
  barCompact: !!store.get('bgmBarCompact', false),
  popoverOpen: false,
  // YouTube 코딩음악 관련 상태
  ytPlaying: false,
  curYtTrackId: store.get('ytCurTrack', 1),   // 1 ~ 3
  activeYtTracks: store.get('ytActiveTracks', ALL_YT_TRACK_IDS)
};

// 🎵 BGM 창 간 실시간 동기화 채널 (설정창 <-> 메인화면 플레이바)
const bgmBroadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('co_bgm') : null;
function broadcastBgmState() {
  if (!bgmBroadcast) return;
  try {
    bgmBroadcast.postMessage({
      enabled: lofiBgmState.enabled,
      source: lofiBgmState.source,
      playing: lofiBgmState.playing,
      ytPlaying: lofiBgmState.ytPlaying,
      curTrackId: lofiBgmState.curTrackId,
      curYtTrackId: lofiBgmState.curYtTrackId,
      barIndex: lofiBgmState.barIndex,
      volume: lofiBgmState.volume,
      muted: lofiBgmState.muted,
      showMainBar: lofiBgmState.showMainBar
    });
  } catch (_) {}
}
if (bgmBroadcast) {
  bgmBroadcast.onmessage = (e) => {
    const d = e.data;
    if (!d) return;
    if (SETTINGS_WINDOW) {
      if (typeof d.enabled === 'boolean') lofiBgmState.enabled = d.enabled;
      if (d.source) lofiBgmState.source = d.source;
      if (typeof d.playing === 'boolean') lofiBgmState.playing = d.playing;
      if (typeof d.ytPlaying === 'boolean') lofiBgmState.ytPlaying = d.ytPlaying;
      if (typeof d.curTrackId === 'number') lofiBgmState.curTrackId = d.curTrackId;
      if (typeof d.curYtTrackId === 'number') lofiBgmState.curYtTrackId = d.curYtTrackId;
      if (typeof d.barIndex === 'number') lofiBgmState.barIndex = d.barIndex;
      if (typeof d.volume === 'number') lofiBgmState.volume = d.volume;
      if (typeof d.muted === 'boolean') lofiBgmState.muted = d.muted;
      if (typeof d.showMainBar === 'boolean') lofiBgmState.showMainBar = d.showMainBar;
      updateLofiUiDisplay();
      if (typeof refreshSettings === 'function') refreshSettings();
    } else if (!WIDGET_WINDOW && !REMOTE) {
      if (typeof d.showMainBar === 'boolean' && d.showMainBar !== lofiBgmState.showMainBar) {
        lofiBgmState.showMainBar = d.showMainBar;
        updateLofiUiDisplay();
      }
      if (typeof d.volume === 'number' && d.volume !== lofiBgmState.volume) {
        setBgmVolume(d.volume, true);
      }
      if (typeof d.muted === 'boolean' && d.muted !== lofiBgmState.muted) {
        lofiBgmState.muted = d.muted;
        applyBgmVolume();
        updateLofiUiDisplay();
      }
    }
  };
}

let lofiMasterGain = null;
let lofiMasterGainCtx = null;
function getBgmMasterNode(ctx) {
  if (!ctx) return null;
  if (!lofiMasterGain || lofiMasterGainCtx !== ctx) {
    lofiMasterGain = ctx.createGain();
    lofiMasterGain.connect(ctx.destination);
    lofiMasterGainCtx = ctx;
    applyBgmVolume();
  }
  return lofiMasterGain;
}

function applyBgmVolume() {
  const effVol = lofiBgmState.muted ? 0 : Math.max(0, Math.min(100, lofiBgmState.volume));
  if (lofiMasterGain && lofiMasterGainCtx) {
    try {
      lofiMasterGain.gain.setTargetAtTime((effVol / 100) * 1.25, lofiMasterGainCtx.currentTime, 0.03);
    } catch {
      lofiMasterGain.gain.value = (effVol / 100) * 1.25;
    }
  }
  const iframe = document.getElementById('ytAudioIframe') || ytIframe;
  if (iframe && iframe.contentWindow) {
    try {
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: effVol === 0 ? 'mute' : 'unMute', args: '' }), '*');
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [effVol] }), '*');
    } catch {}
  }
}

function setBgmVolume(vol, fromSync = false) {
  const v = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)));
  lofiBgmState.volume = v;
  lofiBgmState.muted = v === 0;
  store.set('bgmVolume', v);
  store.set('bgmMuted', lofiBgmState.muted);
  if (SETTINGS_WINDOW && !fromSync) {
    send({ cmd: 'bgm-control', action: 'set-volume', volume: v, muted: lofiBgmState.muted });
  } else {
    applyBgmVolume();
  }
  if (!fromSync) broadcastBgmState();
  updateLofiUiDisplay();
}

function toggleBgmMute(fromSync = false) {
  lofiBgmState.muted = !lofiBgmState.muted;
  if (!lofiBgmState.muted && lofiBgmState.volume === 0) {
    lofiBgmState.volume = 60;
    store.set('bgmVolume', 60);
  }
  store.set('bgmMuted', lofiBgmState.muted);
  if (SETTINGS_WINDOW && !fromSync) {
    send({ cmd: 'bgm-control', action: 'set-muted', muted: lofiBgmState.muted, volume: lofiBgmState.volume });
  } else {
    applyBgmVolume();
  }
  if (!fromSync) broadcastBgmState();
  updateLofiUiDisplay();
}

function setBgmShowMainBar(on, fromSync = false) {
  lofiBgmState.showMainBar = !!on;
  store.set('bgmShowMainBar', lofiBgmState.showMainBar);
  if (SETTINGS_WINDOW && !fromSync) {
    send({ cmd: 'bgm-control', action: 'set-show-bar', value: lofiBgmState.showMainBar });
  }
  if (!fromSync) broadcastBgmState();
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function setBgmBarCompact(on) {
  lofiBgmState.barCompact = !!on;
  if (lofiBgmState.barCompact) lofiBgmState.popoverOpen = false;
  store.set('bgmBarCompact', lofiBgmState.barCompact);
  updateLofiUiDisplay();
}

function stepBgmTrack(dir, fromSync = false) {
  if (SETTINGS_WINDOW && !fromSync) {
    send({ cmd: 'bgm-control', action: 'step-track', dir: dir >= 0 ? 1 : -1 });
    return;
  }
  if (lofiBgmState.source === 'youtube') {
    const active = lofiBgmState.activeYtTracks && lofiBgmState.activeYtTracks.length > 0 ? lofiBgmState.activeYtTracks : ALL_YT_TRACK_IDS;
    const curIdx = active.indexOf(lofiBgmState.curYtTrackId);
    const nextIdx = (curIdx + (dir >= 0 ? 1 : -1) + active.length) % active.length;
    selectYtTrack(active[nextIdx], true);
  } else {
    const active = lofiBgmState.activeTracks && lofiBgmState.activeTracks.length > 0 ? lofiBgmState.activeTracks : [1, 2, 3, 4, 5];
    const curIdx = active.indexOf(lofiBgmState.curTrackId);
    const nextIdx = (curIdx + (dir >= 0 ? 1 : -1) + active.length) % active.length;
    selectLofiTrack(active[nextIdx], true);
  }
}

// 트랙 5가 추가되었으므로 저장된 activeTracks에 5가 없으면 추가
if (!lofiBgmState.activeTracks.includes(5)) {
  lofiBgmState.activeTracks.push(5);
  lofiBgmState.activeTracks.sort((a, b) => a - b);
}
if (!store.get('ytTracksMigrated10', false)) {
  for (const id of ALL_YT_TRACK_IDS) {
    if (!lofiBgmState.activeYtTracks.includes(id)) lofiBgmState.activeYtTracks.push(id);
  }
  lofiBgmState.activeYtTracks.sort((a, b) => a - b);
  store.set('ytActiveTracks', lofiBgmState.activeYtTracks);
  store.set('ytTracksMigrated10', true);
}

let ytIframe = null;
let ytPreviewSlotEl = null;

function kickYtPlayback() {
  const iframe = document.getElementById('ytAudioIframe') || ytIframe;
  if (!iframe || !iframe.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    if (lofiBgmState.enabled && lofiBgmState.source === 'youtube') {
      const ytVol = lofiBgmState.muted ? 0 : Math.max(0, Math.min(100, lofiBgmState.volume));
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: ytVol === 0 ? 'mute' : 'unMute', args: [] }), '*');
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [ytVol] }), '*');
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
    }
  } catch {}
}

function syncYtIframePosition() {
  if (SETTINGS_WINDOW || WIDGET_WINDOW) return;
  const iframe = document.getElementById('ytAudioIframe') || ytIframe;
  if (!iframe) return;
  const sModal = document.getElementById('settings');
  const sBodyEl = document.getElementById('sBody');
  const settingsOpenOnMusic = sModal && !sModal.hidden && typeof settingsTab !== 'undefined' && settingsTab === 'music';
  const showDocked = settingsOpenOnMusic && lofiBgmState.source === 'youtube' && ytPreviewSlotEl && !ytPreviewSlotEl.hidden;
  if (showDocked) {
    const rect = ytPreviewSlotEl.getBoundingClientRect();
    const bodyRect = sBodyEl ? sBodyEl.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const visTop = Math.max(rect.top, bodyRect.top);
    const visBottom = Math.min(rect.bottom, bodyRect.bottom);
    if (rect.width > 40 && rect.height > 40 && visBottom - visTop > 24) {
      iframe.className = 'yt-iframe-docked';
      iframe.style.left = Math.round(rect.left) + 'px';
      iframe.style.top = Math.round(rect.top) + 'px';
      iframe.style.width = Math.round(rect.width) + 'px';
      iframe.style.height = Math.round(rect.height) + 'px';
      iframe.style.right = 'auto';
      iframe.style.bottom = 'auto';
      const clipTop = Math.max(0, Math.round(bodyRect.top - rect.top));
      const clipBottom = Math.max(0, Math.round(rect.bottom - bodyRect.bottom));
      iframe.style.clipPath = (clipTop > 0 || clipBottom > 0) ? `inset(${clipTop}px 0px ${clipBottom}px 0px round 12px)` : '';
      const curYt = getCurYtTrack();
      if (!iframe.src || iframe.src === 'about:blank') {
        const auto = lofiBgmState.enabled ? 1 : 0;
        iframe.src = `https://www.youtube.com/embed/${curYt.videoId}?enablejsapi=1&autoplay=${auto}&playsinline=1&controls=1&rel=0&origin=${encodeURIComponent(location.origin)}`;
      }
      return;
    }
  }
  iframe.className = 'yt-iframe-bg';
  iframe.style.left = '';
  iframe.style.top = '';
  iframe.style.width = '';
  iframe.style.height = '';
  iframe.style.right = '';
  iframe.style.bottom = '';
  iframe.style.clipPath = '';
}

function ensureYtContainer() {
  if (!ytIframe) {
    ytIframe = document.getElementById('ytAudioIframe');
  }
  if (!ytIframe) {
    ytIframe = document.createElement('iframe');
    ytIframe.id = 'ytAudioIframe';
    ytIframe.title = 'YouTube BGM Audio Player';
    ytIframe.className = 'yt-iframe-bg';
    ytIframe.src = 'about:blank';
    ytIframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    ytIframe.referrerPolicy = 'strict-origin-when-cross-origin';
    ytIframe.addEventListener('load', () => {
      [0, 250, 700, 1400, 2400].forEach((ms) => setTimeout(kickYtPlayback, ms));
    });
    document.body.appendChild(ytIframe);

    // YouTube iframe postMessage 응답 리스너 (onReady, 재생 상태 및 자동 다음곡)
    window.addEventListener('message', (event) => {
      try {
        if (event.origin !== 'https://www.youtube.com' && event.origin !== 'https://www.youtube-nocookie.com') return;
        const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!msg) return;
        if (msg.event === 'onReady' || msg.event === 'initialDelivery') {
          if (lofiBgmState.enabled && lofiBgmState.source === 'youtube') {
            kickYtPlayback();
          }
        } else if (msg.event === 'onStateChange') {
          if (msg.info === 1) { // PLAYING
            lofiBgmState.ytPlaying = true;
            updateLofiUiDisplay();
          } else if (msg.info === 2) { // PAUSED
            lofiBgmState.ytPlaying = false;
            updateLofiUiDisplay();
          } else if (msg.info === 0) { // ENDED
            advanceToNextYtTrack();
          }
        } else if (msg.event === 'onError') {
          advanceToNextYtTrack();
        }
      } catch (e) {}
    });
  }
  return ytIframe;
}

function showYtContainer(show) {
  ensureYtContainer();
  syncYtIframePosition();
}

function playYouTubeVideo() {
  if (SETTINGS_WINDOW || WIDGET_WINDOW) return;
  const curYt = getCurYtTrack();
  const iframe = ensureYtContainer();
  const targetEmbed = `https://www.youtube.com/embed/${curYt.videoId}?enablejsapi=1&autoplay=1&playsinline=1&controls=1&rel=0&origin=${encodeURIComponent(location.origin)}`;

  try {
    if (!iframe.src || !iframe.src.includes(curYt.videoId)) {
      iframe.src = targetEmbed;
    } else {
      kickYtPlayback();
    }
    [250, 700, 1400, 2400].forEach((ms) => setTimeout(kickYtPlayback, ms));
  } catch (err) {
    iframe.src = targetEmbed;
  }
  lofiBgmState.ytPlaying = true;
  syncYtIframePosition();
  updateLofiUiDisplay();
}

function pauseYouTubeVideo() {
  const iframe = document.getElementById('ytAudioIframe') || ytIframe;
  if (iframe && iframe.contentWindow) {
    try {
      iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: '' }), '*');
    } catch (e) {}
  }
  lofiBgmState.ytPlaying = false;
  updateLofiUiDisplay();
}

function stopYouTubeVideo() {
  const iframe = document.getElementById('ytAudioIframe') || ytIframe;
  if (iframe) {
    try {
      iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: '' }), '*');
      iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'stopVideo', args: '' }), '*');
    } catch (e) {}
    iframe.src = 'about:blank';
  }
  lofiBgmState.ytPlaying = false;
  updateLofiUiDisplay();
}

function getCurYtTrack() {
  return YOUTUBE_TRACKS.find((t) => t.id === lofiBgmState.curYtTrackId) || YOUTUBE_TRACKS[0];
}

function selectYtTrack(trackId, immediatePlay = true) {
  lofiBgmState.curYtTrackId = trackId;
  if (SETTINGS_WINDOW) {
    send({ cmd: 'bgm-control', action: 'select-yt-track', trackId });
    updateLofiUiDisplay();
    return;
  }
  store.set('ytCurTrack', trackId);

  if (!lofiBgmState.activeYtTracks.includes(trackId)) {
    lofiBgmState.activeYtTracks.push(trackId);
    lofiBgmState.activeYtTracks.sort((a, b) => a - b);
    store.set('ytActiveTracks', lofiBgmState.activeYtTracks);
  }

  if (immediatePlay) {
    lofiBgmState.enabled = true;
    store.set('bgmAutoPlay', true);
    if (lofiBgmState.source !== 'youtube') {
      lofiBgmState.source = 'youtube';
      store.set('bgmSource', 'youtube');
      stopTurntableLofi();
    }
    playYouTubeVideo();
    const tr = getCurYtTrack();
    showToast(T(`▶ YouTube 코딩음악: ${tr.title} 재생!`, `▶ Playing YouTube: ${tr.enTitle}!`), '📺');
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function toggleYtActiveTrack(trackId) {
  let active = [...lofiBgmState.activeYtTracks];
  if (active.includes(trackId)) {
    if (active.length <= 1) {
      showToast(T('⚠️ 최소 하나의 YouTube 영상은 선택되어 있어야 합니다.', '⚠️ At least one YouTube track must be active.'), '⚠️');
      return;
    }
    active = active.filter((id) => id !== trackId);
  } else {
    active.push(trackId);
    active.sort((a, b) => a - b);
  }
  lofiBgmState.activeYtTracks = active;
  store.set('ytActiveTracks', active);

  if (!active.includes(lofiBgmState.curYtTrackId)) {
    selectYtTrack(active[0], lofiBgmState.enabled && lofiBgmState.ytPlaying);
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function advanceToNextYtTrack() {
  const active = lofiBgmState.activeYtTracks && lofiBgmState.activeYtTracks.length > 0
    ? lofiBgmState.activeYtTracks
    : ALL_YT_TRACK_IDS;
  const curIdx = active.indexOf(lofiBgmState.curYtTrackId);
  const nextIdx = (curIdx + 1) % active.length;
  selectYtTrack(active[nextIdx], true);
}

function isBgmPlaying() {
  return !!lofiBgmState.enabled;
}

function isBgmSoundingNow() {
  return lofiBgmState.source === 'youtube' ? lofiBgmState.ytPlaying : lofiBgmState.playing;
}

function setBgmPlaying(v) {
  lofiBgmState.enabled = !!v;
  store.set('bgmAutoPlay', lofiBgmState.enabled);

  if (SETTINGS_WINDOW) {
    send({ cmd: 'bgm-control', action: 'set-playing', value: lofiBgmState.enabled });
    updateLofiUiDisplay();
    if (typeof refreshSettings === 'function') refreshSettings();
    return;
  }

  if (lofiBgmState.enabled) {
    if (lofiBgmState.source === 'youtube') {
      stopTurntableLofi();
      playYouTubeVideo();
      const yTr = getCurYtTrack();
      showToast(T(`📺 YouTube 코딩음악 재생: ${yTr.title}`, `📺 Playing YouTube: ${yTr.enTitle}`), '🎵');
    } else {
      pauseYouTubeVideo();
      startTurntableLofi();
      const tr = getCurLofiTrack();
      showToast(T(`🎵 내장 Lo-Fi 재생: ${tr.name}`, `🎵 Playing Built-in: ${tr.enName}`), '🎵');
    }
  } else {
    stopTurntableLofi();
    pauseYouTubeVideo();
    showToast(T('🔇 BGM을 일시 정지했습니다.', '🔇 BGM paused.'), '🔇');
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function setBgmSource(src) {
  if (lofiBgmState.source === src) return;
  lofiBgmState.source = src;
  store.set('bgmSource', src);

  if (SETTINGS_WINDOW) {
    send({ cmd: 'bgm-control', action: 'set-source', source: src });
    updateLofiUiDisplay();
    if (typeof refreshSettings === 'function') refreshSettings();
    return;
  }

  if (lofiBgmState.enabled) {
    if (src === 'youtube') {
      stopTurntableLofi();
      playYouTubeVideo();
      showToast(T('📺 BGM 소스: YouTube 인기 코딩음악으로 전환되었습니다.', '📺 BGM source: YouTube.'), '📺');
    } else {
      pauseYouTubeVideo();
      startTurntableLofi();
      showToast(T('🎹 BGM 소스: 내장 Lo-Fi 5곡으로 전환되었습니다.', '🎹 BGM source: Built-in.'), '🎹');
    }
  } else {
    stopTurntableLofi();
    pauseYouTubeVideo();
    if (src === 'youtube') {
      showToast(T('📺 BGM 소스: YouTube 코딩음악 선택됨 (스위치를 켜면 재생됩니다)', '📺 BGM source: YouTube (Turn on switch to play).'), '📺');
    } else {
      showToast(T('🎹 BGM 소스: 내장 Lo-Fi 5곡 선택됨 (스위치를 켜면 재생됩니다)', '🎹 BGM source: Built-in (Turn on switch to play).'), '🎹');
    }
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

// 저장된 bgmAutoPlay 가 true이면 첫 사용자 인터랙션(클릭/터치) 시 자동 재생 (메인 창에서만 동작)
if (lofiBgmState.enabled && !SETTINGS_WINDOW && !WIDGET_WINDOW) {
  const onFirstAutoPlay = () => {
    window.removeEventListener('pointerdown', onFirstAutoPlay);
    window.removeEventListener('keydown', onFirstAutoPlay);
    if (lofiBgmState.enabled && !isBgmSoundingNow()) {
      if (lofiBgmState.source === 'youtube') playYouTubeVideo();
      else startTurntableLofi();
    }
  };
  window.addEventListener('pointerdown', onFirstAutoPlay, { once: true });
  window.addEventListener('keydown', onFirstAutoPlay, { once: true });
}

function getCurLofiTrack() {
  return LOFI_TRACKS.find((t) => t.id === lofiBgmState.curTrackId) || LOFI_TRACKS[0];
}

function toggleTurntableLofi(b) {
  if (b) lofiBgmState.furniturePos = { x: b.x, y: b.y };
  setBgmPlaying(!lofiBgmState.enabled);
}

function getTrackBar(track, barIndex) {
  let accumulated = 0;
  for (const seg of track.arrangement) {
    if (barIndex < accumulated + seg.bars) {
      const localBar = barIndex - accumulated;
      const secData = track.sections[seg.sec];
      if (!secData) break;
      const chords = secData.chords || [];
      const melodies = secData.melody || [];
      const basses = secData.bass || [];
      return {
        secName: secData.name || '',
        drumDensity: secData.drumDensity ?? 1.0,
        chord: chords[localBar % chords.length] || null,
        melody: melodies[localBar % melodies.length] || null,
        bass: basses[localBar % basses.length] || null
      };
    }
    accumulated += seg.bars;
  }
  const lastSeg = track.arrangement[track.arrangement.length - 1];
  const lastSec = track.sections[lastSeg.sec];
  return {
    secName: lastSec ? lastSec.name : '',
    drumDensity: lastSec ? (lastSec.drumDensity ?? 1.0) : 1.0,
    chord: lastSec && lastSec.chords ? lastSec.chords[0] : null,
    melody: lastSec && lastSec.melody ? lastSec.melody[0] : null,
    bass: lastSec && lastSec.bass ? lastSec.bass[0] : null
  };
}

function toggleTurntableLofi(b) {
  if (b) lofiBgmState.furniturePos = { x: b.x, y: b.y };
  setBgmPlaying(!isBgmPlaying());
}

function startTurntableLofi(b) {
  if (SETTINGS_WINDOW || WIDGET_WINDOW) return;
  if (b) lofiBgmState.furniturePos = { x: b.x, y: b.y };
  if (lofiBgmState.playing) stopTurntableLofi();

  const ctx = getRetroAudioCtx();
  if (!ctx) return;
  lofiBgmState.playing = true;
  lofiBgmState.barIndex = 0;

  const track = getCurLofiTrack();

  // 바이닐 크랙클 노이즈는 해당 트랙(Midnight Coffee 등)에서 지원할 때만 실행
  if (track.timbre && track.timbre.hasVinyl) {
    try {
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = (Math.random() * 2 - 1) * 0.012;
      }
      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 850;
      const crackleGain = ctx.createGain();
      crackleGain.gain.value = 0.12;
      whiteNoise.connect(filter);
      filter.connect(crackleGain);
      crackleGain.connect(getBgmMasterNode(ctx));
      whiteNoise.start(0);
      lofiBgmState.crackleNode = whiteNoise;
    } catch {}
  }

  function scheduleNextBar() {
    if (!lofiBgmState.playing) return;
    const curTrack = getCurLofiTrack();
    const barIndex = lofiBgmState.barIndex;
    const totalBars = curTrack.totalBars || 72;
    const t0 = ctx.currentTime;
    const barSec = curTrack.barDuration / 1000;
    const timbre = curTrack.timbre || {};

    const barData = getTrackBar(curTrack, barIndex);

    try {
      // 1. 🎹 코드 레이어 (Chords)
      if (lofiBgmState.layers.chords && barData.chord) {
        const chord = barData.chord;
        const chordDuration = barSec * 0.92;
        chord.forEach((freq, idx) => {
          try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const filt = ctx.createBiquadFilter();

            osc.type = timbre.chordOsc || 'sine';
            const noteStart = t0 + idx * (timbre.chordStrum || 0.02);
            osc.frequency.setValueAtTime(freq, noteStart);

            filt.type = timbre.chordFilterType || 'lowpass';
            filt.frequency.setValueAtTime(timbre.chordFilterFreq || 700, t0);
            if (timbre.chordFilterQ) filt.Q.setValueAtTime(timbre.chordFilterQ, t0);

            gain.gain.setValueAtTime(0.0001, t0);
            gain.gain.linearRampToValueAtTime((timbre.chordVol || 0.04) / (chord.length * 0.4), noteStart + 0.08);
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + chordDuration);

            osc.connect(filt);
            filt.connect(gain);
            gain.connect(getBgmMasterNode(ctx));

            osc.start(noteStart);
            osc.stop(t0 + chordDuration);
          } catch {}
        });
      }

      // 2. ✨ 멜로디 레이어 (Melody / Lead)
      if (lofiBgmState.layers.melody && barData.melody) {
        barData.melody.forEach(([freq, beatOffset, dur]) => {
          try {
            const noteTime = t0 + beatOffset;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const filt = ctx.createBiquadFilter();

            if (timbre.vibratoFreq) {
              const lfo = ctx.createOscillator();
              const lfoGain = ctx.createGain();
              lfo.frequency.setValueAtTime(timbre.vibratoFreq, noteTime);
              lfoGain.gain.setValueAtTime(timbre.vibratoDepth || 3.5, noteTime);
              lfo.connect(lfoGain);
              lfoGain.connect(osc.frequency);
              lfo.start(noteTime);
              lfo.stop(noteTime + dur);
            }

            osc.type = timbre.melodyOsc || 'triangle';
            osc.frequency.setValueAtTime(freq, noteTime);

            filt.type = timbre.melodyFilterType || 'lowpass';
            filt.frequency.setValueAtTime(timbre.melodyFilterFreq || 1200, noteTime);

            const mVol = timbre.melodyVol || 0.038;
            gain.gain.setValueAtTime(0.0001, noteTime);
            gain.gain.linearRampToValueAtTime(mVol, noteTime + 0.025);
            gain.gain.exponentialRampToValueAtTime(0.0001, noteTime + dur);

            osc.connect(filt);
            filt.connect(gain);
            gain.connect(getBgmMasterNode(ctx));

            osc.start(noteTime);
            osc.stop(noteTime + dur);
          } catch {}
        });
      }

      // 3. 🎸 베이스 레이어 (Bass)
      if (lofiBgmState.layers.bass && barData.bass) {
        barData.bass.forEach(([freq, beatOffset, dur]) => {
          try {
            const bTime = t0 + beatOffset;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const filt = ctx.createBiquadFilter();

            osc.type = timbre.bassOsc || 'sine';
            osc.frequency.setValueAtTime(freq, bTime);

            filt.type = 'lowpass';
            filt.frequency.setValueAtTime(timbre.bassFilterFreq || 250, bTime);
            if (timbre.bassFilterQ) filt.Q.setValueAtTime(timbre.bassFilterQ, bTime);

            const bVol = timbre.bassVol || 0.065;
            gain.gain.setValueAtTime(0.001, bTime);
            gain.gain.linearRampToValueAtTime(bVol, bTime + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.0001, bTime + dur);

            osc.connect(filt);
            filt.connect(gain);
            gain.connect(getBgmMasterNode(ctx));

            osc.start(bTime);
            osc.stop(bTime + dur);
          } catch {}
        });
      }

      // 4. 🥁 심벌 & 드럼 비트 (Drums)
      if (lofiBgmState.layers.drums && barData.drumDensity > 0) {
        playTrackDrums(ctx, t0, barSec, timbre.drumStyle, barData.drumDensity, barIndex);
      }

      // 턴테이블 위 부유 음표 파티클
      if (isFurniturePlaced('turntable')) {
        const bx = lofiBgmState.furniturePos ? lofiBgmState.furniturePos.x : 32;
        const by = lofiBgmState.furniturePos ? lofiBgmState.furniturePos.y : (WALL_H + 54);
        spawnHearts(bx + 7, by + 4, 'note');
      }

      // 다음 마디 및 곡 진행 로직
      lofiBgmState.barIndex++;
      if (lofiBgmState.barIndex >= totalBars) {
        lofiBgmState.barIndex = 0;
        advanceToNextLofiTrack();
      }

      // UI 갱신 (설정창 열려 있을 때 실시간 진행 표시)
      if (typeof settingsEl !== 'undefined' && settingsEl && !settingsEl.hidden) {
        updateLofiUiDisplay();
      }
    } catch (err) {
      console.warn('Lofi audio schedule error:', err);
    } finally {
      if (lofiBgmState.playing) {
        lofiBgmState.timer = setTimeout(scheduleNextBar, curTrack.barDuration);
      }
    }
  }

  scheduleNextBar();
}

// ─────────────────────────────────────────────────────────────
// 5개 장르별 특화 드럼 사운드 엔진
// ─────────────────────────────────────────────────────────────

function playTrackDrums(ctx, t0, barSec, style, density, barIndex) {
  switch (style) {
    case 'boombap':
      playBoomBapDrums(ctx, t0, barSec, density);
      break;
    case 'synthwave':
      playSynthwaveDrums(ctx, t0, barSec, density);
      break;
    case 'bossanova':
      playBossaDrums(ctx, t0, barSec, density);
      break;
    case 'ambient':
      playAmbientDrums(ctx, t0, barSec, density, barIndex);
      break;
    case 'arcade':
      playArcadeDrums(ctx, t0, barSec, density);
      break;
    default:
      playBoomBapDrums(ctx, t0, barSec, density);
  }
}

// 1. 재즈 칠합 붐뱁 드럼 (스윙 하이햇 + 부드러운 킥/스네어)
function playBoomBapDrums(ctx, t0, barSec, density) {
  // 스윙 하이햇 ('츳츳 츠츠')
  const hatOffsets = [0.0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.45, 2.8, 3.15];
  hatOffsets.forEach((off, idx) => {
    if (off >= barSec) return;
    try {
      const hTime = t0 + off;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'square';
      osc.frequency.setValueAtTime(8000 + (idx % 2) * 500, hTime);
      filt.type = 'highpass';
      filt.frequency.setValueAtTime(6500, hTime);
      const vol = ((idx % 2 === 1) ? 0.016 : 0.009) * density;
      gain.gain.setValueAtTime(vol, hTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, hTime + 0.045);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(hTime); osc.stop(hTime + 0.05);
    } catch {}
  });

  // 부드러운 칠합 킥 (Beat 0, Beat 1.75)
  [0.0, 1.75].forEach((kOff) => {
    if (kOff >= barSec) return;
    try {
      const kTime = t0 + kOff;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, kTime);
      osc.frequency.exponentialRampToValueAtTime(42, kTime + 0.09);
      gain.gain.setValueAtTime(0.11 * density, kTime);
      gain.gain.exponentialRampToValueAtTime(0.001, kTime + 0.12);
      osc.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(kTime); osc.stop(kTime + 0.13);
    } catch {}
  });

  // 로파이 스네어 / 림샷 (Beat 1.4, Beat 2.45)
  [1.4, 2.45].forEach((sOff) => {
    if (sOff >= barSec) return;
    try {
      const sTime = t0 + sOff;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, sTime);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1200, sTime);
      gain.gain.setValueAtTime(0.045 * density, sTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, sTime + 0.08);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(sTime); osc.stop(sTime + 0.09);
    } catch {}
  });
}

// 2. 80년대 신스웨이브 4-on-the-floor 비트
function playSynthwaveDrums(ctx, t0, barSec, density) {
  // 강력한 4-on-the-floor 킥 (4분음표마다 쿵쿵쿵쿵)
  const quarter = barSec / 4;
  for (let b = 0; b < 4; b++) {
    try {
      const kTime = t0 + b * quarter;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(155, kTime);
      osc.frequency.exponentialRampToValueAtTime(48, kTime + 0.08);
      gain.gain.setValueAtTime(0.14 * density, kTime);
      gain.gain.exponentialRampToValueAtTime(0.001, kTime + 0.11);
      osc.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(kTime); osc.stop(kTime + 0.12);
    } catch {}
  }

  // 80년대 거대한 게이티드 스네어 (2박, 4박)
  [1, 3].forEach((b) => {
    try {
      const sTime = t0 + b * quarter;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, sTime);
      osc.frequency.exponentialRampToValueAtTime(120, sTime + 0.07);
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(2500, sTime);
      gain.gain.setValueAtTime(0.085 * density, sTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, sTime + 0.13);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(sTime); osc.stop(sTime + 0.14);
    } catch {}
  });

  // 레이저 샤프 16비트 일렉트로 하이햇
  const sixteenth = barSec / 16;
  for (let i = 0; i < 16; i++) {
    try {
      const hTime = t0 + i * sixteenth;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'square';
      osc.frequency.setValueAtTime(9500 + (i % 4) * 400, hTime);
      filt.type = 'highpass';
      filt.frequency.setValueAtTime(7500, hTime);
      const vol = ((i % 4 === 2) ? 0.018 : 0.008) * density;
      gain.gain.setValueAtTime(vol, hTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, hTime + 0.035);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(hTime); osc.stop(hTime + 0.04);
    } catch {}
  }
}

// 3. 브라질리언 보사노바 어쿠스틱 리듬 (크로스스틱 림샷 & 셰이커)
function playBossaDrums(ctx, t0, barSec, density) {
  // 싱코페이션 우든 크로스스틱 림샷 (클라베 리듬)
  const rimOffsets = [0.0, barSec * 0.375, barSec * 0.625, barSec * 0.875];
  rimOffsets.forEach((rOff) => {
    try {
      const rTime = t0 + rOff;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, rTime);
      osc.frequency.exponentialRampToValueAtTime(440, rTime + 0.025);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1400, rTime);
      gain.gain.setValueAtTime(0.055 * density, rTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, rTime + 0.035);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(rTime); osc.stop(rTime + 0.04);
    } catch {}
  });

  // 소프트 어쿠스틱 킥 (1박, 3박)
  [0.0, barSec * 0.5].forEach((kOff) => {
    try {
      const kTime = t0 + kOff;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, kTime);
      osc.frequency.exponentialRampToValueAtTime(45, kTime + 0.09);
      gain.gain.setValueAtTime(0.08 * density, kTime);
      gain.gain.exponentialRampToValueAtTime(0.001, kTime + 0.11);
      osc.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(kTime); osc.stop(kTime + 0.12);
    } catch {}
  });

  // 보사 셰이커 / 마라카스 (16분음표 소프트 사운드)
  const step = barSec / 16;
  for (let i = 0; i < 16; i++) {
    try {
      const sTime = t0 + i * step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6000 + (i % 2) * 800, sTime);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(4800, sTime);
      const vol = (i % 2 === 1 ? 0.012 : 0.006) * density;
      gain.gain.setValueAtTime(vol, sTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, sTime + 0.03);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(sTime); osc.stop(sTime + 0.035);
    } catch {}
  }
}

// 4. 스페이스 앰비언트 칠아웃 펄스 (초저역 하트비트 & 성간 클릭)
function playAmbientDrums(ctx, t0, barSec, density, barIndex) {
  // 2마디마다 은은하게 뛰는 심우주 하트비트 펄스
  if (barIndex % 2 === 0) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(55, t0);
      osc.frequency.exponentialRampToValueAtTime(32, t0 + 0.25);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.09 * density, t0 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      osc.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(t0); osc.stop(t0 + 0.45);
    } catch {}
  }

  // 성간 크리스털 클릭 (공간감)
  [barSec * 0.33, barSec * 0.66].forEach((cOff, idx) => {
    try {
      const cTime = t0 + cOff;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(3200 + idx * 600, cTime);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(3500, cTime);
      filt.Q.setValueAtTime(8, cTime);
      gain.gain.setValueAtTime(0.02 * density, cTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, cTime + 0.08);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(cTime); osc.stop(cTime + 0.09);
    } catch {}
  });
}

// 5. 16비트 레트로 오락기 아케이드 퍼커션 (스퀘어 킥 + 칩튠 노이즈 버스트 스네어)
function playArcadeDrums(ctx, t0, barSec, density) {
  const step = barSec / 4;

  // 16비트 오락기 펀치 킥 (0박, 2박)
  [0, 2].forEach((b) => {
    try {
      const kTime = t0 + b * step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(160, kTime);
      osc.frequency.exponentialRampToValueAtTime(40, kTime + 0.06);
      gain.gain.setValueAtTime(0.11 * density, kTime);
      gain.gain.exponentialRampToValueAtTime(0.001, kTime + 0.09);
      osc.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(kTime); osc.stop(kTime + 0.1);
    } catch {}
  });

  // 칩튠 화이트노이즈 스네어 (1박, 3박)
  [1, 3].forEach((b) => {
    try {
      const sTime = t0 + b * step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, sTime);
      osc.frequency.exponentialRampToValueAtTime(180, sTime + 0.05);
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1800, sTime);
      filt.Q.setValueAtTime(2.0, sTime);
      gain.gain.setValueAtTime(0.075 * density, sTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, sTime + 0.08);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(sTime); osc.stop(sTime + 0.09);
    } catch {}
  });

  // 질주하는 16비트 아케이드 하이햇
  const subStep = barSec / 16;
  for (let i = 0; i < 16; i++) {
    try {
      const hTime = t0 + i * subStep;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filt = ctx.createBiquadFilter();
      osc.type = 'square';
      osc.frequency.setValueAtTime(8500 + (i % 2) * 1200, hTime);
      filt.type = 'highpass';
      filt.frequency.setValueAtTime(7000, hTime);
      const vol = (i % 2 === 1 ? 0.02 : 0.01) * density;
      gain.gain.setValueAtTime(vol, hTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, hTime + 0.025);
      osc.connect(filt); filt.connect(gain); gain.connect(getBgmMasterNode(ctx));
      osc.start(hTime); osc.stop(hTime + 0.03);
    } catch {}
  }
}

// ─────────────────────────────────────────────────────────────
// 트랙 전환 & 제어 함수들
// ─────────────────────────────────────────────────────────────

function advanceToNextLofiTrack() {
  const active = lofiBgmState.activeTracks && lofiBgmState.activeTracks.length > 0
    ? lofiBgmState.activeTracks
    : [1, 2, 3, 4, 5];
  const curIdx = active.indexOf(lofiBgmState.curTrackId);
  const nextIdx = (curIdx + 1) % active.length;
  lofiBgmState.curTrackId = active[nextIdx];
  store.set('lofiCurTrack', lofiBgmState.curTrackId);
  lofiBgmState.barIndex = 0;
}

function selectLofiTrack(trackId, immediatePlay = true) {
  lofiBgmState.curTrackId = trackId;
  if (SETTINGS_WINDOW) {
    send({ cmd: 'bgm-control', action: 'select-track', trackId });
    updateLofiUiDisplay();
    return;
  }
  lofiBgmState.barIndex = 0;
  store.set('lofiCurTrack', trackId);

  if (!lofiBgmState.activeTracks.includes(trackId)) {
    lofiBgmState.activeTracks.push(trackId);
    lofiBgmState.activeTracks.sort((a, b) => a - b);
    store.set('lofiActiveTracks', lofiBgmState.activeTracks);
  }

  if (immediatePlay) {
    lofiBgmState.enabled = true;
    store.set('bgmAutoPlay', true);
    if (lofiBgmState.source !== 'internal') {
      lofiBgmState.source = 'internal';
      store.set('bgmSource', 'internal');
      pauseYouTubeVideo();
    }
    startTurntableLofi();
    const tr = getCurLofiTrack();
    showToast(T(`▶ ${tr.name} 로 즉시 전환했습니다! 🎶`, `▶ Switched to ${tr.enName}! 🎶`), '🎵');
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function toggleLofiActiveTrack(trackId) {
  let active = [...lofiBgmState.activeTracks];
  if (active.includes(trackId)) {
    if (active.length <= 1) {
      showToast(T('⚠️ 최소 하나의 트랙은 켜져 있어야 합니다.', '⚠️ At least one track must be active.'), '⚠️');
      return;
    }
    active = active.filter((id) => id !== trackId);
  } else {
    active.push(trackId);
    active.sort((a, b) => a - b);
  }
  lofiBgmState.activeTracks = active;
  store.set('lofiActiveTracks', active);

  if (!active.includes(lofiBgmState.curTrackId)) {
    lofiBgmState.curTrackId = active[0];
    store.set('lofiCurTrack', active[0]);
    lofiBgmState.barIndex = 0;
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function toggleLofiLayer(layerKey) {
  lofiBgmState.layers[layerKey] = !lofiBgmState.layers[layerKey];
  store.set('lofiLayers', lofiBgmState.layers);
  const labels = {
    chords: T('🎹 코드', '🎹 Chords'),
    melody: T('✨ 멜로디', '✨ Melody'),
    bass: T('🎸 베이스', '🎸 Bass'),
    drums: T('🥁 심벌/드럼', '🥁 Drums')
  };
  const on = lofiBgmState.layers[layerKey];
  showToast(`${labels[layerKey] || layerKey} ${on ? T('켜짐', 'ON') : T('꺼짐', 'OFF')}`, on ? '🎶' : '🔇');
  if (on && !lofiBgmState.playing) {
    if (SETTINGS_WINDOW) {
      send({ cmd: 'bgm-control', action: 'set-playing', value: true });
    } else {
      startTurntableLofi();
    }
    store.set('bgmAutoPlay', true);
  }
  updateLofiUiDisplay();
  if (typeof refreshSettings === 'function') refreshSettings();
}

function stopTurntableLofi() {
  lofiBgmState.playing = false;
  if (lofiBgmState.timer) clearTimeout(lofiBgmState.timer);
  if (lofiBgmState.crackleNode) {
    try { lofiBgmState.crackleNode.stop(0); } catch {}
    lofiBgmState.crackleNode = null;
  }
  updateLofiUiDisplay();
}

let lofiUiUpdateCallbacks = [];
function updateLofiUiDisplay() {
  lofiUiUpdateCallbacks.forEach((cb) => {
    try { cb(); } catch {}
  });
  if (typeof updateMainBgmBar === 'function') {
    try { updateMainBgmBar(); } catch {}
  }
  if (typeof syncYtIframePosition === 'function') {
    try { syncYtIframePosition(); } catch {}
  }
  if (!SETTINGS_WINDOW && !WIDGET_WINDOW && !REMOTE) {
    broadcastBgmState();
  }
}


function drawTurntable(x, y, t) {
  curFurnitureBoxes.push({
    id: 'turntable',
    x, y, w: 14, h: 14,
    name: T('🎵 레트로 LP 턴테이블 (클릭: 로파이 코딩 비트)', '🎵 Retro Vinyl Turntable (Click: Lofi Beats)')
  });
  // 마호가니 원목 바디
  R(x, y + 3, 14, 10, '#5c3a21');
  R(x + 1, y + 2, 12, 1, '#78350f');
  P(x + 1, y + 13, '#2a1a0f'); P(x + 12, y + 13, '#2a1a0f');

  // 회전하는 블랙 LP판
  R(x + 2, y + 4, 7, 6, '#0f172a');
  P(x + 5, y + 6, tick(t, 350) ? '#ef4444' : '#f59e0b');
  // 톤암 & 바늘
  P(x + 9, y + 5, '#cbd5e1'); P(x + 8, y + 6, '#94a3b8');
  // 스피커 그릴
  R(x + 10, y + 5, 3, 5, '#1e293b');

  // 공중에 은은히 떠오르는 음표 (보라색 픽셀)
  if (tick(t, 450)) P(x + 8, y - 1, '#c084fc');
}

function drawBeanBag(x, y, t) {
  curFurnitureBoxes.push({
    id: 'bean_bag',
    x, y, w: 18, h: 12,
    name: T('🛋️ 마약 빈백 힐링 쿠션 (고양이와 직원의 쉼터)', '🛋️ Cozy Bean Bag Cushion (Relaxing lounge)')
  });
  // 민트/틸 컬러 푹신한 빈백 형태
  R(x + 2, y + 3, 14, 8, '#0d9488');
  R(x + 4, y + 1, 10, 3, '#14b8a6');
  R(x + 3, y + 4, 12, 5, '#2dd4bf');
  R(x + 1, y + 9, 16, 2, '#0f766e');
  P(x + 6, y + 2, '#99f6e4'); P(x + 7, y + 3, '#ccfbf1');
}

function drawCatWheel(x, y, t) {
  curFurnitureBoxes.push({
    id: 'cat_wheel',
    x, y, w: 18, h: 22,
    name: T('🎡 원목 캣휠 런닝머신 (클릭: 쌩쌩 회전)', '🎡 Wooden Cat Wheel (Click: Spin wheel)')
  });
  // 원목 A자 거치대
  R(x + 1, y + 19, 16, 3, '#78350f');
  P(x + 4, y + 18, '#475569'); P(x + 13, y + 18, '#475569');

  // 대형 원형 휠 외륜 & 내부 달리기 트랙
  R(x + 2, y, 14, 18, '#92400e');
  R(x + 4, y + 2, 10, 14, '#262626');
  R(x + 5, y + 3, 8, 12, '#404040');

  // 회전하는 바퀴살
  const spin = Math.floor(t / 200) % 4;
  if (spin === 0) { R(x + 8, y + 4, 2, 10, '#a16207'); }
  else if (spin === 1) { R(x + 5, y + 8, 8, 2, '#a16207'); }
  else if (spin === 2) { P(x + 6, y + 6, '#a16207'); P(x + 11, y + 11, '#a16207'); }
  else { P(x + 11, y + 6, '#a16207'); P(x + 6, y + 11, '#a16207'); }
  P(x + 8, y + 8, '#ca8a04'); P(x + 9, y + 8, '#ca8a04');
}

function drawCatTunnel(x, y, t) {
  curFurnitureBoxes.push({
    id: 'cat_tunnel',
    x, y, w: 18, h: 14,
    name: T('🍩 도넛 펠트 캣 터널 (바스락 숨바꼭질)', '🍩 Felt Cat Tunnel (Hide & seek)')
  });
  // 둥근 펠트 터널 바디
  R(x + 1, y + 2, 16, 10, '#64748b');
  R(x + 2, y + 1, 14, 2, '#94a3b8');
  // 터널 내부 어두운 입구 구멍
  R(x + 4, y + 4, 10, 6, '#1e293b');
  // 중앙 도넛 방석
  R(x + 6, y + 5, 6, 4, '#f59e0b');
  // 장난감 방울
  P(x + 5, y + 4, tick(t, 450) ? '#fb7185' : '#f43f5e');
}

function drawCoffeeBar(x, y, t) {
  curFurnitureBoxes.push({ id: 'coffee_bar', x, y, w: 22, h: 24, name: T('☕ 에스프레소 머신 & 바', '☕ Espresso Bar') });
  // 원목 카운터 베이스
  R(x, y + 10, 22, 14, '#7c5230');
  R(x, y + 10, 22, 2, '#9c6a42');
  // 메탈 에스프레소 머신 본체
  R(x + 2, y + 2, 12, 8, '#d4d8e0');
  R(x + 3, y, 10, 2, '#9aa2b4');
  // 듀얼 포터필터 & 드립 트레이
  R(x + 4, y + 7, 2, 3, '#2a2a30');
  R(x + 9, y + 7, 2, 3, '#2a2a30');
  R(x + 3, y + 9, 10, 1, '#404550');
  // 김 모락모락 애니메이션
  const ph = (t / 340) | 0;
  P(x + 5 + (ph % 2), y - 1 - (ph % 3), 'rgba(255,255,255,0.7)');
  // 시럽 병 & 머그잔 적재
  R(x + 16, y + 3, 2, 7, '#b8860b');
  R(x + 19, y + 4, 2, 6, '#8b4513');
  P(x + 15, y + 2, '#ffffff');
}

function drawVendingMachine(x, y, t) {
  curFurnitureBoxes.push({ id: 'vending_machine', x, y, w: 18, h: 28, name: T('🥤 레트로 음료 자판기', '🥤 Retro Vending Machine') });
  // 레드 캐비닛
  R(x, y, 18, 28, '#dc2626');
  R(x + 1, y - 1, 16, 1, '#ef4444');
  // 음료 디스플레이 유리창
  R(x + 2, y + 3, 14, 11, '#1e293b');
  // 1열 캔음료 (블루, 그린, 오렌지, 옐로우)
  P(x + 4, y + 5, '#38bdf8'); P(x + 7, y + 5, '#4ade80'); P(x + 10, y + 5, '#fb923c'); P(x + 13, y + 5, '#facc15');
  // 2열 캔음료 (레드, 퍼플, 시안, 라임)
  P(x + 4, y + 9, '#f43f5e'); P(x + 7, y + 9, '#a855f7'); P(x + 10, y + 9, '#38bdf8'); P(x + 13, y + 9, '#4ade80');
  // 조명 깜빡임 효과
  if (tick(t, 900)) R(x + 2, y + 3, 14, 1, 'rgba(255,255,255,0.4)');
  // 동전 투입구 & 잔돈 반환 레버
  P(x + 13, y + 16, '#ffd700'); P(x + 14, y + 18, '#22c55e');
  // 하단 캔 배출구 플랩
  R(x + 3, y + 21, 12, 5, '#1e1b2e');
  R(x + 5, y + 21, 8, 1, '#94a3b8');
}

function drawCatTower(x, y, t) {
  curFurnitureBoxes.push({
    id: 'cat_tower',
    x, y, w: 18, h: 32,
    name: T('🏰 원목 캣타워 (고양이의 아늑한 놀이터 & 전망대)', '🏰 Wooden Cat Tower (Cat playground & perch)')
  });
  // 삼줄 기둥 & 받침대
  R(x + 2, y + 28, 14, 4, '#a27b5c');
  R(x + 7, y + 8, 4, 20, '#d7b38c');
  for (let py = y + 9; py < y + 28; py += 3) R(x + 7, py, 4, 1, '#b88d66');
  // 중간 발판 & 상단 캣타워 전망대
  R(x + 3, y + 18, 12, 2, '#a27b5c');
  R(x + 2, y + 7, 14, 3, '#a27b5c');
  // 매달린 장난감 방울 (흔들림)
  const sway = tick(t, 550) ? 1 : 0;
  R(x + 4, y + 10, 1, 4, '#e2e8f0');
  P(x + 4 + sway, y + 14, '#ef4444');

  // 상단 전망대 푹신한 양모 방석 & 발자국 자수 (고양이가 올라오면 실제 고양이가 렌더링됨)
  R(x + 3, y + 3, 12, 4, '#fef3c7');
  R(x + 2, y + 4, 1, 3, '#fde68a');
  R(x + 15, y + 4, 1, 3, '#fde68a');
  R(x + 3, y + 6, 12, 1, '#fde68a');
  P(x + 8, y + 5, '#f59e0b');
  P(x + 7, y + 4, '#f59e0b');
  P(x + 9, y + 4, '#f59e0b');
}

function drawArcadeCabinet(x, y, t) {
  curFurnitureBoxes.push({ id: 'arcade_cabinet', x, y, w: 18, h: 30, name: T('🕹️ 8비트 아케이드 오락기', '🕹️ 8-bit Arcade') });
  // 네이비/퍼플 캐비닛 바디
  R(x + 1, y, 16, 28, '#1e1b4b');
  R(x + 2, y + 1, 14, 26, '#312e81');
  // 상단 네온 마키 (불빛)
  R(x + 3, y + 2, 12, 4, '#ec4899');
  R(x + 4, y + 3, 10, 2, '#f472b6');
  // CRT 모니터 (스페이스 인베이더 점멸)
  R(x + 3, y + 7, 12, 10, '#020617');
  const b = tick(t, 350) ? 2 : 0;
  P(x + 6 + b, y + 10, '#22c55e'); P(x + 8 + b, y + 10, '#22c55e');
  P(x + 7 + b, y + 11, '#4ade80');
  P(x + 5, y + 14, '#38bdf8'); P(x + 11, y + 13, '#eab308');
  // 컨트롤 패널 & 조이스틱
  R(x + 2, y + 18, 14, 4, '#475569');
  P(x + 5, y + 18, '#ef4444'); P(x + 5, y + 19, '#94a3b8');
  P(x + 9, y + 19, '#3b82f6'); P(x + 12, y + 19, '#eab308');
  // 코인 투입구 2개
  R(x + 5, y + 23, 8, 4, '#0f172a');
  P(x + 7, y + 24, '#f59e0b'); P(x + 10, y + 24, '#f59e0b');
}

function drawTechBookshelf(x, y, t) {
  curFurnitureBoxes.push({ id: 'tech_bookshelf', x, y, w: 16, h: 25, name: T('📚 개발 서적 서가', '📚 Tech Bookshelf') });
  // 오크 책장 프레임 & 뒤판
  R(x, y, 16, 25, '#5c3a21');
  R(x + 1, y + 1, 14, 23, '#3e2716');
  // 3단 선반
  R(x + 1, y + 8, 14, 2, '#7a4e2d');
  R(x + 1, y + 16, 14, 2, '#7a4e2d');
  R(x + 1, y + 23, 14, 2, '#7a4e2d');
  // 1단 책들 (파란색, 빨간색, 금색 서적)
  R(x + 2, y + 2, 2, 6, '#2563eb');
  R(x + 5, y + 3, 3, 5, '#dc2626');
  R(x + 9, y + 2, 2, 6, '#d97706');
  R(x + 12, y + 4, 2, 4, '#16a34a');
  // 2단 책들 (보라색 매뉴얼, 시안 바인더)
  R(x + 2, y + 10, 4, 6, '#9333ea');
  R(x + 7, y + 11, 2, 5, '#0284c7');
  R(x + 10, y + 10, 3, 6, '#e11d48');
  // 3단 (미니 트로피 & 책)
  P(x + 3, y + 20, '#ffd700'); P(x + 3, y + 21, '#d97706');
  R(x + 7, y + 19, 6, 4, '#64748b');
}


// ── 🎄 겨울 & 크리스마스 시즌 오브젝트 렌더링 (v1.9.4) ──
function drawXmasTree(x, y, t) {
  const uX = Math.round(x);
  const uY = Math.round(y);
  curFurnitureBoxes.push({ id: 'xmas_tree', x: uX, y: uY, w: 16, h: 24, name: T('🎄 크리스마스 트리', '🎄 Christmas Tree') });
  R(uX + 7, uY + 18, 3, 4, '#5c3a21');
  R(uX + 2, uY + 13, 13, 5, '#15803d');
  R(uX + 4, uY + 8, 9, 5, '#16a34a');
  R(uX + 6, uY + 3, 5, 5, '#22c55e');
  P(uX + 8, uY + 1, '#facc15');
  P(uX + 7, uY + 2, '#fde047');
  P(uX + 9, uY + 2, '#fde047');
  P(uX + 8, uY + 3, '#facc15');
  const blink = Math.floor(t / 280) % 3;
  P(uX + 4, uY + 15, blink === 0 ? '#ef4444' : '#fb7185');
  P(uX + 8, uY + 14, blink === 1 ? '#38bdf8' : '#60a5fa');
  P(uX + 12, uY + 16, blink === 2 ? '#facc15' : '#fef08a');
  P(uX + 6, uY + 10, blink === 2 ? '#ec4899' : '#f472b6');
  P(uX + 10, uY + 9, blink === 0 ? '#38bdf8' : '#22d3ee');
  R(uX, uY + 19, 4, 3, '#ef4444');
  P(uX + 2, uY + 19, '#facc15');
  R(uX + 13, uY + 18, 4, 4, '#3b82f6');
  P(uX + 15, uY + 18, '#ffffff');
}

function drawSnowGlobe(x, y, t) {
  const uX = Math.round(x);
  const uY = Math.round(y);
  curFurnitureBoxes.push({ id: 'snow_globe', x: uX, y: uY, w: 12, h: 12, name: T('🔮 낭만 스노우볼', '🔮 Snow Globe') });
  R(uX + 2, uY + 8, 8, 3, '#78350f');
  R(uX + 1, uY + 1, 10, 7, 'rgba(186, 230, 253, 0.55)');
  R(uX + 5, uY + 4, 2, 4, '#15803d');
  const sOff = (Math.floor(t / 400) % 3);
  P(uX + 3 + sOff, uY + 3, '#ffffff');
  P(uX + 7 - sOff, uY + 5, '#ffffff');
}

let winterSnowflakes = null;
function drawSnowflakes(t) {
  const m = new Date().getMonth();
  const isWinter = [10, 11, 0, 1].includes(m);
  if (!isWinter) return;
  if (!winterSnowflakes) {
    winterSnowflakes = [];
    for (let i = 0; i < 32; i++) {
      winterSnowflakes.push({
        x: Math.random() * logicalW,
        y: Math.random() * logicalH,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.3 + Math.random() * 0.45,
        size: Math.random() > 0.8 ? 2 : 1,
        alpha: 0.35 + Math.random() * 0.5
      });
    }
  }
  ctx.save();
  for (const s of winterSnowflakes) {
    s.y += s.vy;
    s.x += s.vx + Math.sin(t / 600 + s.y / 15) * 0.12;
    if (s.y > logicalH) { s.y = 0; s.x = Math.random() * logicalW; }
    if (s.x < 0) s.x = logicalW;
    if (s.x > logicalW) s.x = 0;
    ctx.fillStyle = `rgba(240, 248, 255, ${s.alpha})`;
    ctx.fillRect(Math.round(s.x * U), Math.round(s.y * U), Math.round(s.size * U), Math.round(s.size * U));
  }
  ctx.restore();
}

function drawMonsteraPlant(x, y, t) {
  curFurnitureBoxes.push({ id: 'monstera_plant', x, y, w: 14, h: 20, name: T('🌿 몬스테라 관엽식물', '🌿 Monstera Plant') });
  // 테라코타 화분
  R(x + 2, y + 12, 10, 8, '#c2410c');
  R(x + 1, y + 11, 12, 2, '#ea580c');
  // 몬스테라 줄기
  R(x + 5, y + 6, 1, 6, '#15803d');
  R(x + 8, y + 4, 1, 8, '#166534');
  // 큼직한 구멍 뚫린 몬스테라 잎들
  R(x, y + 2, 5, 5, '#22c55e'); P(x + 2, y + 3, PAL.wall);
  R(x + 5, y - 2, 6, 6, '#16a34a'); P(x + 7, y, PAL.wall);
  R(x + 9, y + 2, 4, 5, '#4ade80');
}

function drawLoungeSofa(x, y, t) {
  curFurnitureBoxes.push({ id: 'lounge_sofa', x, y, w: 26, h: 18, name: T('🛋️ 패브릭 휴게 소파', '🛋️ Lounge Sofa') });
  // 소파 등받이
  R(x + 2, y, 22, 8, '#0e7490');
  R(x + 12, y, 1, 8, '#155e75');
  // 푹신한 좌판 방석
  R(x + 2, y + 8, 22, 6, '#06b6d4');
  R(x + 12, y + 8, 1, 6, '#0891b2');
  // 팔걸이 좌우
  R(x, y + 3, 3, 11, '#155e75');
  R(x + 23, y + 3, 3, 11, '#155e75');
  // 원목 소파 다리
  R(x + 3, y + 14, 2, 3, '#78350f');
  R(x + 21, y + 14, 2, 3, '#78350f');
  // 포인트 옐로우 쿠션
  R(x + 4, y + 4, 4, 4, '#eab308');
}

// ── 가구 클릭 상호작용 및 파티클 ──

let floatingHearts = [];

function spawnHearts(px, py) {
  for (let i = 0; i < 3; i++) {
    floatingHearts.push({
      x: px + (Math.random() * 8 - 4),
      y: py,
      birth: Date.now(),
    });
  }
}

function drawFloatingHearts(t) {
  if (floatingHearts.length === 0) return;
  const now = Date.now();
  floatingHearts = floatingHearts.filter((h) => now - h.birth < 1600);
  ctx.save();
  for (const h of floatingHearts) {
    const elapsed = (now - h.birth) / 1600;
    const y = (h.y - elapsed * 20) * U;
    const x = (h.x + Math.sin(elapsed * 7) * 2.5) * U;
    const alpha = 1.0 - elapsed;
    ctx.font = `${Math.round(11 * U)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillText('💖', x, y);
  }
  ctx.restore();
}

function hitFurniture(cx, cy) {
  const mx = cx / U, my = cy / U;
  return curFurnitureBoxes.find((b) => mx >= b.x && mx < b.x + b.w && my >= b.y && my < b.y + b.h) || null;
}

// ───────────────────────────── 🐾 오피스 자율 반려묘 시스템 ─────────────────────────────

let activeCatSims = new Map();
let lastCatTs = 0;

const CAT_REACTIONS = [
  '앗, 고양이가 키보드를... 🐾',
  '고양이님 오타는 안돼요 💦',
  '심쿵... 너무 귀여워서 코딩 불가 💕',
  '냥이님의 코드 리뷰 통과! 🐱',
  '엔터 누르지 마~ 아직 커밋 전이야 😱',
  '따뜻해서 좋은가 봐... 식빵 굽는 중 🍞',
];

function getActiveCatSims() {
  if (!isCatsEnabledGlobal()) return [];
  const types = getAdoptedCatTypes();
  const list = [];
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  const disabled = Array.isArray(state.disabledCats) ? state.disabledCats : [];
  for (const type of types) {
    if (disabled.includes(type)) continue;
    if (!activeCatSims.has(type)) {
      const breed = CAT_BREEDS[type] || CAT_BREEDS.cheese;
      activeCatSims.set(type, {
        type,
        breed,
        name: state.names?.[type] || breed.defaultName,
        x: 40 + Math.random() * 80,
        y: WALL_H + 15 + Math.random() * 30,
        targetX: 40 + Math.random() * 80,
        targetY: WALL_H + 15 + Math.random() * 30,
        state: 'idle',
        dir: 1,
        stateTimer: 2000 + Math.random() * 2000,
        targetDesk: null,
        jumpProgress: 0,
        jumpStart: { x: 0, y: 0 },
        jumpEnd: { x: 0, y: 0 },
        jumpNextState: 'idle',
        bubbleText: '',
        bubbleTimer: 0,
        hungerTimer: 180000 + Math.random() * 120000,
        poopTimer: 240000 + Math.random() * 180000,
      });
    }
    const cat = activeCatSims.get(type);
    cat.name = state.names?.[type] || cat.breed.defaultName;
    list.push(cat);
  }
  return list;
}

function hitOfficeCat(cx, cy) {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adopted || !isCatsEnabledGlobal()) return null;
  const mx = cx / U, my = cy / U;
  const cats = getActiveCatSims();
  for (const cat of cats) {
    if (mx >= cat.x - 4 && mx <= cat.x + 16 && my >= cat.y - 5 && my <= cat.y + 14) {
      return cat;
    }
  }
  return null;
}

function petOfficeCat(cat) {
  if (REMOTE) {
    playRetroSound(Math.random() < 0.5 ? 'cat' : 'purr');
    spawnHearts(cat.x + 6, cat.y - 2);
    cat.state = 'petted';
    cat.stateTimer = 2600;
    cat.bubbleText = T('골골송... 💕', 'Purrr... 💕');
    cat.bubbleTimer = 2600;
    showToast(T(`💕 ${cat.name}(이)를 쓰다듬었습니다! 골골송을 부릅니다.`, `💕 Petted ${cat.name}! Purring happily.`), '🐱');
    return;
  }
  officeCatState.affection = Math.min(100, (officeCatState.affection || 50) + 2);
  officeCatState.pettedTotal = (officeCatState.pettedTotal || 0) + 1;

  const today = new Date().toDateString();
  let bonus = 0;
  if (officeCatState.lastPetDate !== today) {
    officeCatState.lastPetDate = today;
    bonus = 10;
    addCoins(bonus, T('오늘의 고양이 첫 교감', 'Daily first cat pet'));
  }
  saveOfficeCatState();
  if (!REMOTE) shareToApp();

  playRetroSound(Math.random() < 0.5 ? 'cat' : 'purr');
  spawnHearts(cat.x + 6, cat.y - 2);
  cat.state = 'petted';
  cat.stateTimer = 2600;
  const stage = getCatGrowthStage(cat.type);
  cat.bubbleText = stage === 'baby' ? T('먕! 🍼 (성장 +1일!)', 'Mew! 🍼 (+1d growth!)') :
                   stage === 'junior' ? T('골골... ⚡ (성장 +1일!)', 'Purr... ⚡ (+1d growth!)') :
                   T('골골송... 💕', 'Purrr... 💕');
  cat.bubbleTimer = 2600;
  addCatGrowthBonus(cat.type, 1);
  recordDailyQuestProgress('daily_cat');

  if (bonus > 0) {
    showToast(T(`💕 ${cat.name}(이)가 기분 좋게 골골송을 부릅니다! (일일 첫 교감: +10🪙, 친밀도: ${officeCatState.affection}%)`, `💕 ${cat.name} purrs happily! (+10🪙, Affection: ${officeCatState.affection}%)`), '🐱');
  } else {
    showToast(T(`💕 ${cat.name}(이)를 쓰다듬었습니다! (친밀도: ${officeCatState.affection}%)`, `💕 Petted ${cat.name}! (Affection: ${officeCatState.affection}%)`), '🐱');
  }

  markQuest('cat_purr_master');
}

function renameOfficeCat(cat) {
  const curName = cat.name;
  const newName = prompt(T(`🐱 고양이 [${curName}]의 새 이름을 지어주세요:`, `🐱 Enter a new name for cat [${curName}]:`), curName);
  if (newName && newName.trim() && newName.trim() !== curName) {
    cat.name = newName.trim();
    if (!officeCatState.names) officeCatState.names = {};
    officeCatState.names[cat.type] = cat.name;
    saveOfficeCatState();
    if (!REMOTE) shareToApp();
    playRetroSound('cat');
    spawnHearts(cat.x + 5, cat.y - 2);
    showToast(T(`🐱 고양이 이름이 「${cat.name}」(으)로 변경되었습니다!`, `🐱 Cat renamed to "${cat.name}"!`), '🐱');
  }
}

function getCatStateDesc(state) {
  switch (state) {
    case 'walk': return T('사무실 순찰 중 🐾', 'Patrolling office 🐾');
    case 'loaf': return T('따끈따끈 식빵 굽는 중 🍞', 'Loafing peacefully 🍞');
    case 'onDesk': return T('직원 책상 점령 중 💻', 'On employee desk 💻');
    case 'onMonitor': return T('모니터 위 명당 점령 🖥️', 'On top of monitor 🖥️');
    case 'eating': return T('사료 냠냠 먹는 중 🥣', 'Eating kibble 🥣');
    case 'pooping': return T('화장실 감자 생산 중 🚽', 'In the litter box 🚽');
    case 'onTower': return T('캣타워 전망대에서 감시 중 🏰', 'On cat tower perch 🏰');
    case 'inBox': return T('택배 상자에 쏙 숨는 중 📦', 'Hiding in box 📦');
    case 'petted': return T('골골송 부르며 애교 부리는 중 💕', 'Purring happily 💕');
    default: return T('사무실 호기심 가득 탐색 중 ✨', 'Exploring office ✨');
  }
}

function walkToRandomFloor(cat) {
  cat.targetX = clamp(20 + Math.random() * (logicalW - 48), 16, Math.max(20, logicalW - 24));
  cat.targetY = clamp(WALL_H + 8 + Math.random() * (logicalH - WALL_H - 18), WALL_H + 6, Math.max(WALL_H + 10, logicalH - 10));
  cat.state = 'walk';
  cat.stateTimer = 5000;
}

function startCatJump(cat, end, nextState) {
  cat.jumpStart = { x: cat.x, y: cat.y };
  cat.jumpEnd = { x: end.x, y: end.y };
  cat.jumpProgress = 0;
  cat.state = 'jump';
  cat.jumpNextState = nextState;
}

function updateSingleCat(cat, dt, ts) {
  if (cat.bubbleTimer > 0) cat.bubbleTimer -= dt;
  if (cat.hungerTimer > 0) cat.hungerTimer -= dt;
  if (cat.poopTimer > 0) cat.poopTimer -= dt;

  if (cat.state === 'walk') {
    const dx = cat.targetX - cat.x;
    const dy = cat.targetY - cat.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1.2) {
      cat.x = cat.targetX;
      cat.y = cat.targetY;
      if (cat.targetDesk && Math.hypot(cat.targetDesk.x + 10 - cat.x, cat.targetDesk.y + 48 - cat.y) < 6) {
        // 책상 착지 준비 완료 ➔ 책상 위 또는 모니터 위로 점프!
        const goMonitor = Math.random() < 0.45;
        const targetPos = goMonitor
          ? { x: cat.targetDesk.x + 35, y: cat.targetDesk.y + 16 }
          : { x: cat.targetDesk.x + 36, y: cat.targetDesk.y + 34 };
        startCatJump(cat, targetPos, goMonitor ? 'onMonitor' : 'onDesk');
      } else if (isFurniturePlaced('cat_food_bowl') && !officeCatState.foodEmpty && Math.hypot(logicalW - 24 - 8 - cat.x, WALL_H + 37 - cat.y) < 5) {
        cat.state = 'eating';
        cat.dir = 1;
        cat.stateTimer = 4500;
        cat.bubbleText = '🐟 오독오독 냠냠';
        cat.bubbleTimer = 3500;
      } else if (isFurniturePlaced('cat_litter_box') && (officeCatState.poopCount || 0) < 10 && Math.hypot(logicalW - 24 + 2 - cat.x, WALL_H + 51 - cat.y) < 5) {
        cat.state = 'pooping';
        cat.dir = 1;
        cat.stateTimer = 4500;
        cat.bubbleText = '끙... 💩';
        cat.bubbleTimer = 3000;
      } else if (isFurniturePlaced('cat_box') && Math.hypot(6 + 2 - cat.x, WALL_H + 60 - cat.y) < 4) {
        cat.state = 'inBox';
        cat.stateTimer = 10000 + Math.random() * 8000;
        cat.bubbleText = '📦 아늑하다냥';
        cat.bubbleTimer = 2500;
      } else if (isFurniturePlaced('cat_scratch_post') && Math.hypot(6 + 8 - cat.x, WALL_H + 72 - cat.y) < 5) {
        cat.state = 'scratching';
        cat.stateTimer = 4500;
        cat.bubbleText = '🪵 벅벅벅!';
        cat.bubbleTimer = 2500;
      } else if (isFurniturePlaced('cat_wheel') && Math.hypot(6 + 4 - cat.x, WALL_H + 102 - cat.y) < 5) {
        cat.state = 'loaf';
        cat.stateTimer = 4500;
        cat.bubbleText = T('🎡 캣휠 전력질주\n우다다!', '🎡 Wheel sprint\nZoomies!');
        cat.bubbleTimer = 3500;
      } else if (isFurniturePlaced('cat_tunnel') && Math.hypot(logicalW - 46 + 4 - cat.x, WALL_H + 52 - cat.y) < 5) {
        cat.state = 'inBox';
        cat.stateTimer = 6000;
        cat.bubbleText = '🍩 터널 속 쏙 숨었다냥!';
        cat.bubbleTimer = 2500;
      } else if (isFurniturePlaced('bean_bag') && Math.hypot(logicalW - 46 + 3 - cat.x, WALL_H + 38 - cat.y) < 5) {
        cat.state = 'loaf';
        cat.stateTimer = 8000;
        cat.bubbleText = '☁️ 푹신하다냥...';
        cat.bubbleTimer = 2500;
      } else {
        const roll = Math.random();
        if (roll < 0.45) {
          cat.state = 'idle';
          cat.stateTimer = 3000 + Math.random() * 3000;
        } else if (roll < 0.8) {
          cat.state = 'loaf';
          cat.stateTimer = 6000 + Math.random() * 6000;
        } else {
          walkToRandomFloor(cat);
        }
      }
    } else {
      cat.dir = dx >= 0 ? 1 : -1;
      const speed = 0.5 * (dt / 33);
      cat.x += (dx / dist) * speed;
      cat.y += (dy / dist) * speed;
    }
  } else if (cat.state === 'jump') {
    cat.jumpProgress = Math.min(1, cat.jumpProgress + (dt / 500));
    const p = cat.jumpProgress;
    cat.x = cat.jumpStart.x + (cat.jumpEnd.x - cat.jumpStart.x) * p;
    const linY = cat.jumpStart.y + (cat.jumpEnd.y - cat.jumpStart.y) * p;
    cat.y = linY - 14 * Math.sin(p * Math.PI);
    if (p >= 1) {
      cat.x = cat.jumpEnd.x;
      cat.y = cat.jumpEnd.y;
      cat.state = cat.jumpNextState;
      cat.stateTimer = 10000 + Math.random() * 10000;
      if (cat.state === 'onDesk') {
        if (cat.targetDesk) {
          cat.targetDesk.catReaction = T(CAT_REACTIONS[Math.floor(Math.random() * CAT_REACTIONS.length)], '🐾 Cat on keyboard!');
          cat.targetDesk.catReactionExpires = ts + 4500;
        }
        spawnHearts(cat.x + 4, cat.y - 2);
        markQuest('desk_invader');
      }
    }
  } else {
    // idle, loaf, onDesk, onMonitor, eating, pooping, onTower, inBox, scratching, petted
    cat.stateTimer -= dt;
    if (cat.stateTimer <= 0) {
      if (cat.state === 'onDesk' || cat.state === 'onMonitor') {
        const floorX = cat.targetDesk ? cat.targetDesk.x + 8 + Math.random() * 16 : cat.x;
        const floorY = cat.targetDesk ? cat.targetDesk.y + 48 : cat.y + 24;
        startCatJump(cat, { x: floorX, y: floorY }, 'walk');
        cat.targetDesk = null;
      } else if (cat.state === 'eating') {
        officeCatState.foodPortions = 10;
        officeCatState.foodEmpty = false;
        saveOfficeCatState();
        cat.hungerTimer = 300000 + Math.random() * 240000; // 5~9분 주기
        cat.bubbleText = T('🐟 오독오독 맛있다냥! ✨', '🐟 Munch munch yummy! ✨');
        cat.bubbleTimer = 2500;
        spawnHearts(cat.x + 4, cat.y - 2);
        walkToRandomFloor(cat);
      } else if (cat.state === 'pooping') {
        officeCatState.poopCount = 0;
        saveOfficeCatState();
        cat.poopTimer = 360000 + Math.random() * 240000; // 6~10분 주기
        cat.bubbleText = T('✨ 시원하다냥!', '✨ Feels so fresh!');
        cat.bubbleTimer = 2500;
        walkToRandomFloor(cat);
      } else {
        // 바닥에서 다음 행동 결정
        if (cat.hungerTimer <= 0 && isFurniturePlaced('cat_food_bowl') && !officeCatState.foodEmpty) {
          cat.targetX = Math.max(10, logicalW - 24 - 8);
          cat.targetY = WALL_H + 37;
          cat.state = 'walk';
        } else if (cat.poopTimer <= 0 && isFurniturePlaced('cat_litter_box') && (officeCatState.poopCount || 0) < 10) {
          cat.targetX = Math.max(10, logicalW - 24 + 2);
          cat.targetY = WALL_H + 51;
          cat.state = 'walk';
        } else if (desks && desks.length > 0 && Math.random() < 0.38) {
          const d = desks[Math.floor(Math.random() * desks.length)];
          cat.targetDesk = d;
          cat.targetX = d.x + 10;
          cat.targetY = d.y + 48;
          cat.state = 'walk';
        } else if (isFurniturePlaced('cat_tower') && Math.random() < 0.20) {
          startCatJump(cat, { x: logicalW - 22 + 4, y: WALL_H + 2 }, 'onTower');
        } else if (isFurniturePlaced('cat_wheel') && Math.random() < 0.18) {
          cat.targetX = 6 + 4;
          cat.targetY = WALL_H + 102;
          cat.state = 'walk';
        } else if (isFurniturePlaced('cat_tunnel') && Math.random() < 0.18) {
          cat.targetX = logicalW - 46 + 4;
          cat.targetY = WALL_H + 52;
          cat.state = 'walk';
        } else if (isFurniturePlaced('bean_bag') && Math.random() < 0.18) {
          cat.targetX = logicalW - 46 + 3;
          cat.targetY = WALL_H + 38;
          cat.state = 'walk';
        } else if (isFurniturePlaced('cat_box') && Math.random() < 0.15) {
          cat.targetX = 6 + 2;
          cat.targetY = WALL_H + 56;
          cat.state = 'walk';
        } else if (isFurniturePlaced('cat_scratch_post') && Math.random() < 0.15) {
          cat.targetX = 6 + 8;
          cat.targetY = WALL_H + 72;
          cat.state = 'walk';
        } else {
          walkToRandomFloor(cat);
        }
      }
    }
  }

  cat.x = clamp(cat.x, 6, Math.max(10, logicalW - 16));
  cat.y = clamp(cat.y, WALL_H + 1, Math.max(WALL_H + 6, logicalH - 8));
}

function drawPixelCat(cat, t) {
  const pal = cat.breed.palette;
  const x = Math.round(cat.x);
  const y = Math.round(cat.y);
  const dir = cat.dir;
  const stage = getCatGrowthStage(cat.type);

  if (stage === 'baby') {
    const bboxW = 8;
    const cP = (dx, dy, c) => {
      const rx = dir === 1 ? x + dx : x + (bboxW - 1 - dx);
      P(rx, y + dy, c);
    };
    const cR = (dx, dy, w, h, c) => {
      const rx = dir === 1 ? x + dx : x + (bboxW - dx - w);
      R(rx, y + dy, w, h, c);
    };

    if (cat.state === 'loaf' || cat.state === 'sit' || cat.state === 'onMonitor' || cat.state === 'onTower' || cat.state === 'onDesk') {
      const breath = tick(t, 800) ? 1 : 0;
      cR(1, 2 - breath, 6, 3, pal.base);
      cR(4, 1 - breath, 4, 3, pal.base);
      cP(4, -breath, pal.ear || pal.dark);
      cP(6, -breath, pal.ear || pal.dark);
      cP(5, 2 - breath, pal.eye);
      cP(6, 2 - breath, pal.eye);
      cP(6, 3 - breath, pal.nose);
      cP(7, 2 - breath, pal.base);
      cR(2, 4 - breath, 4, 1, pal.white);
      if (cat.type === 'cheese') {
        cP(2, 2 - breath, pal.dark);
        cP(4, 2 - breath, pal.dark);
      } else if (cat.type === 'calico') {
        cP(2, 2 - breath, pal.dark);
        cP(3, 3 - breath, pal.black);
      }
      const tailWag = tick(t, 250) ? 1 : 0;
      cP(0, 3 - breath, pal.dark);
      cP(0, 2 - breath, pal.base);
    } else if (cat.state === 'inBox') {
      cP(4, 0, pal.ear || pal.dark);
      cP(6, 0, pal.ear || pal.dark);
      cR(3, 1, 4, 3, pal.base);
      cP(4, 2, pal.eye);
      cP(5, 2, pal.eye);
      cP(5, 3, pal.nose);
      cP(6, 2, pal.base);
    } else if (cat.state === 'pooping') {
      cR(1, 1, 5, 4, pal.base);
      cR(4, 1, 4, 3, pal.base);
      cP(4, 0, pal.ear || pal.dark);
      cP(6, 0, pal.ear || pal.dark);
      cP(5, 2, pal.eye);
      cP(6, 2, pal.nose);
      cP(7, 2, pal.base);
      cP(0, 3, pal.dark);
    } else if (cat.state === 'eating') {
      const dip = tick(t, 200) ? 1 : 0;
      cR(1, 2, 5, 3, pal.base);
      cR(4, 1 + dip, 4, 3, pal.base);
      cP(4, 0 + dip, pal.ear || pal.dark);
      cP(6, 0 + dip, pal.ear || pal.dark);
      cP(6, 3 + dip, pal.nose);
      cP(7, 2 + dip, pal.base);
      cR(2, 4, 4, 1, pal.white);
      const tailWag = tick(t, 180) ? 1 : 0;
      cP(0, 3, pal.dark);
      cP(0 - tailWag, 2, pal.base);
    } else if (cat.state === 'petted') {
      cR(1, 2, 5, 3, pal.base);
      cR(4, 1, 4, 3, pal.base);
      cP(4, 0, pal.ear || pal.dark);
      cP(6, 0, pal.ear || pal.dark);
      cP(5, 1, pal.dark);
      cP(6, 1, pal.dark);
      cP(6, 2, pal.nose);
      cP(7, 2, pal.base);
      cR(2, 4, 4, 1, pal.white);
      const fastTail = tick(t, 100) ? 1 : 0;
      cP(0, 2, pal.dark);
      cP(0 + fastTail, 1, pal.base);
    } else {
      const isWalk = cat.state === 'walk';
      const step = isWalk ? tick(t, 140, 4) : 0;
      const bob = isWalk && (step === 1 || step === 3) ? 1 : 0;

      // 둥글고 통통한 아기 몸통 (w=5, h=3)
      cR(1, 2 - bob, 5, 3, pal.base);
      if (cat.type === 'cheese') {
        cP(2, 2 - bob, pal.dark);
        cP(4, 2 - bob, pal.dark);
      } else if (cat.type === 'calico') {
        cP(2, 2 - bob, pal.dark);
        cP(4, 3 - bob, pal.black);
      }
      cR(2, 4 - bob, 3, 1, pal.white);

      // 앙증맞은 대두 머리 (w=4, h=3)
      cR(4, 0 - bob, 4, 3, pal.base);
      cP(4, -1 - bob, pal.ear || pal.dark);
      cP(6, -1 - bob, pal.ear || pal.dark);

      // 초롱초롱한 큰 눈망울
      if (cat.type === 'white') {
        cP(5, 1 - bob, pal.eye);
        cP(6, 1 - bob, pal.eyeR || pal.eye);
      } else {
        cP(5, 1 - bob, pal.eye);
        cP(6, 1 - bob, pal.eye);
      }

      // 얼굴 안쪽 핑크 코 & 볼살 (부리 모양 탈피)
      cP(6, 2 - bob, pal.nose);
      cP(7, 2 - bob, pal.base);
      cR(5, 3 - bob, 2, 1, pal.white);

      // 살짝 말린 앙증맞은 당근 꼬리
      const tailWag = tick(t, 220) ? 1 : 0;
      cP(0, 3 - bob, pal.dark);
      cP(0, 2 - bob, pal.dark);
      cP(0 - tailWag, 1 - bob, pal.base);

      // 숏다리 솜방망이 발 (닭다리처럼 3px 뻗지 않고 1px 앙증맞은 발)
      if (isWalk) {
        const fstep = (step === 0 ? 1 : step === 2 ? -1 : 0);
        const bstep = (step === 1 ? 1 : step === 3 ? -1 : 0);
        cP(5 + fstep, 5, pal.white);
        cP(2 + bstep, 5, pal.white);
      } else {
        cP(5, 5, pal.white);
        cP(2, 5, pal.white);
      }
    }
    return;
  }

  if (stage === 'junior') {
    const bboxW = 10;
    const cP = (dx, dy, c) => {
      const rx = dir === 1 ? x + dx : x + (bboxW - 1 - dx);
      P(rx, y + dy, c);
    };
    const cR = (dx, dy, w, h, c) => {
      const rx = dir === 1 ? x + dx : x + (bboxW - dx - w);
      R(rx, y + dy, w, h, c);
    };

    if (cat.state === 'loaf' || cat.state === 'sit' || cat.state === 'onMonitor' || cat.state === 'onTower' || cat.state === 'onDesk') {
      const breath = tick(t, 900) ? 1 : 0;
      cR(1, 2 - breath, 6, 3, pal.base);
      cR(5, 1 - breath, 4, 3, pal.base);
      cP(6, -breath, pal.dark);
      cP(8, -breath, pal.ear || pal.dark);
      cP(8, 2 - breath, pal.dark);
      cP(9, 2 - breath, pal.nose);
      cR(2, 4 - breath, 4, 1, pal.white);
      if (cat.type === 'cheese') {
        cP(3, 2 - breath, pal.dark);
        cP(5, 2 - breath, pal.dark);
      } else if (cat.type === 'calico') {
        cP(3, 2 - breath, pal.dark);
        cP(4, 3 - breath, pal.black);
      }
      const tailWag = tick(t, 350) ? 1 : 0;
      cP(0, 3, pal.dark);
      cP(0, 2 - breath - tailWag, pal.base);
    } else if (cat.state === 'inBox') {
      cP(4, 0, pal.dark); cP(6, 0, pal.ear || pal.dark);
      cR(3, 1, 4, 3, pal.base);
      cP(6, 2, pal.eye);
      cP(7, 3, pal.nose);
    } else if (cat.state === 'pooping') {
      cR(2, 1, 5, 4, pal.base);
      cR(6, 2, 3, 3, pal.base);
      cP(6, 1, pal.dark); cP(8, 1, pal.ear || pal.dark);
      cP(8, 3, pal.dark);
      cP(9, 4, pal.nose);
      cP(1, 2, pal.dark);
    } else if (cat.state === 'eating') {
      const dip = tick(t, 220) ? 1 : 0;
      cR(1, 2, 6, 3, pal.base);
      cR(6, 2 + dip, 3, 3, pal.base);
      cP(6, 1 + dip, pal.dark); cP(8, 1 + dip, pal.ear || pal.dark);
      cP(9, 3 + dip, pal.nose);
      const tailWag = tick(t, 200) ? 1 : 0;
      cP(0, 2, pal.dark); cP(0, 1 - tailWag, pal.base);
      cR(2, 4, 4, 1, pal.white);
    } else if (cat.state === 'petted') {
      cR(1, 2, 6, 3, pal.base);
      cR(6, 1, 4, 3, pal.base);
      cP(7, 0, pal.dark); cP(9, 0, pal.ear || pal.dark);
      cP(9, 2, pal.nose);
      const fastTail = tick(t, 110) ? 1 : 0;
      cP(1, 1, pal.dark);
      cP(1 + fastTail, 0, pal.base);
      cR(2, 4, 5, 1, pal.white);
    } else {
      const isWalk = cat.state === 'walk';
      const step = isWalk ? tick(t, 120, 4) : 0;
      const bob = isWalk && (step === 1 || step === 3) ? 1 : 0;

      cR(2, 2 - bob, 6, 3, pal.base);
      if (cat.type === 'cheese') {
        cP(4, 2 - bob, pal.dark);
        cP(6, 2 - bob, pal.dark);
      } else if (cat.type === 'calico') {
        cP(4, 2 - bob, pal.dark);
        cP(5, 3 - bob, pal.black);
      }

      cR(6, 0 - bob, 4, 3, pal.base);
      cP(7, -1 - bob, pal.dark);
      cP(9, -1 - bob, pal.ear || pal.dark);

      if (cat.type === 'white') {
        cP(8, 1 - bob, pal.eye);
        cP(9, 1 - bob, pal.eyeR || pal.eye);
      } else {
        cP(8, 1 - bob, pal.eye);
      }
      cP(9, 2 - bob, pal.nose);
      cR(6, 3 - bob, 2, 1, pal.white);

      const tailWag = tick(t, 220) ? 1 : 0;
      cP(1, 2 - bob, pal.dark);
      cP(0, 1 - bob, pal.dark);
      cP(0, -bob - tailWag, pal.base);

      if (isWalk) {
        const fstep = (step === 0 ? 1 : step === 2 ? -1 : 0);
        const bstep = (step === 1 ? 1 : step === 3 ? -1 : 0);
        cP(7, 4 - bob, pal.base);
        if (bob === 1) cP(7, 4, pal.base);
        cP(7 + fstep, 5, pal.base);
        cP(7 + fstep, 6, pal.white);

        cP(3, 4 - bob, pal.base);
        if (bob === 1) cP(3, 4, pal.base);
        cP(3 + bstep, 5, pal.base);
        cP(3 + bstep, 6, pal.white);
      } else {
        cP(7, 4, pal.base);
        cP(7, 5, pal.base);
        cP(7, 6, pal.white);

        cP(3, 4, pal.base);
        cP(3, 5, pal.base);
        cP(3, 6, pal.white);
      }
    }
    return;
  }

  // 3. adult (성묘 - 완성형 스탠다드 13px)
  const cP = (dx, dy, c) => {
    const rx = dir === 1 ? x + dx : x + (12 - dx);
    P(rx, y + dy, c);
  };
  const cR = (dx, dy, w, h, c) => {
    const rx = dir === 1 ? x + dx : x + (13 - dx - w);
    R(rx, y + dy, w, h, c);
  };

  if (cat.state === 'loaf' || cat.state === 'sit' || cat.state === 'onMonitor' || cat.state === 'onTower' || cat.state === 'onDesk') {
    const breath = tick(t, 1000) ? 1 : 0;
    cR(2, 2 - breath, 8, 4, pal.base);
    cR(7, 1 - breath, 4, 4, pal.base);
    cP(8, -breath, pal.dark);
    cP(10, -breath, pal.ear || pal.dark);
    cP(10, 2 - breath, pal.dark);
    cP(11, 3 - breath, pal.nose);
    cR(3, 5 - breath, 6, 1, pal.white);
    if (cat.type === 'cheese') {
      cP(4, 3 - breath, pal.dark);
      cP(6, 3 - breath, pal.dark);
    }
    if (cat.state === 'onMonitor') {
      const tailSwing = tick(t, 350) ? 1 : 0;
      cP(1, 4, pal.dark);
      cP(1, 5, pal.dark);
      cP(1 + tailSwing, 6, pal.base);
    } else {
      const tailWag = tick(t, 450) ? 1 : 0;
      cP(1, 4, pal.dark);
      cP(0, 3 - tailWag, pal.base);
    }
  } else if (cat.state === 'inBox') {
    cP(5, 0, pal.dark); cP(7, 0, pal.ear || pal.dark);
    cR(4, 1, 5, 3, pal.base);
    cP(7, 2, pal.eye);
    cP(8, 3, pal.nose);
  } else if (cat.state === 'pooping') {
    cR(3, 1, 6, 5, pal.base);
    cR(7, 2, 4, 3, pal.base);
    cP(8, 1, pal.dark); cP(10, 1, pal.ear || pal.dark);
    cP(10, 3, pal.dark);
    cP(11, 4, pal.nose);
    cP(1, 2, pal.dark);
  } else if (cat.state === 'eating') {
    const dip = tick(t, 220) ? 1 : 0;
    cR(2, 2, 7, 4, pal.base);
    cR(7, 2 + dip, 4, 4, pal.base);
    cP(8, 1 + dip, pal.dark); cP(10, 1 + dip, pal.ear || pal.dark);
    cP(11, 4 + dip, pal.nose);
    const tailWag = tick(t, 200) ? 1 : 0;
    cP(1, 2, pal.dark); cP(0, 1 - tailWag, pal.base);
    cR(3, 5, 5, 1, pal.white);
  } else if (cat.state === 'petted') {
    cR(2, 2, 8, 4, pal.base);
    cR(7, 1, 4, 4, pal.base);
    cP(9, 2, pal.ear || pal.dark);
    cP(11, 2, pal.ear || pal.dark);
    cP(10, 3, pal.nose);
    cP(8, 0, pal.dark); cP(10, 0, pal.ear || pal.dark);
    const fastTail = tick(t, 120) ? 1 : 0;
    cP(2, 1, pal.dark);
    cP(2 + fastTail, 0, pal.base);
    cP(2 + fastTail, -1, pal.base);
    cR(3, 5, 6, 1, pal.white);
  } else {
    const isWalk = cat.state === 'walk';
    const step = isWalk ? tick(t, 130, 4) : 0;
    const bob = isWalk && (step === 1 || step === 3) ? 1 : 0;

    cR(3, 2 - bob, 7, 3, pal.base);
    cR(8, 0 - bob, 4, 4, pal.base);
    cP(9, -1 - bob, pal.dark);
    cP(11, -1 - bob, pal.ear || pal.dark);
    if (cat.type === 'white') {
      cP(10, 1 - bob, pal.eye);
      cP(11, 1 - bob, pal.eyeR || pal.eye);
    } else {
      cP(11, 1 - bob, pal.eye);
    }
    cP(12, 2 - bob, pal.nose);
    cR(7, 3 - bob, 3, 2, pal.white);

    if (isWalk) {
      const fstep = (step === 0 ? 1 : step === 2 ? -1 : 0);
      const bstep = (step === 1 ? 1 : step === 3 ? -1 : 0);
      // 앞다리 쌍 (몸통 연결 + 워킹 양말)
      cR(8, 4 - bob, 2, 1, pal.base);
      if (bob === 1) cR(8, 4, 2, 1, pal.base);
      cP(9 + fstep, 5, pal.base);
      cP(9 + fstep, 6, pal.white);
      cP(8 - fstep, 5, pal.dark);
      cP(8 - fstep, 6, pal.white);

      // 뒷다리 쌍 (몸통 연결 + 워킹 양말)
      cR(3, 4 - bob, 2, 1, pal.base);
      if (bob === 1) cR(3, 4, 2, 1, pal.base);
      cP(4 + bstep, 5, pal.base);
      cP(4 + bstep, 6, pal.white);
      cP(3 - bstep, 5, pal.dark);
      cP(3 - bstep, 6, pal.white);
    } else {
      // 앞다리 (2px 너비, 바닥까지 닿는 2px 양말)
      cR(8, 4, 2, 1, pal.base);
      cR(8, 5, 2, 1, pal.base);
      cR(8, 6, 2, 1, pal.white);

      // 뒷다리 (2px 너비, 바닥까지 닿는 2px 양말)
      cR(4, 4, 2, 1, pal.base);
      cR(4, 5, 2, 1, pal.base);
      cR(4, 6, 2, 1, pal.white);
    }

    const tailWag = tick(t, 280) ? 1 : 0;
    cP(2, 2 - bob, pal.dark);
    cP(1, 1 - bob, pal.dark);
    cP(1, -bob - tailWag, pal.base);

    if (cat.type === 'cheese') {
      cP(5, 2 - bob, pal.dark);
      cP(7, 2 - bob, pal.dark);
    } else if (cat.type === 'calico') {
      cP(5, 2 - bob, pal.dark);
      cP(6, 3 - bob, pal.black);
    }
  }
}

function updateAndDrawOfficeCats(ts) {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adopted || !isCatsEnabledGlobal()) return;
  const cats = getActiveCatSims();
  if (cats.length === 0) return;

  const dt = lastCatTs ? Math.min(100, ts - lastCatTs) : 33;
  lastCatTs = ts;

  for (const cat of cats) {
    updateSingleCat(cat, dt, ts);
    drawPixelCat(cat, ts);
  }
}

function drawCatOverlays(t) {
  const state = (remoteShare?.cat) ? remoteShare.cat : officeCatState;
  if (!state.adopted || !isCatsEnabledGlobal()) return;
  const cats = getActiveCatSims();
  const bubbleMaxW = Math.max(180, Math.round(CELL_W * U - 6));
  for (const cat of cats) {
    if (cat.bubbleText && cat.bubbleTimer > 0) {
      drawBubble(cat.x * U, (cat.y - 8) * U, cat.bubbleText, BUBBLE.normal, t, bubbleMaxW);
    }
  }
}

function drawCatFoodBowl(x, y, t) {
  const portions = 10;
  curFurnitureBoxes.push({
    id: 'cat_food_bowl',
    x: x - 2, y: y - 8, w: 20, h: 18,
    name: portions <= 0
      ? T('🥣 고양이 밥그릇 (사료 바닥남! 클릭: 10회분 가득 채우기 & +5🪙)', '🥣 Food Bowl (Empty! Click: Fill 10 servings & +5🪙)')
      : T(`🥣 고양이 밥그릇 (사료 잔여: ${portions}/10회분 - 클릭 시 리필)`, `🥣 Food Bowl (${portions}/10 servings left - Click to refill)`)
  });
  // 실리콘 식기 매트
  R(x, y + 2, 16, 7, '#cbd5e1');
  R(x + 1, y + 1, 14, 1, '#e2e8f0');

  // 좌측 사료 그릇
  R(x + 1, y + 2, 6, 5, '#94a3b8');
  R(x + 2, y + 3, 4, 3, '#475569');
  if (portions >= 7) {
    P(x + 2, y + 3, '#b45309'); P(x + 3, y + 3, '#f59e0b');
    P(x + 4, y + 4, '#d97706'); P(x + 5, y + 3, '#b45309');
    P(x + 3, y + 4, '#92400e');
  } else if (portions >= 3) {
    P(x + 2, y + 3, '#b45309'); P(x + 4, y + 4, '#d97706');
    P(x + 3, y + 4, '#92400e');
  } else if (portions >= 1) {
    P(x + 3, y + 4, '#d97706');
  } else {
    P(x + 4, y + 4, '#78350f');
  }

  // 우측 신선한 물그릇
  R(x + 9, y + 2, 6, 5, '#94a3b8');
  R(x + 10, y + 3, 4, 3, '#0284c7');
  const shimmer = tick(t, 450) ? 1 : 0;
  P(x + 11 + shimmer, y + 3, '#7dd3fc');
  P(x + 12 - shimmer, y + 4, '#38bdf8');
}

function drawCatLitterBox(x, y, t) {
  const pCount = officeCatState.poopCount || 0;
  curFurnitureBoxes.push({
    id: 'cat_litter_box',
    x: x - 2, y: y - 8, w: 24, h: 22,
    name: pCount > 0
      ? T(`🚽 고양이 화장실 (감자/맛동산: ${pCount}/10개 - 클릭: 싹 청소하고 +${pCount * 10}🪙 받기)`, `🚽 Litter Box (${pCount}/10 poops - Click: Clean & get +${pCount * 10}🪙)`)
      : T('🚽 모래 고양이 화장실 (깨끗함 ✨ 0/10)', '🚽 Litter Box (Clean ✨ 0/10)')
  });
  // 민트/하늘색 플라스틱 화장실 트레이
  R(x, y + 2, 20, 10, '#0284c7');
  R(x + 1, y + 1, 18, 2, '#38bdf8');
  // 고운 벤토나이트 모래 바닥
  R(x + 2, y + 3, 16, 7, '#fef08a');
  for (let sx = x + 3; sx < x + 17; sx += 4) P(sx, y + 5, '#fde047');
  for (let sx = x + 4; sx < x + 16; sx += 4) P(sx, y + 7, '#eab308');

  // 사이드 모래 삽 (Scoop)
  R(x + 18, y, 2, 6, '#f43f5e');
  P(x + 18, y + 6, '#be123c');

  // 감자 / 맛동산 (똥) 오브젝트 (최대 10개까지 자연스럽게 렌더링)
  if (pCount >= 1) {
    R(x + 4, y + 5, 3, 2, '#78350f');
    P(x + 5, y + 4, '#92400e');
  }
  if (pCount >= 2) {
    R(x + 10, y + 6, 3, 2, '#78350f');
    P(x + 11, y + 5, '#92400e');
  }
  if (pCount >= 3) {
    R(x + 14, y + 4, 3, 2, '#78350f');
    P(x + 15, y + 3, '#92400e');
  }
  if (pCount >= 5) {
    R(x + 7, y + 3, 3, 2, '#78350f');
    P(x + 8, y + 2, '#92400e');
  }
  if (pCount >= 7) {
    R(x + 12, y + 7, 3, 2, '#78350f');
    P(x + 13, y + 6, '#92400e');
  }
  if (pCount >= 9) {
    R(x + 3, y + 7, 3, 2, '#78350f');
    P(x + 4, y + 6, '#92400e');
  }
}

function drawCatBox(x, y, t) {
  curFurnitureBoxes.push({ id: 'cat_box', x, y, w: 18, h: 12, name: T('📦 마성의 택배 상자 (고양이의 안식처)', '📦 Cardboard Box (Cat sanctuary)') });
  R(x, y + 2, 18, 10, '#b45309');
  R(x + 1, y + 1, 16, 2, '#d97706');
  R(x + 2, y + 3, 14, 8, '#78350f');
  R(x + 3, y + 6, 4, 3, '#ffffff');
  R(x + 9, y + 7, 7, 1, '#fde047');
}

function drawCatScratchPost(x, y, t) {
  curFurnitureBoxes.push({ id: 'cat_scratch_post', x, y, w: 14, h: 22, name: T('🪵 원목 기둥 스크래처', '🪵 Scratch Post') });
  R(x, y + 18, 14, 4, '#78350f');
  R(x + 1, y + 17, 12, 1, '#92400e');
  R(x + 4, y, 6, 18, '#d7b38c');
  for (let py = y + 1; py < y + 18; py += 2) R(x + 4, py, 6, 1, '#b88d66');
  const sway = tick(t, 400) ? 1 : 0;
  P(x + 7 + sway, y - 1, '#ef4444');
}

function cleanCatLitter(b) {
  const count = officeCatState.poopCount || 0;
  if (REMOTE) {
    playRetroSound('stretch');
    spawnHearts(b.x + 10, b.y + 4);
    showToast(T('🚽 PC와 연동된 고양이 화장실입니다 ✨', '🚽 Synced with PC cat litter box ✨'), '🚽');
    return;
  }
  officeCatState.poopCount = 0;
  officeCatState.poopCleanedTotal = (officeCatState.poopCleanedTotal || 0) + 1;
  officeCatState.affection = Math.min(100, (officeCatState.affection || 50) + 5);
  saveOfficeCatState();
  const activeCats = getAdoptedCatTypes();
  for (const cType of activeCats) {
    addCatGrowthBonus(cType, 1);
  }
  addCoins(10, T('고양이 화장실 청소', 'Cleaned cat litter'));
  shareToApp();
  playRetroSound('coin');
  spawnHearts(b.x + 10, b.y + 4);
  showToast(T('🧹 화장실 모래를 뽀송뽀송하게 정리했습니다! 💖 (+10🪙)', '🧹 Refilled and cleaned cat litter box! 💖 (+10🪙)'), '🚽');
  markQuest('poop_cleaner');
}

function refillCatFood(b) {
  if (REMOTE) {
    playRetroSound('coin');
    spawnHearts(b.x + 8, b.y + 3);
    showToast(T('🥣 PC와 연동된 고양이 식기입니다 🐟', '🥣 Synced with PC cat food bowl 🐟'), '🥣');
    return;
  }
  officeCatState.foodPortions = 10;
  officeCatState.foodEmpty = false;
  officeCatState.affection = Math.min(100, (officeCatState.affection || 50) + 5);
  saveOfficeCatState();
  const activeCats = getAdoptedCatTypes();
  for (const cType of activeCats) {
    addCatGrowthBonus(cType, 1);
  }
  addCoins(5, T('사료 리필 보너스', 'Refilled food bonus'));
  recordDailyQuestProgress('daily_cat');
  shareToApp();
  playRetroSound('coin');
  spawnHearts(b.x + 8, b.y + 3);
  showToast(T('🥣 고양이들에게 신선한 참치캔 간식을 주었습니다! 💖 (+5🪙)', '🥣 Treated cats with yummy tuna! 💖 (+5🪙)'), '🐟');
  const sims = getActiveCatSims();
  for (const cat of sims) {
    if (cat.hungerTimer <= 20000 && cat.state !== 'eating') {
      cat.targetX = Math.max(10, logicalW - 24 - 8);
      cat.targetY = WALL_H + 37;
      cat.state = 'walk';
    }
  }
}

function interactFurniture(b) {
  if (!b.id.startsWith('cat_')) recordDailyQuestProgress('daily_furniture');
  if (b.id === 'cat_tower') {
    playRetroSound('cat');
    spawnHearts(b.x + 8, b.y + 3);
    markQuest('office_cat');
  } else if (b.id === 'cat_litter_box') {
    cleanCatLitter(b);
  } else if (b.id === 'cat_food_bowl') {
    refillCatFood(b);
  } else if (b.id === 'cat_box') {
    playRetroSound('cat');
    spawnHearts(b.x + 9, b.y + 6);
    showToast(T('📦 바스락바스락! 고양이가 상자 안에서 편안하게 몸을 웅크립니다.', '📦 Rustle rustle! Cat curls up in the box.'), '📦');
  } else if (b.id === 'cat_scratch_post') {
    playRetroSound('cat');
    spawnHearts(b.x + 7, b.y + 10);
    showToast(T('🪵 벅벅벅! 시원하게 발톱을 긁으며 스트레스를 풉니다.', '🪵 Scratch scratch! Relieving stress.'), '🪵');
  } else if (b.id === 'coffee_bar') {
    playRetroSound('coffee');
    spawnHearts(b.x + 11, b.y + 4);
    markQuest('coffee_break');
    triggerDevMeme(false);
  } else if (b.id === 'arcade_cabinet') {
    playRetroSound('arcade');
    spawnHearts(b.x + 9, b.y + 8);
    openArcadeModal();
  } else if (b.id === 'xmas_tree') {
    playRetroSound('buy');
    spawnHearts(b.x + 8, b.y + 6, 'sparkle');
    showToast(T('🎄 반짝반짝! 크리스마스 트리가 영롱한 불빛을 냅니다. 메리 크리스마스! ✨', '🎄 Merry Christmas!'), '🎄');
  } else if (b.id === 'snow_globe') {
    playRetroSound('coin');
    spawnHearts(b.x + 6, b.y + 4, 'sparkle');
    showToast(T('🔮 스노우볼을 살짝 흔들자 반짝이는 펄 눈송이가 흩날립니다.', '🔮 Shook the snow globe!'), '🔮');
  } else if (b.id === 'vending_machine') {
    playRetroSound('vending');
    spawnHearts(b.x + 9, b.y + 12);
    if (Math.random() < 0.25) {
      addCoins(5, T('자판기 잔돈 반환구 동전 발견', 'Coin found in vending machine'));
      playRetroSound('coin');
      showToast(T('🪙 짤랑! 자판기 잔돈 반환구에서 5 코인을 발견했습니다!', '🪙 Clink! Found 5 coins in the vending machine!'), '🪙');
    }
  } else if (b.id === 'tech_bookshelf') {
    playRetroSound('coin');
    addCoins(1, '책갈피 코인 발견');
    spawnHearts(b.x + 8, b.y + 8);
  } else if (b.id === 'monstera_plant') {
    playRetroSound('coin');
    spawnHearts(b.x + 7, b.y + 6);
  } else if (b.id === 'lounge_sofa') {
    playRetroSound('stretch');
    spawnHearts(b.x + 13, b.y + 6);
  } else if (b.id === 'neon_sign') {
    playRetroSound('test');
    spawnHearts(b.x + 13, b.y + 6);
    showToast(T('💡 네온사인이 화려하게 반짝입니다! KEEP CODING ✨', '💡 Neon sign glows brightly! KEEP CODING ✨'), '💡');
  } else if (b.id === 'aquarium') {
    playRetroSound('coin');
    spawnHearts(b.x + 10, b.y + 8);
    if (Math.random() < 0.3) {
      addCoins(5, T('어항 조개 속 행운의 동전', 'Lucky coin in fish tank'));
      playRetroSound('coin');
      showToast(T('🐠 물고기들에게 밥을 주었습니다! 조개 속에서 🪙 5 코인을 발견했습니다!', '🐠 Fed the fish! Found 5 coins inside a seashell!'), '🐠');
    } else {
      showToast(T('🐠 뻐끔뻐끔! 열대어들이 먹이를 먹으며 기분 좋게 헤엄칩니다.', '🐠 Fed the fish! Swimming happily.'), '🐠');
    }
  } else if (b.id === 'server_rack') {
    playRetroSound('arcade');
    spawnHearts(b.x + 7, b.y + 12);
    addCoins(5, T('서버 정기 점검 보너스', 'Server maintenance bonus'));
    playRetroSound('coin');
    showToast(T('🖧 서버 정기 점검 완료! (+5🪙)', '🖧 Server maintenance complete! (+5🪙)'), '🖧');
  } else if (b.id === 'coffee_table') {
    playRetroSound('coffee');
    spawnHearts(b.x + 8, b.y + 6);
    showToast(T('🍵 따뜻한 허브티 한 잔의 여유를 즐깁니다. 머리가 맑아집니다.', '🍵 Enjoying a hot cup of herbal tea.'), '🍵');
  } else if (b.id === 'turntable') {
    toggleTurntableLofi(b);
  } else if (b.id === 'bean_bag') {
    playRetroSound('stretch');
    spawnHearts(b.x + 9, b.y + 6);
    showToast(T('☁️ 푹신푹신한 마약 빈백에 누워 잠시 피로를 풉니다.', '☁️ Sinking into the cozy bean bag.'), '🛋️');
  } else if (b.id === 'cat_wheel') {
    playRetroSound('arcade');
    spawnHearts(b.x + 9, b.y + 10);
    showToast(T('🎡 캣휠이 쌩쌩 신나게 돌아갑니다! 고양이들의 인기 1등 운동기구.', '🎡 Spun the cat wheel!'), '🎡');
  } else if (b.id === 'cat_tunnel') {
    playRetroSound('stretch');
    spawnHearts(b.x + 9, b.y + 6);
    showToast(T('🐾 바스락바스락! 고양이가 터널 속을 쏙 통과하며 놉니다.', '🐾 Rustle rustle! Cat runs through the tunnel.'), '🍩');
  }
}

// ───────────────────────────── 방: 바닥·벽·창문·장식 ─────────────────────────────

function drawFloor() {
  const theme = getCurOfficeTheme();
  const pal = theme.pal;
  R(0, WALL_H, logicalW, logicalH - WALL_H, pal.floorA);
  for (let y = WALL_H, row = 0; y < logicalH; y += 8, row++) {
    if (row % 2) R(0, y + 1, logicalW, 7, pal.floorB);
    R(0, y, logicalW, 1, pal.floorLine);
    const off = (row * 23) % 40;
    for (let x = -off; x < logicalW; x += 40) R(x, y + 1, 1, 7, pal.floorLine);
  }
}

function getLightingKind() {
  const mode = store.get('light_mode', 'auto');
  if (mode === 'day' || mode === 'dusk' || mode === 'night' || mode === 'dawn') return mode;
  const d = new Date();
  return skyAtHour(d.getHours() + d.getMinutes() / 60).kind;
}

function skyAtHour(h) {
  if (h >= 7 && h < 17) return { top: '#7fc0ec', bottom: '#c4e6f8', kind: 'day' };
  if (h >= 17 && h < 20.5) return { top: '#7a5e9c', bottom: '#f2a46a', kind: 'dusk' };
  if (h >= 5.5 && h < 7) return { top: '#9fc6e8', bottom: '#f5c79c', kind: 'dawn' };
  return { top: '#141a38', bottom: '#26305c', kind: 'night' };
}

function skyAt(h) {
  const kind = getLightingKind();
  if (kind === 'night') return { top: '#141a38', bottom: '#26305c', kind: 'night' };
  if (kind === 'dusk') return { top: '#7a5e9c', bottom: '#f2a46a', kind: 'dusk' };
  if (kind === 'dawn') return { top: '#9fc6e8', bottom: '#f5c79c', kind: 'dawn' };
  return { top: '#7fc0ec', bottom: '#c4e6f8', kind: 'day' };
}

function drawWall(t) {
  const theme = getCurOfficeTheme();
  const pal = theme.pal;
  R(0, 0, logicalW, WALL_H, pal.wall);
  for (let x = 0; x < logicalW; x += 10) R(x, 0, 1, WALL_H - 10, pal.wallStripe);
  R(0, WALL_H - 10, logicalW, 8, pal.wainscot);
  R(0, WALL_H - 10, logicalW, 1, pal.wainscotHi);
  R(0, WALL_H - 2, logicalW, 2, pal.base);

  // 회사 간판 — 폭은 사무실 이름에 맞추고, 시계·화분·창문은 그 오른쪽에 둔다
  const pw = plaqueWidth();
  R(6, 8, pw, 14, pal.plaque);
  R(7, 9, pw - 2, 12, pal.plaqueIn);
  P(9, 11, '#c9a46a'); P(pw + 2, 11, '#c9a46a'); P(9, 18, '#c9a46a'); P(pw + 2, 18, '#c9a46a');

  const d = new Date();
  drawClock(pw + 12, 8, d);

  // 창문(지금 시각에 맞춘 하늘). 오른쪽 위 상태 표시줄에 가리지 않는 곳까지만 낸다.
  const sky = skyAt(d.getHours() + d.getMinutes() / 60);
  const hudW = Math.ceil((hudEl.offsetWidth + 24) / U);
  const left = pw + 36, right = logicalW - hudW;
  const n = Math.max(0, Math.floor((right - left) / 72));
  const windowXs = [];
  for (let i = 0; i < n; i++) {
    const x = Math.round(left + ((right - left) / n) * (i + 0.5)) - 17;
    windowXs.push(x);
    drawWindow(x, 6, sky, t, i);
  }

  // 화이트보드: 창문 사이에 공간이 있으면 가운데 걸고, 창문이 1개면 창문 오른쪽에 배치
  if (n >= 2) {
    const wx = Math.round((windowXs[0] + 34 + windowXs[1]) / 2) - 11;
    drawWhiteboard(wx, 8);
    curWhiteboardBox = { x: wx, y: 8, w: 24, h: 18 };
  } else if (n === 1 && logicalW - hudW > windowXs[0] + 64) {
    const wx = windowXs[0] + 40;
    drawWhiteboard(wx, 8);
    curWhiteboardBox = { x: wx, y: 8, w: 24, h: 18 };
  } else {
    curWhiteboardBox = null;
  }

  drawPlant(pw + 30, WALL_H - 14);
  drawCooler(logicalW - 20, WALL_H - 26);

  // 구매한 벽면 가구 렌더링 (서로 겹치지 않게 좌표 분리)
  if (isFurniturePlaced('tech_bookshelf')) drawTechBookshelf(pw + 44, WALL_H - 27, t);
  if (isFurniturePlaced('monstera_plant')) drawMonsteraPlant(pw + 62, WALL_H - 20, t);
  if (isFurniturePlaced('neon_sign')) drawNeonSign(pw + 78, 8, t);
  if (isFurniturePlaced('aquarium')) drawAquarium(logicalW - 88, WALL_H - 26, t);
  if (isFurniturePlaced('vending_machine')) drawVendingMachine(logicalW - 66, WALL_H - 30, t);
  if (isFurniturePlaced('coffee_bar')) drawCoffeeBar(logicalW - 44, WALL_H - 26, t);
  if (isFurniturePlaced('xmas_tree')) drawXmasTree(logicalW - 110, WALL_H - 24, t);
  if (isFurniturePlaced('snow_globe')) drawSnowGlobe(pw + 30, WALL_H - 12, t);
}

function boardCounts() {
  const n = { mine: 0, work: 0, rest: 0 };
  for (const s of data.sessions) n[boardCol(s)]++;
  return n;
}

/** 벽의 팀 현황판: 줄마다 내 차례(빨강)·일하는 중(주황)·쉬는 중(회색) 직원 수만큼 칸을 채운다(여섯까지). */
function drawWhiteboard(x, y) {
  R(x - 1, y - 1, 24, 18, PAL.frameDark);
  R(x, y, 22, 16, '#f8fafc');
  R(x + 2, y + 2, 8, 1, '#3b82f6');
  const n = boardCounts();
  [['mine', '#ef4444'], ['work', '#f59e0b'], ['rest', '#94a3b8']].forEach(([key, color], row) => {
    const ly = y + 4 + row * 3;
    R(x + 2, ly + 1, 18, 1, '#e2e8f0');
    for (let i = 0; i < Math.min(6, n[key]); i++) R(x + 2 + i * 3, ly, 2, 2, color);
  });
  // 하단 펜 받침대 & 펜·지우개
  R(x + 2, y + 15, 18, 1, '#94a3b8');
  P(x + 4, y + 14, '#ef4444'); P(x + 6, y + 14, '#3b82f6'); P(x + 8, y + 14, '#10b981');
  R(x + 13, y + 14, 3, 1, '#334155');
}

function drawWindow(x, y, sky, t, i) {
  R(x - 1, y - 1, 36, 26, PAL.frameDark);
  R(x, y, 34, 24, PAL.frame);
  R(x + 2, y + 2, 30, 10, sky.top);
  R(x + 2, y + 12, 30, 10, sky.bottom);

  g.save();
  g.beginPath(); g.rect(x + 2, y + 2, 30, 20); g.clip();
  if (sky.kind === 'night') {
    // 밤하늘: 여러 속도로 반짝이는 별들
    for (let k = 0; k < 6; k++) {
      if (tick(t, 600 + k * 110, 3) === 0) continue;
      P(x + 3 + (hash('s' + i + k) % 28), y + 3 + (hash('t' + k + i) % 17), '#f4f1d0');
    }
    // 초승달과 부드러운 달빛
    if (i === 0) {
      R(x + 23, y + 4, 4, 4, '#fff9d6');
      R(x + 25, y + 4, 2, 2, sky.top);
      P(x + 22, y + 5, '#fffde8');
    }
    // 가끔 지나가는 별똥별(유성) 애니메이션 (약 13초 주기)
    const starCycle = t % 13000;
    if (i === 0 && starCycle < 1100) {
      const prog = starCycle / 1100;
      const mx = Math.round(x + 3 + prog * 24);
      const my = Math.round(y + 3 + prog * 13);
      P(mx, my, '#ffffff');
      P(mx - 1, my - 1, '#e0e8ff');
      P(mx - 2, my - 2, 'rgba(255,255,255,0.4)');
    }
  } else if (sky.kind === 'dusk') {
    // 노을: 지는 주황빛 태양과 붉게 물든 구름
    if (i === 0) {
      R(x + 20, y + 10, 5, 4, '#ff7043');
      R(x + 21, y + 9, 3, 1, '#ffab91');
    }
    const cx = Math.round(((t / 320 + i * 19) % 48) - 8);
    R(x + 2 + cx, y + 7 + (i % 2) * 5, 8, 2, 'rgba(255,180,160,0.85)');
    R(x + 4 + cx, y + 6 + (i % 2) * 5, 4, 1, 'rgba(255,210,180,0.9)');
  } else if (sky.kind === 'dawn') {
    // 새벽/아침: 부드럽게 떠오르는 해와 파스텔빛 구름
    if (i === 0) {
      R(x + 6, y + 12, 5, 3, '#ffd54f');
      R(x + 7, y + 11, 3, 1, '#fff59d');
    }
    const cx = Math.round(((t / 280 + i * 19) % 48) - 8);
    R(x + 2 + cx, y + 7 + (i % 2) * 5, 8, 2, 'rgba(255,230,210,0.85)');
    R(x + 4 + cx, y + 6 + (i % 2) * 5, 4, 1, 'rgba(255,245,230,0.9)');
  } else {
    // 낮: 황금빛 태양과 흘러가는 구름
    if (i === 0) {
      R(x + 23, y + 4, 5, 5, '#ffe57f');
      R(x + 24, y + 3, 3, 1, '#fff59d');
      R(x + 24, y + 9, 3, 1, '#fff59d');
    }
    const cx = Math.round(((t / 260 + i * 19) % 48) - 8);
    R(x + 2 + cx, y + 7 + (i % 2) * 5, 8, 2, 'rgba(255,255,255,0.85)');
    R(x + 4 + cx, y + 6 + (i % 2) * 5, 4, 1, 'rgba(255,255,255,0.85)');
  }
  g.restore();

  R(x + 16, y + 2, 2, 20, PAL.frame);
  R(x + 2, y + 11, 30, 2, PAL.frame);
  R(x - 2, y + 24, 38, 2, PAL.sill);
}

function drawClock(x, y, d) {
  R(x, y, 15, 15, PAL.frameDark);
  R(x + 1, y + 1, 13, 13, '#f5f0e2');
  P(x + 7, y + 2, '#666'); P(x + 12, y + 7, '#666'); P(x + 7, y + 12, '#666'); P(x + 2, y + 7, '#666');
  const m = d.getMinutes(), h = (d.getHours() % 12) + m / 60;
  const cx = x + 7, cy = y + 7;
  const ma = (m / 60) * Math.PI * 2 - Math.PI / 2;
  const ha = (h / 12) * Math.PI * 2 - Math.PI / 2;
  line(cx, cy, cx + Math.round(Math.cos(ma) * 5), cy + Math.round(Math.sin(ma) * 5), '#333');
  line(cx, cy, cx + Math.round(Math.cos(ha) * 3), cy + Math.round(Math.sin(ha) * 3), '#b03a2e');
}

function drawCooler(x, y) {
  R(x + 1, y, 8, 9, '#8fc9ef');
  R(x + 2, y + 1, 2, 6, '#c4e6f8');
  R(x, y + 9, 10, 17, '#e8e8ee');
  R(x, y + 9, 10, 1, '#ffffff');
  R(x + 2, y + 13, 2, 2, '#4f86c6'); R(x + 6, y + 13, 2, 2, '#d9665b');
  R(x + 1, y + 25, 8, 1, '#b8b8c4');
}

function drawPlant(x, y) {
  R(x + 1, y + 8, 8, 7, '#b5653e');
  R(x, y + 8, 10, 2, '#c9774b');
  R(x + 2, y + 1, 6, 7, '#4f9a52');
  R(x, y + 3, 3, 4, '#5fae5f');
  R(x + 7, y + 2, 3, 4, '#5fae5f');
  P(x + 4, y, '#6cbf6a'); P(x + 5, y - 1, '#6cbf6a');
}

function drawZone(z) {
  const edge = shade(z.color, 0.78), dots = shade(z.color, 1.25);
  R(z.x, z.y, z.w, z.h, edge);
  R(z.x + 1, z.y + 1, z.w - 2, z.h - 2, z.color);
  for (let i = z.x + 3; i < z.x + z.w - 3; i += 4) { P(i, z.y + 3, dots); P(i, z.y + z.h - 4, dots); }
  for (let j = z.y + 3; j < z.y + z.h - 3; j += 4) { P(z.x + 3, j, dots); P(z.x + z.w - 4, j, dots); }
}

// ───────────────────────────── 책상 한 칸 ─────────────────────────────
// 한 칸(66×68) 안의 배치: 의자·사람(왼쪽, 오른쪽을 봄) → 책상 → 모니터 → 이름표(아래, 글자)

function drawTrashCan(tx, ty, ctx, t, limit) {
  const tokens = ctx || 0;
  const pct = tokens / (limit || CTX_SMALL);
  // 휴지통 본체 (폭 6, 높이 7)
  R(tx, ty, 6, 1, '#787a85');         // 상단 테두리(림)
  R(tx, ty + 1, 6, 6, '#565860');     // 본체
  R(tx + 1, ty + 1, 4, 1, '#3a3c42'); // 내부 음영
  R(tx + 1, ty + 6, 4, 1, '#44464d'); // 바닥

  if (pct >= 0.8) {
    // 80%+ Context: 쓰레기통이 꽉 차서 구겨진 종이가 넘치고 바닥에도 하나 떨어짐!
    R(tx + 1, ty - 2, 4, 3, '#ffffff');
    P(tx + 2, ty - 3, '#ffffff');
    P(tx + 4, ty - 2, '#d8d8d8');
    P(tx + 1, ty + 1, '#f0f0f0');
    P(tx + 3, ty + 2, '#ffffff');
    P(tx + 7, ty + 5, '#ffffff');       // 바닥에 떨어진 종이 뭉치
    P(tx + 7, ty + 6, '#d0d0d0');
  } else if (pct >= 0.5) {
    // 50%+: 종이 뭉치가 절반 정도 참
    R(tx + 1, ty + 1, 4, 2, '#f0f0f0');
    P(tx + 2, ty, '#ffffff');
    P(tx + 3, ty + 2, '#d8d8d8');
  } else if (pct >= 0.25) {
    // 25%+: 바닥에 조금 쌓임
    P(tx + 2, ty + 4, '#d8d8d8');
    P(tx + 3, ty + 4, '#ffffff');
  }
}

function drawDesk(d, t) {
  const s = d.s, a = actOf(s), L = looks(s.id);
  const x = d.x, y = d.y;

  R(x + 6, y + 51, 56, 2, 'rgba(0,0,0,0.18)');
  drawChair(x, y);
  const pose = needsReview(s) && a.pose === 'sleep' ? 'idle' : a.pose;   // 결재를 기다리는 동안은 졸지 않는다
  if (pose !== 'away' && !d.pos) drawPerson(x, y, L, pose, t, s);
  drawDeskBody(x, y, markOf(s));
  drawDeskProgress(x + 26, y + 41, progressOf(s));
  drawMonitor(x + 36, y + 18, a.screen, t, hash(s.id));
  R(x + 26, y + 34, 9, 1, PAL.keyboard);
  drawDeco(x, y, L.deco);
  drawTrashCan(x + 59, y + 43, s.ctx, t, ctxLimit(s));

  if (d.pos) return;   // 휴게실·회의실에 있으면 사람과 인턴은 drawRoomPeople 이 그린다
  const interns = s.interns || [];
  interns.slice(0, 3).forEach((it, i) => { const p = internPos(d, i); drawIntern(p.x, p.y, it, t, i); });
}

/** 인턴이 서 있는 자리: 책상 옆 → 직원을 따라 걷는 중 → 회의 테이블 맞은편. */
function internPos(d, i) {
  const p = d.pos;
  if (!p) return { x: d.x - 3 - i * 9, y: d.y + 33 };
  if (p.walk || p.where !== 'meeting') return { x: p.x - (p.vx < 0 ? -1 : 1) * (12 + i * 9), y: p.y + 7 };
  return { x: p.x + 64 + i * 9, y: p.y + 9 };
}

/** 책상 앞면의 진행 막대(30×3). 칸이 10개까지는 한 칸씩, 더 많으면 비율로. */
function drawDeskProgress(x, y, p) {
  if (!p) return;
  R(x - 1, y - 1, 32, 5, '#2a1c10');
  const on = p.done >= p.total ? '#7dffa0' : '#ffd27a', off = '#5c4128';
  if (p.total > 10) { R(x, y, 30, 3, off); R(x, y, Math.round(30 * p.done / p.total), 3, on); return; }
  for (let i = 0; i < p.total; i++) {
    const x0 = Math.round(30 * i / p.total), x1 = Math.round(30 * (i + 1) / p.total);
    R(x + x0, y, x1 - x0 - (i < p.total - 1 ? 1 : 0), 3, i < p.done ? on : off);
  }
}

function drawChair(x, y) {
  R(x + 7, y + 26, 4, 15, PAL.chair);
  R(x + 7, y + 26, 4, 1, PAL.chairHi);
  R(x + 8, y + 40, 15, 3, PAL.chair);
  R(x + 8, y + 40, 15, 1, PAL.chairHi);
  R(x + 14, y + 43, 2, 6, PAL.chairDark);
  R(x + 10, y + 49, 10, 1, PAL.chairDark);
  P(x + 10, y + 50, '#1f1f28'); P(x + 19, y + 50, '#1f1f28');
}

const DESK_MARK = {   // 윗면 밝은 선 · 윗면 · 앞면 · 그늘
  wait: ['#ff8d80', '#e0483c', '#b5302a', '#7f1c19'],
  review: ['#ffe28a', '#eebb3c', '#c4922a', '#8a6212'],
};

function drawDeskBody(x, y, mark) {
  const [hi, top, front, low] = DESK_MARK[mark] || [PAL.deskTopHi, PAL.deskTop, PAL.deskFront, PAL.deskShade];
  R(x + 22, y + 35, 38, 1, hi);
  R(x + 22, y + 36, 38, 3, top);
  R(x + 24, y + 39, 34, 10, front);
  R(x + 24, y + 39, 34, 1, low);
  R(x + 44, y + 43, 6, 1, PAL.deskLeg);
  R(x + 25, y + 49, 2, 2, PAL.deskLeg);
  R(x + 55, y + 49, 2, 2, PAL.deskLeg);
}

function drawDeco(x, y, kind) {
  switch (kind) {
    case 0: R(x + 56, y + 31, 3, 4, '#ececec'); R(x + 56, y + 31, 3, 1, '#6b3e22'); P(x + 59, y + 32, '#ececec'); break;   // 머그
    case 1: R(x + 55, y + 31, 4, 4, '#b5653e'); R(x + 54, y + 27, 6, 4, '#4f9a52'); P(x + 56, y + 26, '#6cbf6a'); break;   // 화분
    case 2: R(x + 54, y + 32, 6, 3, '#c0504d'); R(x + 55, y + 30, 5, 2, '#4f81bd'); break;                                // 책
    default: R(x + 55, y + 29, 5, 6, '#8a6040'); R(x + 56, y + 30, 3, 4, '#a8d0f0'); break;                               // 액자
  }
}

function drawMonitor(mx, my, screen, t, seed) {
  R(mx, my, 18, 13, PAL.monitor);
  R(mx, my, 18, 1, PAL.monitorHi);
  R(mx + 8, my + 13, 2, 3, PAL.monitor);
  R(mx + 5, my + 16, 8, 1, PAL.monitor);
  const sx = mx + 2, sy = my + 2, sw = 14, sh = 9;
  const safeSeed = Math.abs(seed | 0);

  switch (screen) {
    case 'off':
      R(sx, sy, sw, sh, '#14161f');
      break;
    case 'saver': {   // 화면 보호기: 떠다니는 별
      R(sx, sy, sw, sh, '#1c2440');
      const starX = Math.abs((Math.floor(t / 260) + safeSeed) % (sw - 2)) + 1;
      const starY = Math.abs((Math.floor(t / 410) + safeSeed * 3) % (sh - 2)) + 1;
      P(sx + starX, sy + starY, '#8fb0ff');
      break;
    }
    case 'cursor':
      R(sx, sy, sw, sh, '#1d2333');
      R(sx + 1, sy + 1, 6, 1, '#4a5578');
      if (tick(t, 500)) R(sx + 1, sy + 3, 1, 3, '#cfe3ff');
      break;
    case 'doc': {
      R(sx, sy, sw, sh, '#eef1f6');
      const off = tick(t, 600, 4);
      for (let i = 0; i < 4; i++) {
        const w = clamp(4 + (Math.abs(safeSeed >> (i + off)) % 6), 2, sw - 3);
        R(sx + 1, sy + 1 + i * 2, w, 1, '#9aa6b8');
      }
      break;
    }
    case 'code': {
      R(sx, sy, sw, sh, '#1e2230');
      const n = tick(t, 260, 5) + 1;
      const colors = ['#ff8fb0', '#ffd27a', '#8fd0ff', '#a8e6a1'];
      for (let i = 0; i < Math.min(4, n); i++) {
        const indent = (i % 2) * 2;
        const w = clamp(3 + (Math.abs(safeSeed >> i) % 6), 2, sw - 2 - indent);
        R(sx + 1 + indent, sy + 1 + i * 2, w, 1, colors[i % 4]);
      }
      break;
    }
    case 'term': {
      R(sx, sy, sw, sh, '#0b0f0b');
      const off = tick(t, 160, 4);
      for (let i = 0; i < 4; i++) {
        const w = clamp(3 + (Math.abs(safeSeed >> (i + off)) % 8), 2, sw - 3);
        const yOff = (i * 2 + off) % (sh - 2);
        R(sx + 1, sy + 1 + yOff, w, 1, '#3cff7a');
      }
      break;
    }
    case 'search': {
      R(sx, sy, sw, sh, '#eef1f6');
      R(sx, sy + 1 + tick(t, 350, 4) * 2, sw, 2, '#ffe28a');
      for (let i = 0; i < 4; i++) {
        const w = clamp(4 + (Math.abs(safeSeed >> i) % 6), 2, sw - 3);
        R(sx + 1, sy + 1 + i * 2, w, 1, '#9aa6b8');
      }
      break;
    }
    case 'web':
      R(sx, sy, sw, sh, '#f5f7fb');
      R(sx, sy, sw, 2, '#4f86c6');
      R(sx + 1, sy + 3, 5, 4, '#c9d3e3');
      R(sx + 7, sy + 3, 6, 1, '#9aa6b8'); R(sx + 7, sy + 5, 5, 1, '#9aa6b8');
      break;
    case 'team': {
      R(sx, sy, sw, sh, '#2a2140');
      const b = tick(t, 300, 3);
      R(sx + 2, sy + 3 - (b === 0 ? 1 : 0), 2, 2, '#ffd27a');
      R(sx + 6, sy + 3 - (b === 1 ? 1 : 0), 2, 2, '#8fd0ff');
      R(sx + 10, sy + 3 - (b === 2 ? 1 : 0), 2, 2, '#ff8fb0');
      R(sx + 1, sy + 7, 12, 1, '#5a4c80');
      break;
    }
    case 'todo':
      R(sx, sy, sw, sh, '#f7f3e8');
      for (let i = 0; i < 3; i++) {
        R(sx + 1, sy + 1 + i * 3, 2, 2, i < tick(t, 700, 4) ? '#5fa37a' : '#c9c3b0');
        R(sx + 4, sy + 1 + i * 3 + 1, 7, 1, '#9aa6b8');
      }
      break;
    case 'alert':
      R(sx, sy, sw, sh, tick(t, 400) ? '#ff9f43' : '#ffcf6b');
      R(sx + 7, sy + 1, 1, 5, '#3a1c00');
      P(sx + 7, sy + 7, '#3a1c00');
      break;
  }
}

// 사람: 머리(8×8)·몸통(9×11)·다리, 오른쪽(모니터 쪽)을 보고 앉아 있다
function idleActionOf(s, t) {
  // 대기 중 자율 행동: 24초 주기 (14초 커피 홀짝 -> 5초 으라차 기지개 -> 5초 휴식)
  const hashVal = s?.id ? hash(s.id) : 123;
  const phase = ((t + hashVal * 137) % 24000) / 1000;
  if (phase >= 14 && phase < 19) return 'stretch';
  return 'sip';
}

function drawPerson(x, y, L, pose, t, s) {
  let hx = x + 12, hy = y + 20;
  let bx = x + 11, by = y + 28;
  if (pose === 'sleep') { hx = x + 18; hy = y + 27; bx = x + 12; by = y + 29; }
  if (pose === 'idle') { hx -= 1; bx -= 1; }
  if (pose === 'run') hx += 1;
  if (pose === 'think' && tick(t, 900)) hy -= 1;

  // 다리: 좌판 위 허벅지 → 정강이 → 신발
  R(x + 14, y + 38, 9, 3, L.pants);
  R(x + 20, y + 40, 3, 9, L.pants);
  R(x + 20, y + 49, 5, 2, PAL.shoe);

  // 몸통
  R(bx, by, 9, 11, L.shirt);
  R(bx, by, 9, 1, shade(L.shirt, 1.18));
  R(bx + 6, by + 1, 1, 9, shade(L.shirt, 0.82));

  const isStretching = pose === 'idle' && idleActionOf(s, t) === 'stretch';
  drawHead(hx, hy, L, pose, t, isStretching, s);
  drawArms(bx, by, L, pose, t, isStretching);
}

const BLUSH = 'rgba(244, 104, 130, 0.5)';
/** 안경테 색: 갈색, 피부가 어두우면 묻히지 않게 금색. */
const rimOf = (skin) => (parseInt(skin.slice(1, 3), 16) < 0xb8 ? '#e6bd62' : '#8a4b2a');
/** 볼터치. 안경을 썼으면 테에 겹치지 않게 그 아래에. */
const blush = (hx, hy, L) => (L.glasses ? P(hx + 4, hy + 6, BLUSH) : P(hx + 5, hy + 5, BLUSH));
function drawHead(hx, hy, L, pose, t, isStretching = false, s = null) {
  R(hx, hy, 8, 8, L.skin);

  if (L.gender === 'f') {
    // 👧 여성 헤어 스타일 10종 (긴머리·웨이브·파마·땋은머리·트윈테일·C컬 중심)
    R(hx, hy - 1, 8, 3, L.hair);
    R(hx - 1, hy, 3, 6, L.hair);
    const style = (L.hairStyle || 0) % 10;
    if (style === 0) {
      // 1. 찰랑이는 실키 롱 스트레이트 (Straight Long Hair)
      R(hx - 2, hy + 2, 3, 9, L.hair);
      R(hx + 1, hy + 6, 2, 4, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
      P(hx - 1, hy + 5, shade(L.hair, 1.2));
    } else if (style === 1) {
      // 2. 풍성한 글래머러스 웨이브 펌 (Glamorous Wavy Perm)
      R(hx - 2, hy + 2, 3, 8, L.hair);
      R(hx - 3, hy + 4, 2, 3, L.hair);
      R(hx - 1, hy + 8, 3, 3, L.hair);
      R(hx + 1, hy + 6, 2, 4, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
      P(hx + 2, hy + 9, shade(L.hair, 1.25));
      P(hx - 2, hy + 5, shade(L.hair, 1.2));
    } else if (style === 2) {
      // 3. 보글보글 러블리 히피 펌 (Lovely Hippie Perm with Curls)
      R(hx - 3, hy + 1, 4, 8, L.hair);
      R(hx - 4, hy + 3, 2, 4, L.hair);
      R(hx + 1, hy - 2, 6, 1, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
      R(hx, hy + 6, 3, 4, L.hair);
      P(hx - 2, hy + 3, shade(L.hair, 1.25));
      P(hx - 3, hy + 5, shade(L.hair, 0.8));
    } else if (style === 3) {
      // 4. 우아한 하프업 반묶음 & 웨이브핀 (Half-Up Wavy with Hairpin)
      R(hx - 2, hy + 2, 3, 8, L.hair);
      R(hx - 3, hy + 1, 3, 2, L.hair);
      P(hx - 2, hy, '#38bdf8');
      R(hx + 2, hy + 2, 2, 1, L.hair);
      R(hx, hy + 7, 3, 3, L.hair);
    } else if (style === 4) {
      // 5. 리본 하이 포니테일 (Bouncy High Ponytail with Rose Ribbon)
      R(hx - 3, hy + 1, 3, 3, L.hair);
      P(hx - 2, hy + 1, '#f43f5e');
      const ponyBob = (pose === 'run' && tick(t, 220, 2) === 1) ? -1 : 0;
      R(hx - 4, hy + 3 + ponyBob, 2, 6, L.hair);
      R(hx - 3, hy + 8 + ponyBob, 2, 2, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
    } else if (style === 5) {
      // 6. 러블리 트윈테일 양갈래 (Cute Twin Tails / Pigtails)
      R(hx - 3, hy + 2, 2, 2, L.hair);
      P(hx - 2, hy + 2, '#fb7185');
      R(hx - 3, hy + 4, 2, 5, L.hair);
      R(hx + 1, hy + 5, 2, 5, L.hair);
      P(hx + 2, hy + 5, '#fb7185');
      R(hx + 2, hy + 2, 2, 1, L.hair);
    } else if (style === 6) {
      // 7. 청순한 사이드 땋은 머리 (Side Braid / French Braid)
      R(hx - 2, hy + 2, 3, 6, L.hair);
      R(hx + 1, hy + 6, 2, 2, L.hair);
      R(hx + 2, hy + 8, 2, 2, L.hair);
      P(hx + 3, hy + 8, shade(L.hair, 1.25));
      R(hx + 1, hy + 10, 2, 2, L.hair);
      P(hx + 2, hy + 11, '#f59e0b');
      R(hx + 2, hy + 2, 2, 1, L.hair);
    } else if (style === 7) {
      // 8. 단아한 롱 C컬 펌 (Elegant Long C-Curl Perm)
      R(hx - 2, hy + 2, 3, 7, L.hair);
      R(hx + 1, hy + 6, 2, 3, L.hair);
      R(hx + 2, hy + 8, 3, 2, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
      P(hx + 3, hy + 9, shade(L.hair, 1.2));
    } else if (style === 8) {
      // 9. 허리까지 내려오는 울트라 롱헤어 (Waist-Length Flowing Hair)
      R(hx - 2, hy + 2, 4, 10, L.hair);
      R(hx - 1, hy + 11, 3, 2, L.hair);
      R(hx + 1, hy + 6, 2, 6, L.hair);
      R(hx + 2, hy + 2, 2, 1, L.hair);
      P(hx - 1, hy + 4, shade(L.hair, 1.25));
      P(hx - 1, hy + 8, shade(L.hair, 1.2));
    } else {
      // 10. 내추럴 볼륨 단발 & 사이드 웨이브 (Chic Voluminous Bob)
      R(hx - 2, hy + 2, 3, 6, L.hair);
      R(hx + 2, hy + 2, 2, 2, L.hair);
      R(hx + 1, hy + 6, 3, 2, L.hair);
      P(hx + 2, hy + 1, '#a855f7');
    }
    blush(hx, hy, L);
  } else {
    // 남자 기본 헤어 (댄디 숏컷, 가르마, 투블럭/스포티)
    R(hx, hy - 1, 8, 3, L.hair);
    R(hx - 1, hy, 3, 5, L.hair);
    const style = (L.hairStyle || 0) % 3;
    if (style === 0) {
      R(hx + 2, hy + 2, 2, 1, L.hair);
    } else if (style === 1) {
      R(hx + 1, hy - 2, 5, 1, L.hair);
      R(hx + 4, hy + 1, 3, 1, L.hair);
    } else {
      R(hx + 2, hy - 2, 2, 1, L.hair);
      R(hx + 5, hy - 2, 2, 1, L.hair);
      R(hx + 6, hy + 1, 2, 1, L.hair);
    }
  }

  // 안경: 둥근 테와 귀로 가는 다리만. 렌즈를 칠하면 커다란 흰자처럼 보이고, 테를 눈에 붙이면 안대처럼 보인다
  if (L.glasses) {
    const rim = rimOf(L.skin);
    R(hx + 5, hy + 2, 3, 1, rim); R(hx + 5, hy + 5, 3, 1, rim);
    R(hx + 4, hy + 3, 1, 2, rim); R(hx + 8, hy + 3, 1, 2, rim);
    R(hx + 2, hy + 3, 2, 1, rim);
  }
  const closed = isStretching || pose === 'sleep' || (t + L.blink) % 3200 < 130;
  if (closed) R(hx + 5, hy + 4, 2, 1, '#3a2a22');
  else R(hx + 6, hy + 3, 1, 2, '#2a1d17');

  // 대화 길이가 거의 찼으면 머리에 얼음주머니(땀방울은 눈물처럼 보여 쓰지 않는다)
  if (s?.ctx && s.ctx / ctxLimit(s) >= 0.85) {
    R(hx + 1, hy - 3, 6, 2, '#bfe6f5');
    R(hx + 2, hy - 4, 4, 1, '#d9f2fb');
    R(hx + 1, hy - 2, 6, 1, '#93c9e2');
    R(hx + 3, hy - 5, 2, 1, '#d9574a');   // 마개
  }
  P(hx + 6, hy + 6, (pose === 'raise' || isStretching) ? '#b0473b' : shade(L.skin, 0.8));   // 입
}

function drawArms(bx, by, L, pose, t, isStretching = false) {
  const sleeve = shade(L.shirt, 0.9), skin = L.skin;
  switch (pose) {
    case 'type':
    case 'run': {
      const b = tick(t, pose === 'run' ? 90 : 170);
      R(bx + 6, by + 3, 8, 2, sleeve);
      R(bx + 14, by + 3 + b, 2, 2, skin);   // 톡톡 치는 손
      break;
    }
    case 'read': {
      const b = tick(t, 800);
      R(bx + 6, by + 2, 4, 2, sleeve);
      R(bx + 9, by - 7 + b, 7, 9, '#f4f4ef');
      R(bx + 10, by - 6 + b, 5, 1, '#9aa6b8');
      R(bx + 10, by - 4 + b, 4, 1, '#9aa6b8');
      R(bx + 10, by - 2 + b, 5, 1, '#9aa6b8');
      R(bx + 9, by + 1, 2, 2, skin);
      break;
    }
    case 'think':
      R(bx + 6, by + 3, 2, 2, sleeve);
      R(bx + 7, by - 1, 2, 4, sleeve);
      R(bx + 7, by - 2, 2, 2, skin);   // 턱 괸 손
      break;
    case 'idle': {
      if (isStretching) {
        // \o/ 으라차 기지개: 양팔을 번쩍 위로 뻗음
        const b = tick(t, 350) ? 1 : 0;
        for (const ax of [bx - 2, bx + 9]) {   // 머리 양옆으로(얼굴을 가리지 않게)
          R(ax, by - 6 + b, 2, 9 - b, sleeve);
          R(ax, by - 8 + b, 2, 2, skin);
        }
      } else {
        // ☕ 커피 머그잔 홀짝이기 & 모락모락 김
        R(bx + 6, by + 4, 4, 2, sleeve);
        R(bx + 10, by + 1, 3, 4, '#f2f2f2');
        R(bx + 10, by + 1, 3, 1, '#6b3e22');
        P(bx + 13, by + 2, '#f2f2f2'); P(bx + 13, by + 3, '#f2f2f2');
        const ph = (t / 380) | 0;
        for (let i = 0; i < 2; i++) P(bx + 11 + ((ph + i) % 2), by - 1 - ((ph + i * 2) % 4), 'rgba(255,255,255,0.55)');   // 김
      }
      break;
    }
    case 'raise': {
      const b = tick(t, 260);
      R(bx + 6, by + 1, 4, 2, sleeve);
      R(bx + 9, by - 5, 2, 7, sleeve);        // 얼굴 앞쪽으로 든 팔
      R(bx + 9 + b, by - 9, 2, 4, sleeve);
      R(bx + 9 + b, by - 11, 2, 2, skin);     // 흔드는 손
      break;
    }
    case 'sleep':
      R(bx + 5, by + 5, 10, 2, sleeve);
      break;
  }
}

// 인턴(서브에이전트): 책상 옆에 서서 클립보드를 든 작은 사람
function drawIntern(ix, iy, it, t, i) {
  const L = looks(it.id);
  const done = it.act === 'idle';
  const hop = done ? tick(t, 200 + i * 30) * 2 : tick(t, 380 + i * 40);
  const y = iy - hop;
  R(ix + 1, iy + 16, 8, 1, 'rgba(0,0,0,0.22)');
  R(ix + 2, y + 11, 2, 5, L.pants);
  R(ix + 5, y + 11, 2, 5, L.pants);
  R(ix + 1, y + 5, 7, 6, L.shirt);
  R(ix + 2, y, 6, 5, L.skin);
  R(ix + 2, y - 1, 6, 2, L.hair);
  R(ix + 1, y, 2, 3, L.hair);
  P(ix + 6, y + 2, '#2a1d17');
  R(ix + 7, y + 6, 3, 4, '#f4f4ef');
  P(ix + 8, y + 5, '#8a8a8a');
}

// ───────────────────────────── 글자 층(이름표·말풍선) ─────────────────────────────

/** 모서리 픽셀을 덜어 낸 상자 길(사무실 그림과 같은 픽셀 모양 — 둥근 모서리는 쓰지 않는다). steps: 모서리 계단 수, 한 칸 2px. */
function pixelBox(c, x, y, w, h, steps = 1) {
  const n = steps * 2;
  c.beginPath();
  c.moveTo(x + n, y);
  const corner = (cx, cy, dx, dy, horizontal) => {   // 모서리 (cx,cy) 를 계단으로 돈다. 가로로 왔으면 세로로 나간다
    for (let i = steps; i > 0; i--) {
      if (horizontal) { c.lineTo(cx + dx * i * 2, cy + dy * (steps - i + 1) * 2); if (i > 1) c.lineTo(cx + dx * (i - 1) * 2, cy + dy * (steps - i + 1) * 2); else c.lineTo(cx, cy + dy * n); }
      else { c.lineTo(cx + dx * (steps - i + 1) * 2, cy + dy * i * 2); if (i > 1) c.lineTo(cx + dx * (steps - i + 1) * 2, cy + dy * (i - 1) * 2); else c.lineTo(cx + dx * n, cy); }
    }
  };
  c.lineTo(x + w - n, y); corner(x + w, y, -1, 1, true);
  c.lineTo(x + w, y + h - n); corner(x + w, y + h, -1, -1, false);
  c.lineTo(x + n, y + h); corner(x, y + h, 1, -1, true);
  c.lineTo(x, y + n); corner(x, y, 1, 1, false);
  c.closePath();
}

/** 말풍선 꼬리: 계단으로 좁아지는 화살 또는 생각 방울(네모). (x, y): 상자 아랫변의 꼬리 가운데. */
function pixelTail(c, x, y, thought) {
  if (thought) {
    for (const [dx, dy, r] of [[-2, 4, 2], [-6, 10, 1]]) {
      c.beginPath();
      c.rect(x + dx - r, y + dy - r, r * 2, r * 2);
      c.stroke();
      c.fill();
    }
    return;
  }
  const side = [[5, 0], [5, 2], [3, 2], [3, 4], [1, 4], [1, 6]];
  c.beginPath();
  c.moveTo(x - 5, y);
  for (const [dx, dy] of side.slice(1)) c.lineTo(x - dx, y + dy);
  for (const [dx, dy] of [...side].reverse()) c.lineTo(x + dx, y + dy);
  c.stroke();
  c.fill();
  c.fillRect(x - 4, y - 1, 8, 2);   // 상자와 꼬리 사이의 테두리를 지운다
}

function ellipsize(text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);   // 이모지가 반으로 잘리지 않도록 글자 단위로
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('') + '…';
}

const signFont = () => `800 ${clamp(Math.round(4.4 * U), 10, 17)}px ${FONT}`;
const PLAQUE_MIN = 60, PLAQUE_MAX = 130;   // 간판 폭(아트 픽셀). 기본 이름이 60에 딱 맞는다

/** 간판 폭(아트 픽셀): 이름 글자 폭 + 여백. 너무 길면 PLAQUE_MAX 에서 자르고 글자는 … 처리 */
function plaqueWidth() {
  ctx.font = signFont();
  return clamp(Math.ceil(ctx.measureText(officeSign()).width / U) + 14, PLAQUE_MIN, PLAQUE_MAX);
}

function drawOverlay(t) {
  // 간판 글자
  const pw = plaqueWidth();
  const sign = ellipsize(officeSign(), (pw - 10) * U);
  const cx = (6 + pw / 2) * U;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = signFont();
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillText(sign, cx + 1, 15 * U + 1);
  ctx.fillStyle = '#f6e3bd';
  ctx.fillText(sign, cx, 15 * U);

  for (const z of zones) drawZoneLabel(z);
  drawRoomLabels();
  for (const d of desks) drawNameplate(d);
  for (const d of desks) if (d.s.id === selectedId || d.s.id === hoverId) drawSelection(d, d.s.id === selectedId);
  for (const d of desks) drawInternChips(d);
  for (const d of desks) drawDispatchedBadge(d);
  drawAmbientLighting(t);
  drawFloatingHearts(t);
  drawSnowflakes(t);
  if (!getQuest('meeting_master') && (data.sessions || []).filter((s) => s.act !== 'away' && !isDispatchedEmployee(s)).length >= 2) markQuest('meeting_master');   // 늘 앉아 있는 파견 직원은 빼고
  drawCatOverlays(t);
  for (const d of desks) drawDeskBubble(d, t);   // 말풍선은 맨 위에
}

function drawAmbientLighting(t) {
  const kind = getLightingKind();
  if (kind === 'day') return; // 주간은 자연광

  const w = canvas.width, h = canvas.height;
  ctx.save();

  if (kind === 'dusk') {
    // 🌅 노을: 따스한 주황빛 감성 틴트
    ctx.fillStyle = 'rgba(255, 120, 40, 0.08)';
    ctx.fillRect(0, 0, w, h);
  } else if (kind === 'night') {
    // 🌙 야간/야근 모드: 전체적으로 차분한 어두운 앰비언트 필터 유지
    ctx.fillStyle = 'rgba(10, 8, 24, 0.42)';
    ctx.fillRect(0, 0, w, h);

    // 책상 주변 따스한 노란빛 스포트라이트 (screen 블렌드로 바닥 파냄 없이 은은한 온기 연출)
    ctx.globalCompositeOperation = 'screen';
    for (const d of desks) {
      const a = actOf(d.s);
      const isAway = a.pose === 'away';
      const isWorking = a.busy || a.wait;
      const spotX = (d.x + 36) * U;
      const spotY = (d.y + 34) * U;
      const radius = (isWorking ? 56 : isAway ? 32 : 44) * U;
      const grad = ctx.createRadialGradient(spotX, spotY, 2, spotX, spotY, radius);
      grad.addColorStop(0, isWorking ? 'rgba(255, 230, 140, 0.48)' : isAway ? 'rgba(255, 215, 120, 0.16)' : 'rgba(255, 222, 130, 0.30)');
      grad.addColorStop(0.45, isWorking ? 'rgba(255, 195, 80, 0.24)' : isAway ? 'rgba(255, 180, 60, 0.08)' : 'rgba(255, 190, 70, 0.14)');
      grad.addColorStop(1, 'rgba(255, 160, 30, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(spotX, spotY, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of rooms ? [rooms.lounge, rooms.meeting] : []) {   // 방에도 불을 켠다
      ctx.fillStyle = 'rgba(255, 214, 130, 0.16)';
      ctx.fillRect(r.x * U, r.y * U, r.w * U, r.h * U);
    }
    if (isFurniturePlaced('arcade_cabinet')) {
      const ax = 15 * U, ay = (WALL_H + 16) * U, ar = 32 * U;
      const agrad = ctx.createRadialGradient(ax, ay, 2, ax, ay, ar);
      agrad.addColorStop(0, 'rgba(120, 220, 255, 0.38)');
      agrad.addColorStop(0.5, 'rgba(180, 110, 255, 0.18)');
      agrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = agrad;
      ctx.beginPath();
      ctx.arc(ax, ay, ar, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawZoneLabel(z) {
  drawTagLabel(z, T(`📁 ${teamLabel(z.team)}  ·  ${z.count}명`, `📁 ${teamLabel(z.team)}  ·  ${z.count}`));
}

function drawTagLabel(z, text, right = false) {
  ctx.font = `700 ${fontSmall}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const h = clamp(Math.round((ZONE_HEAD - 6) * U), 16, 24);
  const w = Math.min(ctx.measureText(text).width + 16, z.w * U - 8);
  const x = right ? (z.x + z.w - 3) * U - w : (z.x + 3) * U, y = (z.y + 3) * U;
  ctx.fillStyle = 'rgba(15,12,28,0.55)';
  pixelBox(ctx, Math.round(x), Math.round(y), Math.round(w), h);
  ctx.fill();
  ctx.fillStyle = '#f1ecff';
  ctx.fillText(ellipsize(text, w - 16), x + 8, y + h / 2 + 1);
}

function drawNameplate(d) {
  const s = d.s, a = actOf(s);
  const cx = (d.x + CELL_W / 2) * U;
  const y = (d.y + 53) * U;
  const maxW = CELL_W * U - 8;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${fontName}px ${FONT}`;
  const name = ellipsize(displayName(s) + (noteOf(s.id).memo ? ' 📝' : ''), maxW);   // 📝 = 메모 있음
  const mark = markOf(s);
  if (mark) {
    const w = ctx.measureText(name).width + 10;
    ctx.fillStyle = mark === 'wait' ? '#c8362c' : '#ffcf4a';
    pixelBox(ctx, Math.round(cx - w / 2), Math.round(y - 3), Math.round(w), fontName + 5);
    ctx.fill();
  }
  if (mark !== 'review') {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(name, cx + 1, y + 1);
  }
  ctx.fillStyle = mark === 'review' ? '#3a2a00' : s.act === 'away' ? '#8d87a6' : '#ffffff';
  ctx.fillText(name, cx, y);

  ctx.font = `500 ${fontSmall}px ${FONT}`;
  const dur = s.since && !s.noNews ? ' · ' + fmtDur(now() - s.since) : '';
  const prog = progressOf(s);
  const label = mark === 'review' ? reviewLabel(s) : d.pos?.where === 'lounge' ? T('휴게실', 'In the lounge') : d.pos?.where === 'meeting' ? T('회의 중', 'In a meeting') : a.label;
  const status = ellipsize(label + (prog && mark !== 'review' && U >= 2 ? ` ${prog.done}/${prog.total}` : '') + dur, maxW);
  const y2 = y + fontName + 3;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillText(status, cx + 1, y2 + 1);
  ctx.fillStyle = mark === 'review' ? '#ffd84d' : a.tone;
  ctx.fillText(status, cx, y2);
}


/**
 * 클로드를 제외한 외부 AI / 파견 직원 여부 확인
 * (Antigravity, Gemini, ChatGPT, Cursor, Windsurf, DeepSeek 등)
 */
function isDispatchedEmployee(s) {
  if (!s) return false;
  const e = (s.entry || '').trim().toLowerCase();
  const tm = (s.team || '').toLowerCase();
  const prov = (s.provider || '').toLowerCase();

  // Claude 정직원인 경우 (Claude 데스크톱, Claude Code CLI, Claude VS Code 등)
  if (e.startsWith('claude') || e === 'cli' || e === 'terminal' || tm.includes('claude') || prov.includes('claude')) {
    return false;
  }

  // 외부 AI 플랫폼 식별 목록
  const externalPlatforms = [
    'antigravity', 'gemini', 'cursor', 'windsurf', 'chatgpt', 'gpt',
    'deepseek', 'ollama', 'aider', 'roo', 'roo-code', 'copilot'
  ];
  if (externalPlatforms.some(p => e === p || e.startsWith(p) || prov.includes(p))) {
    return true;
  }

  // 가상 MCP 연동 세션 (외부 AI 전용 세션)
  if (s.isVirtual || (s.id && String(s.id).startsWith('mcp_'))) {
    return true;
  }

  return false;
}

/**
 * 책상 우측 하단에 [파견] 배지 렌더링 (메인 오피스 캔버스)
 */
function drawDispatchedBadge(d) {
  if (!d || !d.s || !isDispatchedEmployee(d.s)) return;
  // 책상 앞면 우측 끝: d.x + 58, 앞면 하단 끝: d.y + 49
  const rx = (d.x + 58) * U;
  const by = (d.y + 49) * U;
  const text = T('[파견]', '[Dispatch]');
  const fontSize = Math.max(9, Math.round(fontSmall * 0.95));
  ctx.save();
  ctx.font = `700 ${fontSize}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const padX = 3, padY = 1.5;
  const bw = Math.round(tw + padX * 2);
  const bh = Math.round(fontSize + padY * 2);
  const bx = Math.round(rx - bw);
  const ty = Math.round(by - bh);

  // 세련된 레트로 다크 앰버 배경 및 테두리
  ctx.fillStyle = 'rgba(26, 20, 36, 0.92)';
  ctx.fillRect(bx, ty, bw, bh);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#e6a838';
  ctx.strokeRect(bx + 0.5, ty + 0.5, bw - 1, bh - 1);

  // [파견] 글자 및 그림자
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = bx + bw / 2;
  const cy = ty + bh / 2 + 0.5;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.fillText(text, cx + 0.5, cy + 0.5);
  ctx.fillStyle = '#ffd666';
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

/**
 * 미니위젯 책상 우측 하단에 [파견] 배지 렌더링
 */
function drawPetDispatchedBadge(c, deskObj, scale) {
  if (!deskObj || !deskObj.s || !isDispatchedEmployee(deskObj.s)) return;
  const rx = (deskObj.x + 58) * scale;
  const by = (deskObj.y + 49) * scale;
  const text = T('[파견]', '[Dispatch]');
  const fontSize = Math.max(8.5, Math.round(10 * 0.95));
  c.save();
  c.font = `700 ${fontSize}px ${FONT}`;
  const tw = c.measureText(text).width;
  const padX = 2.5, padY = 1;
  const bw = Math.round(tw + padX * 2);
  const bh = Math.round(fontSize + padY * 2);
  const bx = Math.round(rx - bw);
  const ty = Math.round(by - bh);

  c.fillStyle = 'rgba(26, 20, 36, 0.92)';
  c.fillRect(bx, ty, bw, bh);
  c.lineWidth = 1;
  c.strokeStyle = '#e6a838';
  c.strokeRect(bx + 0.5, ty + 0.5, bw - 1, bh - 1);

  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const cx = bx + bw / 2;
  const cy = ty + bh / 2 + 0.5;
  c.fillStyle = 'rgba(0, 0, 0, 0.7)';
  c.fillText(text, cx + 0.5, cy + 0.5);
  c.fillStyle = '#ffd666';
  c.fillText(text, cx, cy);
  c.restore();
}

function drawSelection(d, selected) {
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = selected ? '#ffe28a' : 'rgba(255,255,255,0.35)';
  ctx.setLineDash(selected ? [7, 4] : []);
  const h = Math.max((CELL_H - 2) * U, 53 * U + fontName + fontSmall + 7);   // 이름 아래 상태 글자까지 감싼다(글자를 가로지르지 않게)
  pixelBox(ctx, Math.round(d.x * U + 2), Math.round(d.y * U + 2), CELL_W * U - 4, Math.round(h), 2);
  ctx.stroke();
  ctx.restore();
}

function headAnchor(d, pose) {
  if (d.pos) return { x: d.pos.x + 5, y: d.pos.y - 3 };
  if (pose === 'sleep') return { x: d.x + 22, y: d.y + 26 };
  if (pose === 'raise') return { x: d.x + 16, y: d.y + 15 };
  if (pose === 'read') return { x: d.x + 18, y: d.y + 19 };
  return { x: d.x + 16, y: d.y + 19 };
}

function drawDeskBubble(d, t) {
  const s = d.s, a = actOf(s);
  const h = headAnchor(d, a.pose);
  const cx = h.x * U, ay = h.y * U;
  if (d.catReaction && t < d.catReactionExpires) {
    drawBubble(cx, ay, d.catReaction, BUBBLE.normal, t, CELL_W * U - 6);
    return;
  }
  if (a.bubble === 'none') return;
  if (d.pos?.where === 'meeting' && !d.pos.walk && !isWaiting(s)) {   // 회의: 맡긴 직원과 인턴이 실제로 하는 일을 번갈아 말한다
    const interns = (s.interns || []).slice(0, 3);
    const turn = Math.floor(t / 3500) % (interns.length + 1);
    const it = interns[turn - 1];
    const p = it ? internPos(d, turn - 1) : null;
    drawBubble(p ? (p.x + 5) * U : cx, p ? (p.y - 7) * U : ay, it ? `${it.icon} ${it.text}` : `${s.icon} ${s.text}`, BUBBLE.normal, t, CELL_W * U * 1.5);
    return;
  }
  const review = needsReview(s);
  if (a.bubble === 'zzz' && !review) {
    // 컴퓨터 책상에 앉아 있을 때는 zzz 생각 말풍선과 부유 애니메이션 동시 표시
    drawBubble(cx, ay, `${s.icon} ${s.text}`, BUBBLE.thought, t, CELL_W * U - 6);
    drawZzz(cx, ay, t);
    ctx.globalAlpha = 1;
    return;
  }

  let text = `${s.icon} ${s.text}`;
  if (currentDevMeme && t < devMemeExpires && s.id === (resolvePetSession()?.id || visibleSessions()[0]?.id)) {
    text = `💡 ${currentDevMeme}`;
  } else if (a.bubble === 'thought') {
    text += '.'.repeat(1 + tick(t, 450, 3));
  } else if (review && now() - s.done >= 8000) {   // 마친 직후 8초는 아래의 보고 말풍선
    drawBubble(cx, ay, s.ask ? '❓ ' + askShort(s) : '📋 ' + REVIEW_LABEL, BUBBLE.review, t, CELL_W * U - 6);
    return;
  } else if (s.act === 'idle') {
    // 대기/완료 상태:
    // 1) 직전 보고 내용이 있으면 8초 동안만 말풍선을 띄워 사용자에게 전달
    // 2) 8초가 지나면 말풍선을 닫고 편안히 휴식(커피/기지개 등), 30초마다 7초간만 가벼운 생각 말풍선 표시
    const elapsed = now() - (s.since || s.last || 0);
    const hasCustomMsg = s.text && s.text.trim() !== '' && s.text !== T('대기 중', 'Standing by') && s.text !== '대기 중' && s.text !== T('대기', 'Idle');
    if (hasCustomMsg && elapsed < 8000) {
      text = `${s.icon} ${s.text}`;
    } else {
      if (s.ctx && (s.ctx / ctxLimit(s)) >= 0.85) {
        const cCycle = ((t + hash(s.id) * 311) % 18000) / 1000;
        if (cCycle < 6) {
          text = T('📦 곧 대화를 압축해요', '📦 Compacting soon');
          drawBubble(cx, ay, text, BUBBLE.thought, t, CELL_W * U - 6);
          return;
        }
      }
      const hashVal = hash(s.id);
      const cycle = ((t + hashVal * 251) % 30000) / 1000;
      if (cycle < 7) {
        const thoughts = [
          '커피 한잔의 여유 ☕',
          '기지개 쭉- 으라차! ✨',
          '버그 없는 세상에서 살고 싶다 🌟',
          '다음 지시를 기다리는 중 🚀',
          '테스트 코드 통과했을까? 🧪',
          '이번 주말엔 뭐 하지? 🎮',
          '코드 리팩토링 각이다 🧹',
          '세미콜론 다 찍었나? 🧐',
          '퇴근하고 치킨 각 🍗',
          '누가 메인에 직접 푸시했지? 😱',
          '고양이 쓰다듬고 싶다 🐾',
          '스택오버플로우 선생님 감사합니다 🙏',
          '커피 한 잔 더 마실까... ☕',
          '이 버그만 잡고 진짜 잔다 🛌',
          '클로드야 다음 프롬프트 줘 🤖',
        ];
        const idx = Math.floor((t + hashVal * 251) / 30000) % thoughts.length;
        text = `💭 ${thoughts[idx]}`;
        drawBubble(cx, ay, text, BUBBLE.thought, t, CELL_W * U - 6);
      }
      return; // 8초 경과 후 생각 주기 외에는 말풍선 닫기
    }
  }
  drawBubble(cx, ay, text, BUBBLE[a.bubble] || BUBBLE.normal, t, CELL_W * U - 6);
}

function drawBubble(cx, anchorY, text, st, t, maxW) {
  if (!text) return;
  ctx.font = `600 ${fontBubble}px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const padX = 9;

  let iconData = null;
  let remainingText = text;
  if (iconStyle === 'pixel' && pixelSpritesImg.complete && pixelSpritesImg.naturalWidth > 0) {
    for (const key of PIXEL_EMOJI_KEYS) {
      if (text.startsWith(key)) {
        const id = EMOJI_TO_PIXEL_ID[key];
        if (id && PIXEL_SPRITES_ATLAS[id]) {
          iconData = PIXEL_SPRITES_ATLAS[id];
          remainingText = text.slice(key.length).trimStart();
          break;
        }
      }
    }
  }

  const iconW = iconData ? 18 : 0;
  const contentMaxW = Math.max(48, (maxW || 180) - padX * 2 - iconW);

  // 긴 멘트 2줄 분할 지원 (\n 줄바꿈 및 너비 초과 시 자동 2줄 줄바꿈)
  let lines;
  if (remainingText.includes('\n')) {
    const rawLines = remainingText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    lines = rawLines.length > 2 ? [rawLines[0], rawLines.slice(1).join(' ')] : rawLines;
  } else if (ctx.measureText(remainingText).width > contentMaxW) {
    // 단일 행 한도를 넘으면 2줄로 단어/글자 단위 분할
    const words = remainingText.split(' ');
    if (words.length > 1) {
      let bestIdx = 1, minMaxW = Infinity;
      for (let i = 1; i < words.length; i++) {
        const p1 = words.slice(0, i).join(' ');
        const p2 = words.slice(i).join(' ');
        const mw = Math.max(ctx.measureText(p1).width, ctx.measureText(p2).width);
        if (mw < minMaxW) {
          minMaxW = mw;
          bestIdx = i;
        }
      }
      lines = [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
    } else {
      const chars = Array.from(remainingText);
      const mid = Math.ceil(chars.length / 2);
      lines = [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
    }
  } else {
    lines = [remainingText];
  }

  // 각 줄을 contentMaxW 내로 맞춤 (초과 시 … 생략 처리)
  lines = lines.map(line => ellipsize(line, contentMaxW)).filter(l => l.length > 0);
  if (lines.length === 0) return;

  const lineCount = lines.length;
  const lineHeight = fontBubble + 4;
  const padY = 6;
  const h = lineCount === 1 ? (fontBubble + 12) : (padY * 2 + lineHeight * 2);

  const textW = Math.max(...lines.map(line => Math.ceil(ctx.measureText(line).width)));
  const w = Math.max(34, padX * 2 + iconW + textW);
  const lift = st.pulse ? Math.round(Math.abs(Math.sin(t / 220)) * 3) : 0;
  const x = clamp(Math.round(cx - w / 2), 4, Math.max(4, cssW - w - 4));
  const y = Math.max(4, Math.round(anchorY - h - 9 - lift));

  ctx.lineWidth = 2;
  ctx.strokeStyle = st.border;
  ctx.fillStyle = st.bg;
  pixelBox(ctx, x, y, Math.round(w), Math.round(h), 2);
  ctx.fill();
  ctx.stroke();

  const tailX = clamp(cx, x + 8, x + w - 8);
  pixelTail(ctx, Math.round(tailX), y + Math.round(h), st.thought);

  let textStartX = x + padX;
  if (iconData) {
    const iconSize = 16;
    const iconY = Math.round(y + (h - iconSize) / 2);
    ctx.drawImage(pixelSpritesImg, iconData.x, iconData.y, 16, 16, textStartX, iconY, iconSize, iconSize);
    textStartX += iconW;
  }

  ctx.fillStyle = st.fg;
  if (lineCount === 1) {
    ctx.fillText(lines[0], textStartX, Math.round(y + h / 2 + 1));
  } else {
    const line1Y = Math.round(y + padY + lineHeight * 0.5);
    const line2Y = Math.round(y + padY + lineHeight * 1.5);
    ctx.fillText(lines[0], textStartX, line1Y);
    ctx.fillText(lines[1], textStartX, line2Y);
  }
}

function drawZzz(cx, y, t) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < 3; i++) {
    const p = (t / 1500 + i / 3) % 1;
    ctx.globalAlpha = 1 - p;
    ctx.fillStyle = '#a78bfa';
    ctx.font = `800 ${fontSmall + i * 3}px ${FONT}`;
    ctx.fillText('z', cx + 4 + p * 10 + i * 4, y - 2 - p * 22 - i * 4);
  }
  ctx.globalAlpha = 1;
}

// 인턴 머리 위 작은 아이콘
function drawInternChips(d) {
  const interns = d.s.interns || [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${fontSmall}px ${FONT}`;
  interns.slice(0, 3).forEach((it, i) => {
    const p = internPos(d, i);
    const cx = (p.x + 5) * U, cy = (p.y - 4) * U;
    const r = fontSmall * 0.75;
    ctx.fillStyle = it.act === 'idle' ? '#dff5d8' : '#ffffff';
    ctx.strokeStyle = '#2a2440';
    ctx.lineWidth = 1.5;
    pixelBox(ctx, Math.round(cx - r), Math.round(cy - r), Math.round(r * 2), Math.round(r * 2));
    ctx.fill();
    ctx.stroke();

    const iconData = iconStyle === 'pixel' ? matchPixelIcon(it.icon) : null;
    if (iconData && pixelSpritesImg.complete && pixelSpritesImg.naturalWidth > 0) {
      const sz = 12;
      ctx.drawImage(pixelSpritesImg, iconData.x, iconData.y, 16, 16, Math.round(cx - sz / 2), Math.round(cy - sz / 2), sz, sz);
    } else {
      ctx.fillStyle = '#221d33';
      ctx.fillText(it.icon, cx, cy + 1);
    }
  });
  if (interns.length > 3) {
    ctx.fillStyle = '#f1ecff';
    ctx.fillText(`+${interns.length - 3}`, (internPos(d, 3).x + 6) * U, (internPos(d, 3).y + 7) * U);
  }
}

// ───────────────────────────── 그리기 루프 ─────────────────────────────

let lastFrame = 0;
let windowHidden = false;   // PC 앱이 알림 영역으로 숨었을 때(true)는 캔버스를 그리지 않는다
function frame(ts) {   // 1초에 수십 번 — 여기서 버튼을 잇거나 창을 준비하지 않는다(처리기가 끝없이 쌓인다)
  requestAnimationFrame(frame);
  if (SETTINGS_WINDOW || windowHidden || document.visibilityState === 'hidden') return;
  if (ts - lastFrame < 33) return;   // 약 30fps면 충분
  lastFrame = ts;

  if (WIDGET_WINDOW) {
    drawPetFrame(ts);
    return;
  }
  if (DEMO && petOn()) drawPetFrame(ts);
  if (widgetOn() || appMode === 'office') return;   // 목록 보기·오피스 모드일 때는 숨겨진 픽셀 캔버스를 그리지 않는다

  ensureLayout();
  syncDesks();
  updatePlaces(ts);

  curFurnitureBoxes = [];
  drawFloor();
  drawWall(ts);
  // 구매한 바닥/휴게 가구 렌더링 (좌측 라운지 & 테크 존: 겹침 없이 2열 배치)
  if (isFurniturePlaced('arcade_cabinet')) drawArcadeCabinet(6, WALL_H + 4, ts);
  if (isFurniturePlaced('server_rack')) drawServerRack(32, WALL_H + 4, ts);
  if (isFurniturePlaced('lounge_sofa')) drawLoungeSofa(6, WALL_H + 36, ts);
  if (isFurniturePlaced('coffee_table')) drawCoffeeTable(32, WALL_H + 36, ts);
  if (isFurniturePlaced('cat_box')) drawCatBox(6, WALL_H + 56, ts);
  if (isFurniturePlaced('turntable')) drawTurntable(32, WALL_H + 54, ts);
  if (isFurniturePlaced('cat_scratch_post')) drawCatScratchPost(6, WALL_H + 72, ts);
  if (isFurniturePlaced('cat_wheel')) drawCatWheel(6, WALL_H + 98, ts);

  // 구매한 바닥/휴게 가구 렌더링 (우측 펫 플레이그라운드 존: 겹침 없이 2열 배치)
  if (isFurniturePlaced('cat_tower')) drawCatTower(logicalW - 22, WALL_H + 4, ts);
  if (isFurniturePlaced('bean_bag')) drawBeanBag(logicalW - 46, WALL_H + 36, ts);
  if (isFurniturePlaced('cat_food_bowl')) drawCatFoodBowl(logicalW - 24, WALL_H + 36, ts);
  if (isFurniturePlaced('cat_tunnel')) drawCatTunnel(logicalW - 46, WALL_H + 50, ts);
  if (isFurniturePlaced('cat_litter_box')) drawCatLitterBox(logicalW - 24, WALL_H + 50, ts);

  // 🤝 전략 회의 테이블: 2개 이상 세션이 있을 때 렌더링 (고양이 가구들과 겹치지 않도록 하단 영역 분리)
  if (!rooms && data.sessions && data.sessions.length >= 2) {
    const meetX = Math.max(36, logicalW - 58);
    const meetY = WALL_H + 68;
    drawMeetingTable(meetX, meetY, ts);
  }

  for (const z of zones) drawZone(z);
  drawRooms(ts);
  for (const d of desks) drawDesk(d, ts);
  drawRoomPeople(ts);

  updateAndDrawOfficeCats(ts);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(art, 0, 0, art.width * K, art.height * K);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawOverlay(ts);
}

// ───────────────────────────── 시간 표시 ─────────────────────────────

function fmtDur(ms) {
  if (!(ms > 0)) return T('방금', 'just now');
  const sec = Math.floor(ms / 1000);
  if (sec < 10) return T('방금', 'just now');
  if (sec < 60) return T(`${sec}초`, `${sec}s`);
  const m = Math.floor(sec / 60);
  if (m < 60) return T(`${m}분`, `${m}m`);
  const h = Math.floor(m / 60);
  if (h >= 24) return T(`${Math.floor(h / 24)}일`, `${Math.floor(h / 24)}d`);
  return m % 60 ? T(`${h}시간 ${m % 60}분`, `${h}h ${m % 60}m`) : T(`${h}시간`, `${h}h`);
}

/** 이번 지시에 걸린 시간: 일하는 중이면 "12분째", 마쳤으면 "12분 걸림". 1분이 안 되거나 모르면 빈 글. */
function jobTime(s) {
  if (!s.job || s.act === 'failed') return '';
  const waits = isWaiting(s), busy = !waits && actOf(s).busy;
  if (!s.done && !waits && !busy) return '';
  const ms = (s.done || (waits ? s.since : Math.min(now(), s.last + 30 * 60e3))) - s.job;   // 30분 넘게 조용하면 앱도 더 세지 않는다
  if (ms < 60e3) return '';
  return s.done ? T(`${fmtDur(ms)} 걸림`, `took ${fmtDur(ms)}`) : T(`${fmtDur(ms)}째`, `${fmtDur(ms)} so far`);
}

/** 자리에만 앉혀 둔 파견 직원: 앱을 켠 뒤 온 소식이 없어 시각을 지어내지 않는다. */
const NO_NEWS = T('아직 소식 없음', 'No news yet');
/** 상세의 "마지막 활동" 칸. */
const lastLine = (s) => (s.noNews ? NO_NEWS : s.last ? `${fmtTime(s.last)} (${fmtAgo(now() - s.last)})` : '-');

/** "3분 전" / "3m ago" — 영어는 "just now ago" 가 되지 않게. */
function fmtAgo(ms) {
  const d = fmtDur(ms);
  return LANG === 'en' ? (ms >= 10000 ? `${d} ago` : d) : `${d} 전`;
}

function fmtTime(ms) {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':');
}

function entryName(e) {
  if (!e) return '-';
  if (e === 'claude-vscode') return 'VS Code';
  if (e === 'cursor') return 'Cursor';
  if (e === 'windsurf') return 'Windsurf';
  if (e === 'antigravity') return 'Antigravity (Gemini)';
  if (e === 'gemini') return 'Gemini';
  if (e === 'chatgpt' || e === 'gpt') return 'ChatGPT';
  if (e === 'deepseek') return 'DeepSeek';
  if (e === 'ollama') return 'Ollama';
  if (e === 'aider') return 'Aider CLI';
  if (e === 'roo' || e === 'roo-code') return 'Roo Code';
  if (e === 'cli') return T('터미널', 'Terminal');
  if (e.includes('desktop')) return T('데스크톱 앱', 'Desktop app');
  if (e.startsWith('sdk')) return 'SDK';
  return e;
}

// ───────────────────────────── HUD / 툴팁 / 상세 패널 ─────────────────────────────

const $ = (id) => document.getElementById(id);
const summaryEl = $('summary'), emptyEl = $('empty'), tooltipEl = $('tooltip'), panelEl = $('panel');
const btnAway = $('btnAway'), btnPin = $('btnPin'), btnHook = $('btnHook'), btnSettings = $('btnSettings'), btnPet = $('btnPet'), btnWidget = $('btnWidget'), btnToday = $('btnToday'), btnAchieve = $('btnAchieve');
const btnShop = $('btnShop'), btnCoins = $('hudCoins')?.parentElement, shopModalEl = $('shopModal'), shopCloseBtn = $('shopClose'), shopGridEl = $('shopGrid');
const btnBroadcast = $('btnBroadcast'), btnNightShift = $('btnNightShift');
const broadcastModalEl = $('broadcastModal'), bcCloseBtn = $('bcClose'), bcSessionListEl = $('bcSessionList'), bcPromptInput = $('bcPromptInput'), bcSendBtn = $('bcSendBtn'), bcStatusMsg = $('bcStatusMsg');
const nightShiftModalEl = $('nightShiftModal'), nsCloseBtn = $('nsClose'), nsToggleBtn = $('nsToggleBtn'), nsReportContent = $('nsReportContent'), nsCopyBtn = $('nsCopyBtn');
const settingsEl = $('settings'), settingsBody = $('sBody'), drawerTab = $('drawerTab');

/**
 * 상단 표시가 간판을 덮거나 화면 밖으로 나가지 않게: 자리가 모자라면 말을 빼고 그림과 숫자만(💻 작업 3 → 💻 3),
 * 그래도 모자라면 버튼만 남긴다. 휴대폰(600px 이하)은 맨 위 막대로 줄바꿈하므로 그대로 둔다.
 */
let hudParts = [];
/** 항목마다 묶어서 넣는다 — 휴대폰에서 줄이 바뀔 때 그림과 글이 떨어지지 않게. */
function putHud(parts, gap) {
  summaryEl.replaceChildren(...parts.flatMap((p, i) => {
    const x = elem('span', 'hud-part');
    setPixelContent(x, p);
    return i ? [gap, x] : [x];
  }));
}
function fitHud() {
  const cls = document.body.classList;
  summaryEl.hidden = false;
  hudEl.style.visibility = '';
  summaryEl.title = '';
  putHud(hudParts, ' \u00a0·\u00a0 ');
  if (innerWidth <= 600 || cls.contains('mode-office')) return;
  const room = innerWidth - (cls.contains('panel-open') ? DRAWER_W : 0) - 18;
  if (hudEl.offsetWidth <= room - (6 + plaqueWidth() + 23) * U) return;   // 간판과 벽시계까지 비켜 선다
  putHud(hudParts.map((p) => (/\d/.test(p) ? p.replace(/^(\S+)\s.*?(\d+)\D*$/, '$1 $2') : p.split(' ')[0])), ' ');
  summaryEl.title = hudParts.join('  ·  ');
  if (hudEl.offsetWidth <= room) return;
  summaryEl.hidden = true;
  if (hudEl.offsetWidth > room) hudEl.style.visibility = 'hidden';   // 서랍을 편 좁은 창: 버튼도 들어갈 자리가 없다
}

function refreshHud() {
  if (SETTINGS_WINDOW || WIDGET_WINDOW) {
    document.body.style.setProperty('--hud-h', '0px');
    return;
  }
  updateCoinDisplay();
  let busy = 0, wait = 0, rest = 0, away = 0;
  for (const s of data.sessions) {
    const a = actOf(s);
    if (s.act === 'away') away++;
    else if (a.wait) wait++;
    else if (a.busy) busy++;
    else if (!needsReview(s)) rest++;
  }
  const review = data.sessions.filter(needsReview).length, asked = data.sessions.filter((s) => s.ask && needsReview(s)).length;
  const boxCount = $('hudBoxCount');
  boxCount.textContent = wait + review;
  btnBox.classList.toggle('wait', wait > 0);
  btnBox.classList.toggle('review', !wait && review > 0);
  boxCount.hidden = !(wait + review);
  const parts = [T(`👥 ${data.sessions.length - away}명`, `👥 ${data.sessions.length - away}`)];
  if (REMOTE) {
    parts.unshift(remoteLabel());   // 휴대폰 보기: PC와 이어져 있는지 맨 앞에
    if (remoteState?.away) parts.splice(1, 0, T('🏃 자리 비움', '🏃 Away'));   // 지시·승인을 보낼 수 있다
    document.body.classList.toggle('stale', remoteStale());   // PC가 꺼졌거나 소식이 없으면 사무실을 흐리게(멈춘 모습임을 알게)
  }
  if (busy) parts.push(T(`💻 작업 ${busy}`, `💻 Working ${busy}`));
  if (wait) parts.push(T(`✋ 확인 필요 ${wait}`, `✋ Needs you ${wait}`));
  if (asked) parts.push(`❓ ${ASK_LABEL} ${asked}`);
  if (review > asked) parts.push(T(`📋 결재 대기 ${review - asked}`, `📋 To review ${review - asked}`));
  if (rest) parts.push(T(`☕ 휴식 ${rest}`, `☕ Resting ${rest}`));
  if (away) parts.push(T(`🚪 퇴근 ${away}`, `🚪 Gone home ${away}`));
  // 숫자는 숨긴 직원까지 센다(숨긴 직원이 승인을 기다려도 ✋ 개수·창 제목으로는 알 수 있게)
  const shown = visibleSessions().length;
  const cut = data.sessions.filter((s) => showAway || s.act !== 'away').length - shown;
  if (cut > 0) parts.push(T(`🙈 숨김 ${cut}`, `🙈 Hidden ${cut}`));
  hudParts = parts;
  fitHud();
  // 좁은 화면에서는 상단 표시가 맨 위 막대가 된다(office.css) — 그 높이만큼 사무실을 내려 간판을 덮지 않게
  document.body.style.setProperty('--hud-h', innerWidth <= 600 ? `${hudEl.offsetHeight}px` : '0px');
  refreshEmpty(shown);
  if (widgetOn()) renderWidget();
  document.title = wait ? `(✋${wait}) ${officeTitle()}` : officeTitle();   // 앱 창 제목·작업표시줄에도 반영됨
}

// ───────────────────────────── 작게 보기(위젯) ─────────────────────────────
// 그림 대신 직원·상태를 한 줄씩. PC 앱은 창도 작게(앱이 크기·위치를 따로 기억), 휴대폰은 목록으로만.
// PC에서는 앱(app.json)이 켜짐 여부의 원본 — 다음에 켤 때 처음부터 작은 창으로 뜨게.
const wlistEl = $('wlist');
const LOCAL_WIDGET = REMOTE || DEMO;   // 휴대폰·견본은 창 크기를 안 바꾸고 목록으로만(이 기기에 저장)
let listView = LOCAL_WIDGET && store.get('listView', false);
const widgetOn = () => (LOCAL_WIDGET ? listView : !!appSettings?.widget);

function setWidget(on) {
  if (on) markQuest('try_widget');
  if (LOCAL_WIDGET) { listView = on; store.set('listView', on); applyWidget(); }
  else send({ cmd: 'widget', value: on });   // 앱이 창 크기를 바꾸고 {type:"app", widget} 으로 알려 준다 → applyWidget
}

function applyWidget() {
  const on = widgetOn();
  document.body.classList.toggle('widget', on);
  wlistEl.hidden = !on;
  const cleanView = $('officeCleanView');
  if (cleanView) cleanView.hidden = (appMode !== 'office') || WIDGET_WINDOW || on;
  btnWidget.classList.toggle('on', on);
  if (on) { selectedId = null; renderPanel(); setSettingsOpen(false); renderWidget(); }
  else { lastWidgetH = 0; layoutKey = ''; if (!LOCAL_WIDGET) send({ cmd: 'topmost', value: pinned }); }
}

// 기다리는 직원 → 일하는 직원 → 쉬는 직원 → 퇴근 순, 같은 무리 안에서는 최근 순
const WIDGET_RANK = (s) => (s.act === 'away' ? 3 : actOf(s).wait ? 0 : actOf(s).busy ? 1 : 2);
let lastWidgetH = 0;

function renderWidget() {
  const list = visibleSessions().slice().sort((a, b) => WIDGET_RANK(a) - WIDGET_RANK(b) || (b.last || 0) - (a.last || 0));
  const wait = data.sessions.filter((s) => s.act !== 'away' && actOf(s).wait).length;
  const head = elem('div', 'whd');
  head.append(elem('b', '', officeTitle()), elem('span', '', wait ? `✋ ${wait}` : `👥 ${list.filter((s) => s.act !== 'away').length}`),
    elem('span', 'sp'));
  if (REMOTE) head.append(elem('span', '', remoteLabel()));
  const big = elem('button', '', T('🏢 사무실 복귀 (W)', '🏢 Return to Office (W)'));
  big.title = T('사무실 화면으로 돌아가기 (단축키: W)', 'Back to the office view (Shortcut: W)');
  big.addEventListener('click', () => setWidget(false));
  head.append(big);

  const rows = list.map((s) => {
    const a = actOf(s);
    const st = sessionStatus(s);
    const row = elem('div', 'wrow' + (a.wait ? ' wait' : '') + (s.act === 'away' ? ' away' : ''));
    const tx = elem('div', 'tx', s.text || st.label);
    tx.style.color = a.tone;
    const ic = elem('div', 'ic', st.icon);
    const teamPart = s.team ? s.team : displayName(s);
    const titleText = T(`[${st.label}]${teamPart} — 누르면 크게 보며 이 직원 열기`, `[${st.label}]${teamPart} — click to expand and open this employee`);
    ic.title = titleText;
    row.title = titleText;
    row.append(ic, elem('div', 'nm', displayName(s)),
      elem('div', 'tm', s.act === 'away' ? T('퇴근', 'Gone home') : s.noNews ? NO_NEWS : fmtDur(now() - (s.since || s.last)) + (a.wait ? T(' 기다림', ' wait') : '')), tx);
    row.addEventListener('click', () => { setWidget(false); setTimeout(() => selectSession(s.id), REMOTE ? 0 : 300); });
    return row;
  });
  wlistEl.replaceChildren(head, ...(rows.length ? rows : [elem('div', 'wempty', $('emptyBig').textContent || T('직원이 없어요', 'No employees'))]));

  // 앱 창 높이를 목록에 맞춘다(바뀔 때만)
  const h = Math.ceil(wlistEl.getBoundingClientRect().height);
  if (!LOCAL_WIDGET && h !== lastWidgetH) { lastWidgetH = h; send({ cmd: 'widget-size', height: h }); }
}

// ───────────────────────────── 바탕화면 미니위젯 (Desktop MiniWidget) ─────────────────────────────
// 대표 직원 한 명을 바탕화면 구석(우측 하단 기본, 드래그로 이동)에 작은 책상·컴퓨터와 함께 꺼내 두고,
// 상태(타이핑·생각·손들기·졸음)를 보거나, 바로 지시를 던지거나, 승인·거절하거나, 다른 직원으로 바꿀 수 있다.

const petEl = $('pet');
const LOCAL_PET = REMOTE || DEMO;
let demoPetOpen = LOCAL_PET && (params.get('select') === 'pet' || store.get('petOpen', false));
let demoPetSessionId = store.get('petSessionId', '') || '';
let demoPetCompact = store.get('petCompact', false);
let demoPetNoBg = store.get('petNoBg', false);
let demoPetTopmost = store.get('petTopmost', true);
let demoPetAutoFitHeight = store.get('petAutoFitHeight', true);
const petAutoFitHeightOn = () => (LOCAL_PET ? demoPetAutoFitHeight : (appSettings?.petAutoFitHeight ?? true));
function setPetAutoFitHeight(v) {
  const on = !!v;
  demoPetAutoFitHeight = on;
  store.set('petAutoFitHeight', on);
  send({ cmd: 'pet-auto-fit-height', value: on });
  if (WIDGET_WINDOW) syncPetHeight();
}

const petOn = () => (WIDGET_WINDOW ? true : LOCAL_PET ? demoPetOpen : !!appSettings?.pet);
const petSessionPref = () => (LOCAL_PET ? demoPetSessionId : (appSettings?.petSessionId || ''));
const petCompactOn = () => (LOCAL_PET ? demoPetCompact : !!appSettings?.petCompact);
const petNoBgOn = () => (LOCAL_PET ? demoPetNoBg : !!appSettings?.petNoBg);
const petTopmostOn = () => (LOCAL_PET ? demoPetTopmost : (appSettings?.petTopmost ?? true));

function setPet(on) {
  if (on) markQuest('try_pet');
  if (LOCAL_PET) {
    demoPetOpen = !!on;
    store.set('petOpen', demoPetOpen);
    applyPetState();
    refreshSettings();
  } else {
    send({ cmd: 'pet', value: !!on });
  }
}

function setPetSession(sid) {
  const v = sid || '';
  if (LOCAL_PET) {
    demoPetSessionId = v;
    store.set('petSessionId', v);
    if (petOn()) renderPet();
    refreshSettings();
    if (selectedId) renderPanel();
  } else {
    send({ cmd: 'pet-session', id: v });
  }
}

function setPetCompact(v) {
  if (LOCAL_PET) {
    demoPetCompact = !!v;
    store.set('petCompact', demoPetCompact);
    if (petOn()) renderPet();
    refreshSettings();
  } else {
    send({ cmd: 'pet-compact', value: !!v });
  }
}

function setPetNoBg(v) {
  if (LOCAL_PET) {
    demoPetNoBg = !!v;
    store.set('petNoBg', demoPetNoBg);
    if (petOn()) renderPet();
    refreshSettings();
  } else {
    send({ cmd: 'pet-nobg', value: !!v });
  }
}

function setPetTopmost(v) {
  const on = !!v;
  if (LOCAL_PET) {
    demoPetTopmost = on;
    store.set('petTopmost', on);
    if (petOn()) renderPet();
    refreshSettings();
  } else {
    if (appSettings) appSettings.petTopmost = on;
    send({ cmd: 'pet-topmost', value: on });
    if (petOn()) renderPet();
  }
}

/** 미니위젯에 표시할 대표 직원: 지정한 세션이 있으면 그 직원, 없거나 사라졌으면 확인 필요(✋) → 작업 중 → 최근 활동 순으로 고른다. */
function resolvePetSession() {
  const list = data.sessions || [];
  if (!list.length) return null;
  const pref = petSessionPref();
  if (pref) {
    const found = list.find((s) => s.id === pref);
    if (found) return found;
  }
  const active = list.filter((s) => s.act !== 'away');
  const pool = active.length ? active : list;
  return pool.slice().sort((a, b) => WIDGET_RANK(a) - WIDGET_RANK(b) || (b.last || 0) - (a.last || 0))[0] || list[0];
}

function applyPetState() {
  if (btnPet) {
    btnPet.hidden = REMOTE;
    btnPet.classList.toggle('on', petOn());
  }
  if (WIDGET_WINDOW) {
    document.body.classList.add('widget-window', 'pet-window');
    petEl.hidden = false;
    renderPet();
    return;
  }
  if (DEMO) {
    const show = petOn();
    document.body.classList.toggle('pet-float', show);
    petEl.hidden = !show;
    if (show) renderPet();
  }
}

let petDomBuilt = false, petSelIsOpen = false;
let petHeadEl = null, petSelEl = null, petBgBtn = null, petFoldBtn = null, petPinBtn = null, petModeBtn = null, petStopBtn = null, petAlertEl = null, petAlertTargetId = '';
let petModeMenuEl = null;
let petStageEl = null, petCanvasEl = null, petCtx = null;
let petBarNm = null, petBarSt = null, petAsksEl = null, petFeedEl = null, petFeedHd = null, petFeedTx = null;
let petCmdWrap = null, petInputEl = null, petSendBtn = null, petNoteEl = null, petCancelBtn = null, petWakeBtn = null, petGuideBtn = null, petEmptyEl = null, petIslandEl = null;
let islandDomBuilt = false;
let islandAvatarEl = null, islandInfoEl = null, islandSelEl = null, islandDotEl = null, islandTextEl = null;
let islandActionsEl = null, islandJumpBtn = null, islandStopBtn = null, islandPinBtn = null, islandModeBtn = null, islandCloseBtn = null;
const petArt = document.createElement('canvas');
const petAskEls = new Map();
const petAnswered = new Map();
let petNote = null;   // { sid, at, text }
let lastPetH = 0, lastPetW = 0;

function setupWidgetResize(topEl, bottomEl) {
  if (!WIDGET_WINDOW) return;
  let activeEdge = null;
  let startY = 0;

  const onPointerDown = (e, edge) => {
    if (e.button !== 0) return;
    if (typeof petMode !== 'undefined' && petMode === 'island') return;
    e.preventDefault();
    e.stopPropagation();
    activeEdge = edge;
    startY = e.screenY;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    document.body.classList.add('pet-resizing');
    send({ cmd: 'pet-resize-start', edge });
  };

  const onPointerMove = (e) => {
    if (!activeEdge) return;
    const dy = e.screenY - startY;
    send({ cmd: 'pet-resize-move', edge: activeEdge, deltaY: dy });
  };

  const onPointerUp = (e) => {
    if (!activeEdge) return;
    const dy = e.screenY - startY;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    document.body.classList.remove('pet-resizing');
    send({ cmd: 'pet-resize-end', edge: activeEdge, deltaY: dy });
    activeEdge = null;
  };

  topEl.addEventListener('pointerdown', (e) => onPointerDown(e, 'top'));
  topEl.addEventListener('pointermove', onPointerMove);
  topEl.addEventListener('pointerup', onPointerUp);
  topEl.addEventListener('pointercancel', onPointerUp);

  bottomEl.addEventListener('pointerdown', (e) => onPointerDown(e, 'bottom'));
  bottomEl.addEventListener('pointermove', onPointerMove);
  bottomEl.addEventListener('pointerup', onPointerUp);
  bottomEl.addEventListener('pointercancel', onPointerUp);
}

function ensurePetDom() {
  if (petDomBuilt) return;
  petDomBuilt = true;

  petHeadEl = elem('div', 'pet-head');
  const head = petHeadEl;
  petPinBtn = elem('button', 'pet-ibtn btn-pet-pin', '📌');
  petPinBtn.title = petTopmostOn()
    ? T('항상 위 고정됨 (클릭 시 고정 해제하여 다른 창 뒤에 숨김)', 'Always on top (click to unpin and allow hiding behind windows)')
    : T('항상 위 고정 해제됨 (클릭 시 항상 위로 고정)', 'Not on top (click to pin always on top)');
  petPinBtn.classList.toggle('pinned', petTopmostOn());
  petPinBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petPinBtn.addEventListener('click', () => setPetTopmost(!petTopmostOn()));

  petSelEl = elem('select', 'pet-sel');
  petSelEl.title = T('대표 직원 선택(바탕화면 미니위젯에 표시할 세션)', 'Choose representative employee');
  petSelEl.addEventListener('change', () => {
    setPetSession(petSelEl.value);
    petSelEl.blur();
  });
  petSelEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    petSelIsOpen = true;
  });
  petSelEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  petSelEl.addEventListener('click', (e) => e.stopPropagation());
  petSelEl.addEventListener('focus', () => { petSelIsOpen = true; });
  petSelEl.addEventListener('blur', () => { petSelIsOpen = false; });
  petSelEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      petSelIsOpen = false;
      petSelEl.blur();
    }
  });

  petBgBtn = elem('button', 'pet-ibtn btn-pet-bg', '🖼️');
  petBgBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petBgBtn.addEventListener('click', () => setPetNoBg(!petNoBgOn()));

  petFoldBtn = elem('button', 'pet-ibtn btn-pet-fold', '💬');
  petFoldBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petFoldBtn.addEventListener('click', () => setPetCompact(!petCompactOn()));

  petStopBtn = elem('button', 'pet-ibtn btn-stop btn-pet-stop', '🛑');
  petStopBtn.title = T('현재 세션에 긴급 중단(Ctrl+C) 신호를 보냅니다', 'Send emergency stop (Ctrl+C) to this session');
  petStopBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petStopBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (s) {
      stopSession(s.id);
      petStopBtn.style.opacity = '0.5';
      setTimeout(() => { if (petStopBtn) petStopBtn.style.opacity = '1'; }, 1500);
      markQuest('emergency_stop');
    }
  });
  petStopBtn.hidden = true;

  const focusBtn = elem('button', 'pet-ibtn', '🖥️');
  focusBtn.title = T('이 세션이 열려 있는 작업 창(VS Code · Claude 데스크톱 · 터미널)으로 이동', "Bring this session's working window (VS Code · Claude Desktop · Terminal) to the front");
  focusBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  focusBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (s) jumpToConsole(s.id, s);
  });

  const officeBtn = elem('button', 'pet-ibtn', '🏢');
  officeBtn.title = T('메인 사무실 창에서 이 직원 열기', 'Open this employee in the main office window');
  officeBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  officeBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (WIDGET_WINDOW) send({ cmd: 'pet-open-office', id: s?.id || '' });
    else if (s) selectSession(s.id);
  });

  petModeBtn = elem('button', 'pet-ibtn btn-pet-mode', '🔄');
  petModeBtn.title = T('화면 모드 변경 (미니위젯 · 미니바 · 산책 모드)', 'Change View Mode (MiniWidget · Mini-bar · Walk Mode)');
  petModeBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petModeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePetModeMenu(petModeBtn);
  });

  const petMemeBtn = elem('button', 'pet-ibtn btn-pet-meme', '💡');
  petMemeBtn.title = T('개발자 유머 & 명언 보기 (설정에서 1시간마다 자동 띄우기 가능)', 'Developer Memes & Quotes (auto icebreaker configurable in settings)');
  petMemeBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  petMemeBtn.addEventListener('click', () => triggerDevMeme());

  const closeBtn = elem('button', 'pet-ibtn btn-pet-close', '✕');
  closeBtn.title = T('바탕화면 미니위젯 닫기', 'Close Desktop MiniWidget');
  closeBtn.addEventListener('mousedown', (e) => e.stopPropagation());
  closeBtn.addEventListener('click', () => setPet(false));

  head.append(petPinBtn, petSelEl, petBgBtn, petFoldBtn, petModeBtn, petMemeBtn, petStopBtn, focusBtn, officeBtn, closeBtn);

  petAlertEl = elem('button', 'pet-alert');
  petAlertEl.hidden = true;
  petAlertEl.title = T('클릭하면 확인을 기다리는 직원으로 바로 전환합니다', 'Click to switch to the waiting employee');
  petAlertEl.addEventListener('click', () => {
    if (petAlertTargetId) setPetSession(petAlertTargetId);
  });

  petStageEl = elem('div', 'pet-stage');
  petCanvasEl = document.createElement('canvas');
  petCanvasEl.id = 'petCanvas';
  petCtx = petCanvasEl.getContext('2d');
  const bar = elem('div', 'pet-bar');
  bar.title = T('클릭: 메인 사무실 창에서 자세히 보기', 'Click: open details in the main office');
  petBarNm = elem('span', 'nm');
  petBarSt = elem('span', 'st');
  bar.append(petBarNm, petBarSt);
  bar.addEventListener('click', () => {
    const s = resolvePetSession();
    if (WIDGET_WINDOW) send({ cmd: 'pet-open-office', id: s?.id || '' });
    else if (s) selectSession(s.id);
  });
  petCanvasEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openPetModeMenu(petModeBtn, e.clientX, e.clientY);
  });
  petCanvasEl.addEventListener('mousemove', (e) => {
    const rect = petCanvasEl.getBoundingClientRect();
    const isShimeji = petMode === 'shimeji';
    const cssWidth = Math.max(160, petStageEl.clientWidth || (petEl ? petEl.clientWidth : 300));
    const PW = isShimeji ? Math.max(90, Math.round(cssWidth / (typeof getWidgetSize === 'function' && getWidgetSize() === 'small' ? 2.65 : typeof getWidgetSize === 'function' && getWidgetSize() === 'medium' ? 3.05 : 3.45))) : 94;
    const scale = cssWidth / PW;
    petMouseX = (e.clientX - rect.left) / scale;
    petMouseY = (e.clientY - rect.top) / scale;
    petMouseActive = true;
    petMouseLastMove = performance.now();
  });
  petCanvasEl.addEventListener('mouseleave', () => {
    petMouseActive = false;
  });
  petCanvasEl.addEventListener('click', (e) => {
    if (!isCompanionCatEnabled()) return;
    const breedId = getPrimaryCatType();
    if (breedId === 'none') return;
    const rect = petCanvasEl.getBoundingClientRect();
    const isShimeji = petMode === 'shimeji';
    const cssWidth = Math.max(160, petStageEl.clientWidth || (petEl ? petEl.clientWidth : 300));
    const PW = isShimeji ? Math.max(90, Math.round(cssWidth / (typeof getWidgetSize === 'function' && getWidgetSize() === 'small' ? 2.65 : typeof getWidgetSize === 'function' && getWidgetSize() === 'medium' ? 3.05 : 3.45))) : 94;
    const scale = cssWidth / PW;
    const mx = (e.clientX - rect.left) / scale;
    const my = (e.clientY - rect.top) / scale;

    let hit = false;
    let heartX = mx, heartY = my;
    if (isShimeji) {
      const catBaseY = Math.max(4, (petArt.height - 25)) + 17;
      if (Math.abs(mx - (shimejiCatX + 4)) < 14 && Math.abs(my - catBaseY) < 14) {
        hit = true;
        heartX = shimejiCatX + 5;
        heartY = catBaseY - 4;
      }
    } else {
      const deskX = petNoBgOn() ? 14 : 20;
      const deskY = petNoBgOn() ? 6 : 8;
      const monX = deskX + 36, monY = deskY + 18;
      if (mx >= monX - 3 && mx <= monX + 21 && my >= monY - 8 && my <= monY + 8) {
        hit = true;
        heartX = monX + 8;
        heartY = monY - 6;
      }
    }
    if (hit) {
      e.stopPropagation();
      playRetroSound(Math.random() < 0.5 ? 'cat' : 'purr');
      spawnPetCompanionHearts(heartX, heartY);
      const catName = getCatName(breedId);
      showToast(T(`💕 대표 고양이 「${catName}」이(가) 골골송을 부릅니다!`, `💕 Companion Cat "${catName}" purrs happily!`), '🐱');
    }
  });
  petStageEl.append(petCanvasEl, bar);

  // 위젯/미니바의 빈 공간을 잡고 끌면 창 이동 (선택창·버튼·입력창 등 인터랙티브 요소는 제외)
  const startDrag = (e) => {
    if (e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('select, button, input, textarea, a, option, .island-actions, .island-btn, .island-sel, .pet-bar, .pet-ask-card, .pet-feed, .pet-cmd, .pet-empty, .voice-btn, .reply-btn, .pet-resize-handle')) return;
    if (WIDGET_WINDOW) send({ cmd: 'pet-drag' });
  };
  head.addEventListener('mousedown', startDrag);
  petStageEl.addEventListener('mousedown', startDrag);
  if (petEl) petEl.addEventListener('mousedown', startDrag);
  if (WIDGET_WINDOW) document.addEventListener('mousedown', startDrag);

  petEmptyEl = elem('div', 'pet-empty');
  petAsksEl = elem('div', 'pet-asks');

  petFeedEl = elem('div', 'pet-feed');
  petFeedHd = elem('div', 'hd');
  petFeedTx = elem('div', 'tx');
  petFeedEl.append(petFeedHd, petFeedTx);

  petCmdWrap = elem('div', 'pet-cmd');
  const irow = elem('div', 'pet-input-row');
  petInputEl = elem('textarea', 'field');
  petInputEl.rows = 1;
  petInputEl.maxLength = 1000;
  petInputEl.placeholder = T('이 직원에게 보낼 지시', 'Instruction for this employee (Enter to send)');
  petSendBtn = elem('button', 'pet-send', T('보내기', 'Send'));
  petSendBtn.addEventListener('click', sendPetSay);
  petInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPetSay();
    }
  });
  const petVoiceBtn = elem('button', 'mini voice-btn', '🎙️');
  petVoiceBtn.type = 'button';
  petVoiceBtn.title = T('음성으로 지시하기 (Voice Prompt)', 'Voice-to-Prompt');
  setupVoicePrompt(petVoiceBtn, petInputEl);
  irow.append(petInputEl, petVoiceBtn, petSendBtn);
  const noteRow = elem('div', 'pet-note-row');
  petNoteEl = elem('div', 'pet-note');
  petCancelBtn = elem('button', 'cancel-q', T('취소', 'Cancel'));
  petCancelBtn.title = T('아직 전달되지 않은 대기 중 지시를 취소합니다', 'Cancel the queued instruction');
  petCancelBtn.hidden = true;
  petCancelBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (s) cancelQueuedSay(s.id);
  });
  petWakeBtn = elem('button', 'wake-term', T('🖥️ 터미널로', '🖥️ Terminal'));
  petWakeBtn.title = T('터미널 창으로 이동 후 Ctrl+V로 붙여넣고 Enter를 누르세요 (지시가 복사됨)', 'Focus terminal & press Ctrl+V then Enter (copied)');
  petWakeBtn.hidden = true;
  petWakeBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (s) onWakeTerminal(s.id);
  });
  petGuideBtn = elem('button', 'guide-link', T('ℹ️ 안내', 'ℹ️ Guide'));
  petGuideBtn.title = T('세션 최초 연결 방법 안내 보기', 'View first-time connection guide');
  petGuideBtn.hidden = true;
  petGuideBtn.addEventListener('click', () => {
    const s = resolvePetSession();
    if (s) openConnectGuide(s.id);
  });
  noteRow.append(petNoteEl, petCancelBtn, petWakeBtn, petGuideBtn);
  petCmdWrap.append(irow, noteRow);

  petIslandEl = elem('div', 'island-wrap');
  petIslandEl.hidden = true;

  const petResizeTop = elem('div', 'pet-resize-handle top');
  petResizeTop.title = T('위아래로 드래그하여 높이 조절', 'Drag up/down to resize height');
  const petResizeBottom = elem('div', 'pet-resize-handle bottom');
  petResizeBottom.title = T('위아래로 드래그하여 높이 조절', 'Drag up/down to resize height');
  setupWidgetResize(petResizeTop, petResizeBottom);

  petEl.replaceChildren(petResizeTop, head, petAlertEl, petStageEl, petEmptyEl, petAsksEl, petFeedEl, petCmdWrap, petIslandEl, petResizeBottom);
}

// ───────────────────────────── 📱 모바일 & 원격 제어: Diff 아코디언 & 음성 지시 ─────────────────────────────


// ───────────────────────────── 💬 개발자 유머 명언 & 이스터에그 ─────────────────────────────
const DEV_MEMES = [
  { ko: "내 컴퓨터에서는 잘 되는데요? 🤷‍♂️", en: "Works on my machine! 🤷‍♂️" },
  { ko: "버그가 아니라 문서화되지 않은 기능입니다. ✨", en: "It's not a bug, it's an undocumented feature. ✨" },
  { ko: "세상에는 10종류의 사람이 있습니다. 이진수를 아는 자와 모르는 자. 🤓", en: "10 types of people: those who understand binary, and those who don't. 🤓" },
  { ko: "Git commit -m '진짜_최종_진짜최종_수정' 📦", en: "Git commit -m 'final_v2_final_FINAL' 📦" },
  { ko: "커피를 코드로 변환하는 유기물 프로세서 가동 중 ☕", en: "Converting coffee into clean code... ☕" },
  { ko: "TODO: 나중에 고치기 (작성일: 3년 전) ⏳", en: "TODO: fix this later (written 3 years ago) ⏳" },
  { ko: "99개의 버그를 잡았더니, 127개의 버그가 새로 생겼습니다. 🐛", en: "99 bugs in the code, fix one, 127 bugs in the code. 🐛" },
  { ko: "배포는 금요일 오후 5시에 하는 게 제맛이지! 🚀", en: "Nothing beats deploying to production at 5 PM on Friday! 🚀" },
  { ko: "StackOverflow가 다운되면 전 세계 개발 생산성은 0이 된다. 📉", en: "If StackOverflow goes down, global dev productivity drops to 0. 📉" },
  { ko: "인생은 짧고, 빌드 시간은 깁니다. ⏳", en: "Life is short, but build times are eternal. ⏳" },
  { ko: "주석이 필요 없는 코드가 최고의 코드라고 누가 그랬더라...? 🤔", en: "Who said self-documenting code never needs comments? 🤔" },
  { ko: "CSS 센터 정렬하다가 3시간이 순식간에 증발했습니다. 🎨", en: "Spent 3 hours trying to center a div with CSS. 🎨" },
  { ko: "정규표현식으로 문제를 해결하려다 두 개의 문제가 생겼다. 🌀", en: "Used regex to solve a problem. Now I have two problems. 🌀" },
  { ko: "캐시를 비웠더니 모든 게 해결되었습니다. 마법인가? 🪄", en: "Clearing cache solved everything. Is this magic? 🪄" },
  { ko: "세미콜론 하나 때문에 3시간째 야근 중... 😅", en: "Overtime due to a missing semicolon... 😅" },
  { ko: "다크 모드가 없으면 코딩을 할 수 없는 몸이 되어버렸다. 🕶️", en: "Can't code without Dark Mode anymore. 🕶️" },
  { ko: "테스트 코드는 안 짰지만 마음속으로 간절히 기도했습니다. 🙏", en: "No unit tests, just thoughts and prayers. 🙏" },
  { ko: "프로덕션 DB에 직접 DROP TABLE을 날릴 뻔했다... 😱", en: "Almost ran DROP TABLE directly in production... 😱" },
  { ko: "레거시 코드를 열어 욕했더니 과거의 내가 쓴 코드였다. 🤦", en: "Hated legacy code only to realize I wrote it last year. 🤦" },
  { ko: "새 프레임워크가 또 나왔다고요? 어제 배운 건 어쩌고! 🤯", en: "A new JS framework came out? But I just learned one yesterday! 🤯" },
  { ko: "안 돌아가는 코드: 왜 안 돌아가지? / 돌아가는 코드: 왜 돌아가지? 🤖", en: "Broken code: Why doesn't it work? / Working code: Why DOES it work? 🤖" },
  { ko: "컴파일 성공의 희열은 10초, 런타임 에러의 고통은 10시간. ⚡", en: "Compile joy lasts 10s; runtime error pain lasts 10 hours. ⚡" },
  { ko: "인간은 실수하고, 컴퓨터는 그 실수를 초당 수십억 번 반복한다. 💻", en: "To err is human, to repeat it billions of times per sec is a computer. 💻" },
  { ko: "이 코드는 오직 나와 신만이 이해할 수 있었지만, 지금은 신만이 안다. 🕊️", en: "Only God and I understood this code. Now only God knows. 🕊️" },
  { ko: "완벽한 코드란 더 이상 지울 것이 없을 때 완성된다. ✂️", en: "Perfection is achieved not when there is nothing to add, but nothing left to remove. ✂️" },
  { ko: "코드 리뷰 코멘트: '이게 왜 돌아가죠?' 🧐", en: "Code review comment: 'Why does this even work?' 🧐" },
  { ko: "재부팅 한 번에 해결되는 버그만큼 허탈한 것도 없다. 🔄", en: "Nothing feels emptier than a bug fixed by a simple reboot. 🔄" },
  { ko: "하드코딩은 미래의 나에게 빚을 지는 일이다. 💳", en: "Hardcoding is just taking a loan from future me. 💳" },
  { ko: "콘솔창에 'asdf' 찍어가며 디버깅하는 나를 발견했다. 🕵️", en: "Caught myself debugging with console.log('asdf'). 🕵️" },
  { ko: "오늘 할 일을 내일의 AI에게 미루자. 🤖", en: "Never do today what AI can do for you tomorrow. 🤖" },
  { ko: "개발자의 가장 큰 거짓말 TOP 3: 1. 다 됐어요 2. 5분만요 3. 버그 없어요 🤥", en: "Top 3 dev lies: 1. Almost done 2. Just 5 mins 3. No bugs 🤥" },
  { ko: "자바스크립트: [] + [] = '' 인데 [] + {} = [object Object] 입니다. 🤯", en: "JS: [] + [] = '' but [] + {} = [object Object]. Beautiful. 🤯" },
  { ko: "이 코드는 절대 건드리지 마세요. 왜 돌아가는지 아무도 모릅니다. ⚠️", en: "Do not touch this code. Nobody knows why it works. ⚠️" },
  { ko: "프로그래밍: 10초 걸리는 반복 작업을 자동화하려고 사흘 밤을 새우는 여정 💡", en: "Programming: spending 3 days automating a 10-second task. 💡" },
  { ko: "git push --force 를 누르는 순간 인생의 주마등이 스쳐 지나갔다. 💥", en: "Life flashed before my eyes right when I ran git push --force. 💥" },
  { ko: "패키지 하나 추가했을 뿐인데 node_modules가 블랙홀이 되었습니다. 🕳️", en: "Added one package, now node_modules has its own gravity. 🕳️" },
  { ko: "QA 엔지니어가 펍에 와서 맥주 0잔, 999999잔, 도마뱀 한 마리를 주문했다. 🦎", en: "QA engineer orders: 0 beers, 999999 beers, and a lizard. 🦎" },
  { ko: "개발자가 제일 무서워하는 슬랙: '혹시 지금 잠깐 통화 가능하세요?' 😱", en: "Scariest Slack message: 'Quick call right now?' 😱" },
  { ko: "변수명 고민하는 데 40분, 실제 로직 코딩하는 데 3분 걸렸습니다. 🏷️", en: "Naming variables: 40 mins. Writing logic: 3 mins. 🏷️" },
  { ko: "코드가 깔끔해질 때까지 리팩토링하다가 원래 기능 구현을 까먹었다. 🌀", en: "Refactored so hard I forgot what the function was for. 🌀" },
  { ko: "개발자에게 10월 31일(Oct 31)과 12월 25일(Dec 25)은 같은 날이다. (Oct 31 == Dec 25) 🎃", en: "Why Halloween == Christmas? Because Oct 31 == Dec 25! 🎃" },
  { ko: "도커(Docker)를 썼더니 이제 모든 컴퓨터에서 똑같이 에러가 납니다! 🐳", en: "Used Docker: now it crashes on everyone's PC identically! 🐳" },
  { ko: "키보드 샷건 치려다가 기계식 키보드 스위치 가격 생각하고 참았습니다. ⌨️", en: "Wanted to smash my keyboard, but remembered switch prices. ⌨️" },
  { ko: "배포 직후 트래픽 그래프가 0으로 떨어졌다... 트래픽이 없거나 서버가 죽었거나. 📉", en: "Traffic graph dropped to 0: either no visitors, or server is dead. 📉" },
  { ko: "이번 패치: 버그 1개 수정 완료, 새로운 미지의 버그 10개 도입! 🎁", en: "Patch notes: 1 bug fixed, 10 new mystery bugs introduced! 🎁" },
  { ko: "개발자 면접: '당신의 단점은?' '재귀호출(재귀호출(재귀호출)).' 🔄", en: "Interviewer: 'Your weakness?' Me: 'recursion(recursion()).' 🔄" },
  { ko: "소프트웨어의 모든 문제는 중간 추상화 레이어 하나를 더 두면 해결된다. 🧅", en: "All problems can be solved by another layer of abstraction. 🧅" },
  { ko: "주말에 심심해서 토이 프로젝트 시작했다가 월요일에 멘붕이 왔습니다. 🧸", en: "Started a fun toy project on Saturday; full panic by Monday. 🧸" },
  { ko: "Ctrl+C, Ctrl+V 는 인류 최고의 발명품이자 기술 부채의 어머니입니다. 📋", en: "Copy-paste: humanity's best gift and mother of tech debt. 📋" },
  { ko: "AI야, 네가 직접 짠 코드인데 왜 널 포인터 익셉션이 나니? 🤖💥", en: "Dear AI, you wrote this, why NullPointerException? 🤖💥" },
  { ko: "누가 이 끔찍한 코드를 짰나 git blame을 켰더니 어제의 나였다. 🤫", en: "Ran git blame in anger, turned out to be me yesterday. 🤫" },
  { ko: "테스트 커버리지 100% 달성! 하지만 유저가 엔터 키를 5번 연타했다. 💥", en: "100% test coverage until user spams Enter 5 times. 💥" },
  { ko: "세상에서 가장 오래 살아남는 코드는 '임시로 대충 땜질한 코드'이다. 🏛️", en: "Nothing lasts longer than a temporary quick fix. 🏛️" },
  { ko: "세상에서 제일 위험한 말: '코드 딱 한 줄 고쳤으니까 그냥 배포하자.' ⚠️", en: "Deadliest words: 'Just a one-line change, ship it!' ⚠️" },
  { ko: "메모리 릭 원인 분석 중... 크롬 탭 70개 켜둔 건 절대 비밀입니다. 🤫", en: "Hunting a memory leak... ignore my 70 Chrome tabs. 🤫" },
  { ko: "디버깅은 자기가 범인이면서 동시에 탐정인 추리 영화를 찍는 것과 같다. 🕵️‍♂️", en: "Debugging is being both the detective and the murderer. 🕵️‍♂️" },
  { ko: "퇴근 5분 전에 온 메신저: '혹시 이거 간단한 수정 하나만 부탁드려도 될까요?' 🚨", en: "5 mins to 6 PM: 'Hey, could you do one tiny quick fix?' 🚨" },
  { ko: "RESTful하게 만들려다 결국 POST 만능주의로 타협한 나의 API... 🤝", en: "Started RESTful, ended up making everything POST. 🤝" },
  { ko: "개발자의 아침 루틴: 커피 마시며 어제 왜 코드가 작동했는지 의심하기 ☕", en: "Morning routine: sipping coffee wondering why it worked yesterday. ☕" },
  { ko: "README.md: 작성하겠다고 결심한 뒤 영원히 방치되는 문서 1위 📜", en: "README.md: the doc everyone promises to finish tomorrow. 📜" },
  { ko: "클라우드 인프라 월간 청구서 메일을 여는 순간 식은땀이 흘렀다. 💸", en: "Opening the monthly AWS bill: the ultimate horror film. 💸" },
  { ko: "의자 높이와 모니터 각도 세팅에 하루 근무 시간의 30%를 투자합니다. 💺", en: "Ergonomic adjustments: 30% of total daily output. 💺" },
  { ko: "주니어 개발자: '이거 왜 안 되죠?' / 시니어 개발자: '이거 왜 되죠?' 🧙‍♂️", en: "Junior: 'Why doesn't this work?' Senior: 'Why DOES this work?' 🧙‍♂️" },
  { ko: "코드가 한 번에 컴파일되면 기쁜 게 아니라 등골이 오싹해진다. 👻", en: "Code compiled on the first try? Panic ensues. 👻" },
  { ko: "인덴트 논쟁: 탭(Tab)파와 스페이스 2칸파, 그리고 스페이스 4칸파의 대전쟁 🥊", en: "Tabs vs 2 Spaces vs 4 Spaces: the never-ending holy war. 🥊" },
  { ko: "하드웨어: 발로 찰 수 있는 부품 / 소프트웨어: 욕만 할 수 있는 부품 🖥️", en: "Hardware: part you can kick. Software: part you can only curse at. 🖥️" },
  { ko: "밤샘 코딩의 진리: 새벽 3시에 짠 천재적인 코드는 아침 9시에 쓰레기가 된다. 🌙", en: "Genius code written at 3 AM becomes garbage at 9 AM. 🌙" },
  { ko: "스택오버플로우 답변: '저도 같은 문제를 겪고 있습니다' (작성일: 2012년) 💀", en: "StackOverflow answer: 'I have the same issue too' (Posted 2012) 💀" },
  { ko: "버그를 고쳤더니 고객이 '그 기능 좋아했는데 왜 없앴어요?'라고 항의했다. 🙃", en: "Fixed a bug, user complained: 'I loved that feature!' 🙃" },
  { ko: "개발자 십계명 제1조: 잘 돌아가는 레거시는 숨소리도 내지 말고 건너지 마라. 🤫", en: "Dev rule #1: If legacy code works, don't even breathe near it. 🤫" }
];

const playSfx = (k) => playRetroSound(k === 'quest' ? 'done' : k);
let currentDevMeme = null;
let devMemeExpires = 0;
let lastMemeIndex = -1;

function triggerDevMeme(isAuto = false) {
  if (appMode === 'office') return;
  let idx = 0, attempts = 0;
  do {
    idx = Math.floor(Math.random() * DEV_MEMES.length);
    attempts++;
  } while (DEV_MEMES.length > 1 && idx === lastMemeIndex && attempts < 10);
  lastMemeIndex = idx;

  const item = DEV_MEMES[idx];
  const txt = LANG === 'en' ? item.en : item.ko;
  currentDevMeme = txt;
  const MEME_DURATION = 14000; // 최소 10초 이상 유지 (14초로 여유롭게 노출)
  devMemeExpires = performance.now() + MEME_DURATION;
  store.set('lastMemeAt', Date.now());

  const soundEnabled = store.get('memeSound', true) !== false;
  if (soundEnabled) {
    if (!isAuto) {
      playSfx('coin');
    } else {
      if (appSettings?.notifySound !== false) playRetroSound('test');
    }
  }

  if (petMode === 'island') {
    showIslandToast(txt, '💡', MEME_DURATION);
  } else if (!WIDGET_WINDOW) {
    showToast(txt, '💡', MEME_DURATION);
  }
}

function checkDevMemeTimer() {
  let intervalMin = Number(store.get('memeInterval', 60));
  // 기존 1분 등 테스트용 잔여 설정값 자동 복구 (30분 미만 양수는 1시간(60분) 기본값으로 원복)
  if (intervalMin > 0 && intervalMin < 30) {
    intervalMin = 60;
    store.set('memeInterval', 60);
  }
  if (intervalMin <= 0) return;
  const intervalMs = intervalMin * 60 * 1000;
  const nowMs = Date.now();
  let lastAt = Number(store.get('lastMemeAt', 0));
  if (!lastAt) {
    store.set('lastMemeAt', nowMs);
    return;
  }
  if (nowMs - lastAt >= intervalMs) {
    store.set('lastMemeAt', nowMs);
    triggerDevMeme(true);
  }
}

// ───────────────────────────── 🪟 Feature 4: 미니위젯 모드 (시메지 산책 & 다이내믹 아일랜드) ─────────────────────────────
let petMode = (params.has('island') && params.get('island') === '1')
  ? 'island'
  : (params.has('walk') && params.get('walk') === '1')
  ? 'shimeji'
  : store.get('petMode', 'normal'); // 'normal' | 'shimeji' | 'island'
let shimejiX = 24, shimejiVx = 1, shimejiState = 'walk', shimejiNextSwitch = 0, shimejiVy = 0, shimejiY = 0, shimejiLastTs = 0;
// 🐾 대표 고양이 (미니위젯 모니터 위 & 산책 모드 동반) 상태 변수
let petCatState = 'loaf', petCatNextSwitch = 0, petCatLastTs = 0;
let petMouseX = -100, petMouseY = -100, petMouseActive = false, petMouseLastMove = 0;
let shimejiCatX = 10, shimejiCatY = 0, shimejiCatVy = 0, shimejiCatVx = 1, shimejiCatState = 'follow', shimejiCatNextSwitch = 0;
let petCompanionHearts = [];

function spawnPetCompanionHearts(px, py) {
  for (let i = 0; i < 3; i++) {
    petCompanionHearts.push({
      x: px + (Math.random() * 6 - 3),
      y: py,
      birth: performance.now(),
    });
  }
}

function drawPetCompanionHearts(c, scale, t) {
  if (petCompanionHearts.length === 0) return;
  const now = performance.now();
  petCompanionHearts = petCompanionHearts.filter((h) => now - h.birth < 1200);
  for (const h of petCompanionHearts) {
    const elapsed = (now - h.birth) / 1200;
    const x = (h.x + Math.sin(elapsed * 6) * 2) * scale;
    const y = (h.y - elapsed * 14) * scale;
    c.save();
    c.globalAlpha = Math.max(0, 1 - elapsed);
    c.font = '10px sans-serif';
    c.textAlign = 'center';
    c.fillText('💕', x, y);
    c.restore();
  }
}

// 🐱 미니위젯 모니터 위 대표 고양이 픽셀아트 렌더러
function drawMonitorCatPixels(cx, cy, pal, breedId, state, t, mouseRelX) {
  const dir = mouseRelX < 0 ? -1 : 1;
  const isCheese = breedId === 'cheese';
  const isCalico = breedId === 'calico';
  const eyeR = pal.eyeR || pal.eye;

  if (state === 'loaf') {
    // 1. 식빵 굽기: 모니터 위에 앞발을 쏙 넣고 단정하게 앉아 가벼운 숨쉬기
    const breath = tick(t, 900) ? 1 : 0;
    R(cx + 1, cy - 3 - breath, 8, 3, pal.base);
    R(cx + 2, cy - 1 - breath, 6, 1, pal.white);
    if (isCheese) {
      P(cx + 3, cy - 3 - breath, pal.dark);
      P(cx + 5, cy - 3 - breath, pal.dark);
    } else if (isCalico) {
      P(cx + 3, cy - 3 - breath, pal.dark);
      P(cx + 5, cy - 2 - breath, pal.black || '#1f2937');
    }
    R(cx + 6, cy - 4 - breath, 4, 3, pal.base);
    P(cx + 6, cy - 5 - breath, pal.ear || pal.dark);
    P(cx + 8, cy - 5 - breath, pal.ear || pal.dark);
    const blink = tick(t, 2200, 20) === 0;
    if (blink) {
      P(cx + 7, cy - 3 - breath, pal.dark);
      P(cx + 9, cy - 3 - breath, pal.dark);
    } else {
      P(cx + 7, cy - 3 - breath, pal.eye);
      P(cx + 9, cy - 3 - breath, eyeR);
    }
    P(cx + 8, cy - 2 - breath, pal.nose);
    const tailWag = tick(t, 350) ? 1 : 0;
    P(cx, cy - 2 - breath, pal.dark);
    P(cx, cy - 1 - breath, pal.dark);
    P(cx - tailWag, cy - breath, pal.base);
  } else if (state === 'belly_look_down') {
    // 2. 배 깔고 모니터 내려다보기: 턱과 솜방망이 앞발을 베젤에 걸치고 화면 응시
    const breath = tick(t, 1100) ? 1 : 0;
    R(cx + 1, cy - 2 - breath, 9, 2, pal.base);
    if (isCheese) {
      P(cx + 3, cy - 2 - breath, pal.dark);
      P(cx + 6, cy - 2 - breath, pal.dark);
    } else if (isCalico) {
      P(cx + 3, cy - 2 - breath, pal.dark);
      P(cx + 5, cy - 2 - breath, pal.black || '#1f2937');
    }
    R(cx + 5, cy - 2, 4, 2, pal.base);
    P(cx + 5, cy - 3, pal.ear || pal.dark);
    P(cx + 8, cy - 3, pal.ear || pal.dark);
    P(cx + 6, cy - 1, pal.eye);
    P(cx + 8, cy - 1, eyeR);
    P(cx + 7, cy, pal.nose);
    // 베젤 아래로 삐져나온 솜방망이 앞발 2개
    P(cx + 5, cy + 1, pal.white);
    P(cx + 9, cy + 1, pal.white);
    const tailSwing = tick(t, 400) ? 1 : 0;
    P(cx, cy - 2, pal.dark);
    P(cx - 1, cy - 1 + tailSwing, pal.base);
  } else if (state === 'paw_swipe') {
    // 3. 앞발 뻗기 / 마우스 잡기: 몸을 기울이고 한쪽 앞발을 화면으로 뻗어 휘젓기
    const step = tick(t, 150, 4);
    R(cx + 1, cy - 3, 8, 3, pal.base);
    R(cx + 2, cy - 1, 6, 1, pal.white);
    R(cx + 5, cy - 3, 4, 3, pal.base);
    P(cx + 5, cy - 4, pal.ear || pal.dark);
    P(cx + 8, cy - 4, pal.ear || pal.dark);
    P(cx + 6, cy - 2, pal.eye);
    P(cx + 8, cy - 2, eyeR);
    P(cx + 7, cy - 1, pal.nose);
    P(cx + 4, cy, pal.white);
    if (step === 0) {
      P(cx + 8, cy + 1, pal.base);
      P(cx + 8, cy + 2, pal.white);
    } else if (step === 1) {
      P(cx + 8, cy + 1, pal.base);
      P(cx + 7, cy + 3, pal.white);
      P(cx + 6, cy + 3, '#fef08a');
    } else if (step === 2) {
      P(cx + 8, cy + 1, pal.base);
      P(cx + 9, cy + 3, pal.white);
      P(cx + 10, cy + 3, '#fef08a');
    } else {
      P(cx + 8, cy + 1, pal.white);
    }
    const tw = tick(t, 120) ? 1 : 0;
    P(cx, cy - 2, pal.dark);
    P(cx - tw, cy - 3, pal.dark);
    P(cx - tw, cy - 4, pal.base);
  } else if (state === 'groom') {
    // 4. 세수 / 그루밍: 솜방망이 앞발로 뺨과 귀를 슥슥
    const swipe = tick(t, 200, 2);
    R(cx + 1, cy - 3, 8, 3, pal.base);
    R(cx + 2, cy - 1, 6, 1, pal.white);
    R(cx + 6, cy - 4, 4, 3, pal.base);
    P(cx + 6, cy - 5, pal.ear || pal.dark);
    P(cx + 8, cy - 5, pal.ear || pal.dark);
    P(cx + 7, cy - 3, pal.eye);
    P(cx + 9, cy - 3, eyeR);
    P(cx + 8, cy - 2, pal.nose);
    P(cx + 9, cy - 3 - swipe, pal.white);
    P(cx + 8, cy - 2 - swipe, pal.white);
    P(cx, cy - 2, pal.dark);
    P(cx, cy - 1, pal.base);
  } else if (state === 'stretch') {
    // 5. 기지개: 앞발은 쭉 뻗고 엉덩이는 살짝 들기
    R(cx + 2, cy - 4, 6, 3, pal.base);
    P(cx + 1, cy - 4, pal.dark);
    R(cx + 6, cy - 2, 4, 2, pal.base);
    P(cx + 7, cy - 3, pal.ear || pal.dark);
    P(cx + 9, cy - 3, pal.ear || pal.dark);
    P(cx + 8, cy - 1, pal.eye);
    P(cx + 9, cy - 1, pal.nose);
    P(cx + 9, cy, pal.white);
    P(cx + 10, cy, pal.white);
    P(cx + 1, cy - 5, pal.dark);
    P(cx + 2, cy - 6, pal.base);
  } else {
    // 6. sleep: 웅크리고 잠자기
    const breath = tick(t, 1200) ? 1 : 0;
    R(cx + 2, cy - 3 - breath, 7, 3, pal.base);
    R(cx + 3, cy - 1 - breath, 5, 1, pal.white);
    P(cx + 6, cy - 4 - breath, pal.ear || pal.dark);
    P(cx + 8, cy - 4 - breath, pal.ear || pal.dark);
    P(cx + 7, cy - 2 - breath, pal.dark);
    P(cx + 8, cy - 2 - breath, pal.nose);
    P(cx + 1, cy - 2 - breath, pal.dark);
    P(cx + 1, cy - 1 - breath, pal.base);
    if (tick(t, 2400) && tick(t, 1200)) {
      P(cx + 9, cy - 5, '#f472b6');
    }
  }
}

function drawMiniWidgetMonitorCat(mx, my, breedId, ts) {
  const breed = CAT_BREEDS[breedId] || CAT_BREEDS.cheese;
  const pal = breed.palette;

  const mouseNearMonitor = petMouseActive && (performance.now() - petMouseLastMove < 2500) &&
    (petMouseX >= mx - 4 && petMouseX <= mx + 22 && petMouseY >= my - 6 && petMouseY <= my + 20);

  if (mouseNearMonitor) {
    petCatState = 'paw_swipe';
    petCatNextSwitch = ts + 2000;
  } else if (ts > petCatNextSwitch) {
    const rnd = Math.random();
    if (rnd < 0.35) {
      petCatState = 'loaf';
      petCatNextSwitch = ts + 5000 + Math.random() * 5000;
    } else if (rnd < 0.65) {
      petCatState = 'belly_look_down';
      petCatNextSwitch = ts + 6000 + Math.random() * 4000;
    } else if (rnd < 0.80) {
      petCatState = 'paw_swipe';
      petCatNextSwitch = ts + 3000 + Math.random() * 2500;
    } else if (rnd < 0.90) {
      petCatState = 'groom';
      petCatNextSwitch = ts + 4000 + Math.random() * 2000;
    } else if (rnd < 0.95) {
      petCatState = 'stretch';
      petCatNextSwitch = ts + 3000 + Math.random() * 1500;
    } else {
      petCatState = 'sleep';
      petCatNextSwitch = ts + 7000 + Math.random() * 5000;
    }
  }

  const cx = mx + 3;
  const cy = my;
  const mouseRelX = petMouseActive ? (petMouseX - (mx + 8)) : 1;
  drawMonitorCatPixels(cx, cy, pal, breedId, petCatState, ts, mouseRelX);
}

// 🐾 산책 모드 대표 고양이 픽셀아트 렌더러
function drawShimejiCatPixels(x, y, pal, breedId, state, dir, t) {
  const isCheese = breedId === 'cheese';
  const isCalico = breedId === 'calico';
  const eyeR = pal.eyeR || pal.eye;
  const bboxW = 12;

  const cP = (dx, dy, c) => {
    const rx = dir === 1 ? x + dx : x + (bboxW - 1 - dx);
    P(rx, y + dy, c);
  };
  const cR = (dx, dy, w, h, c) => {
    const rx = dir === 1 ? x + dx : x + (bboxW - dx - w);
    R(rx, y + dy, w, h, c);
  };

  if (state === 'follow' || state === 'curious') {
    const step = tick(t, 130, 4);
    const bob = (step === 1 || step === 3) ? 1 : 0;

    cR(2, 1 - bob, 7, 3, pal.base);
    if (isCheese) {
      cP(4, 1 - bob, pal.dark);
      cP(6, 1 - bob, pal.dark);
    } else if (isCalico) {
      cP(4, 1 - bob, pal.dark);
      cP(5, 2 - bob, pal.black || '#1f2937');
    }
    cR(3, 3 - bob, 5, 1, pal.white);

    cR(7, -1 - bob, 4, 3, pal.base);
    cP(8, -2 - bob, pal.ear || pal.dark);
    cP(10, -2 - bob, pal.ear || pal.dark);
    cP(9, 0 - bob, pal.eye);
    cP(10, 0 - bob, eyeR);
    cP(10, 1 - bob, pal.nose);

    const tw = tick(t, 180) ? 1 : 0;
    cP(1, 1 - bob, pal.dark);
    cP(0, 0 - bob, pal.dark);
    cP(0 - tw, -1 - bob, pal.base);

    const fstep = (step === 0 ? 1 : step === 2 ? -1 : 0);
    const bstep = (step === 1 ? 1 : step === 3 ? -1 : 0);
    cP(7 + fstep, 4, pal.base);
    cP(7 + fstep, 5, pal.white);
    cP(3 + bstep, 4, pal.base);
    cP(3 + bstep, 5, pal.white);
  } else if (state === 'sit') {
    const breath = tick(t, 1000) ? 1 : 0;
    cR(3, 1 - breath, 5, 4, pal.base);
    cR(4, 2 - breath, 3, 3, pal.white);
    if (isCheese) {
      cP(4, 1 - breath, pal.dark);
      cP(6, 2 - breath, pal.dark);
    }
    cR(5, -2 - breath, 4, 3, pal.base);
    cP(6, -3 - breath, pal.ear || pal.dark);
    cP(8, -3 - breath, pal.ear || pal.dark);
    cP(7, -1 - breath, pal.eye);
    cP(8, -1 - breath, eyeR);
    cP(8, 0 - breath, pal.nose);

    cP(7, 5, pal.white);
    cP(5, 5, pal.white);

    const tw = tick(t, 400) ? 1 : 0;
    cP(2, 3, pal.dark);
    cP(2 + tw, 4, pal.dark);
    cP(3 + tw, 5, pal.base);
  } else if (state === 'loaf') {
    const breath = tick(t, 1200) ? 1 : 0;
    cR(2, 2 - breath, 8, 3, pal.base);
    cR(3, 4 - breath, 6, 1, pal.white);
    if (isCheese) {
      cP(4, 2 - breath, pal.dark);
      cP(6, 2 - breath, pal.dark);
    }
    cR(7, 1 - breath, 4, 3, pal.base);
    cP(7, 0 - breath, pal.ear || pal.dark);
    cP(9, 0 - breath, pal.ear || pal.dark);
    cP(8, 2 - breath, pal.dark);
    cP(10, 2 - breath, pal.dark);
    cP(9, 3 - breath, pal.nose);

    const tw = tick(t, 350) ? 1 : 0;
    cP(1, 3, pal.dark);
    cP(0, 2 - tw, pal.base);
  } else if (state === 'groom') {
    const swipe = tick(t, 180, 2);
    cR(3, 1, 5, 4, pal.base);
    cR(4, 2, 3, 3, pal.white);
    cR(5, -2, 4, 3, pal.base);
    cP(6, -3, pal.ear || pal.dark);
    cP(8, -3, pal.ear || pal.dark);
    cP(7, -1, pal.eye);
    cP(8, 0, pal.nose);
    cP(8, -1 - swipe, pal.white);
    cP(7, 0 - swipe, pal.white);
    cP(5, 5, pal.white);
    cP(2, 4, pal.dark);
  } else if (state === 'stretch') {
    cR(2, 0, 5, 3, pal.base);
    cR(6, 2, 4, 2, pal.base);
    cP(7, 1, pal.ear || pal.dark);
    cP(9, 1, pal.ear || pal.dark);
    cP(8, 3, pal.eye);
    cP(9, 3, pal.nose);
    cP(9, 4, pal.white);
    cP(10, 4, pal.white);
    cP(1, -1, pal.dark);
    cP(2, -2, pal.base);
  } else {
    cR(2, 0, 7, 3, pal.base);
    cR(7, -1, 4, 3, pal.base);
    cP(8, -2, pal.ear || pal.dark);
    cP(10, -2, pal.ear || pal.dark);
    cP(9, 0, pal.eye);
    cP(10, 0, eyeR);
    cP(10, 1, pal.nose);
    cP(9, 3, pal.white);
    cP(10, 3, pal.white);
    cP(1, 3, pal.white);
    cP(0, 2, pal.base);
    cP(0, 0, pal.dark);
    cP(-1, -1, pal.base);
  }
}

function drawShimejiCompanionCat(ts, dt, PW, PH, sy, minimeX, minimeVx, minimeState, breedId) {
  const breed = CAT_BREEDS[breedId] || CAT_BREEDS.cheese;
  const pal = breed.palette;

  const catFloorY = sy + 24 - 7;
  const targetFollowX = minimeX - minimeVx * 17;

  if (minimeState === 'jump' && shimejiCatState !== 'jump') {
    shimejiCatState = 'jump';
    shimejiCatVy = -2.8;
    shimejiCatNextSwitch = ts + 1500;
  }

  if (shimejiCatState === 'jump' || shimejiCatState === 'pounce') {
    shimejiCatY += shimejiCatVy;
    shimejiCatVy += 0.28;
    if (shimejiCatY >= 0) {
      shimejiCatY = 0;
      shimejiCatVy = 0;
      shimejiCatState = 'follow';
      shimejiCatNextSwitch = ts + 2000;
    }
  } else if (minimeState === 'walk' || minimeState === 'walk_coffee') {
    const distToTarget = targetFollowX - shimejiCatX;
    if (Math.abs(distToTarget) > 3) {
      shimejiCatState = 'follow';
      shimejiCatVx = distToTarget > 0 ? 1 : -1;
      const catSpeed = 19.5;
      shimejiCatX += shimejiCatVx * catSpeed * dt;
    } else {
      shimejiCatVx = minimeVx;
    }
  } else {
    const distToMinime = minimeX - shimejiCatX;
    if (Math.abs(distToMinime) > 24) {
      shimejiCatState = 'follow';
      shimejiCatVx = distToMinime > 0 ? 1 : -1;
      shimejiCatX += shimejiCatVx * 18.0 * dt;
    } else if (shimejiCatState === 'curious') {
      shimejiCatX += shimejiCatVx * 10.0 * dt;
      if (ts > shimejiCatNextSwitch) {
        if (Math.random() < 0.5) {
          shimejiCatState = 'pounce';
          shimejiCatVy = -2.0;
        } else {
          shimejiCatState = 'follow';
        }
        shimejiCatNextSwitch = ts + 3000;
      }
    } else {
      if (shimejiCatState === 'follow') {
        const rnd = Math.random();
        if (rnd < 0.45) shimejiCatState = 'sit';
        else if (rnd < 0.80) shimejiCatState = 'loaf';
        else if (rnd < 0.90) shimejiCatState = 'groom';
        else shimejiCatState = 'stretch';
        shimejiCatNextSwitch = ts + 4000 + Math.random() * 3000;
      } else if (ts > shimejiCatNextSwitch) {
        if (Math.random() < 0.3) {
          shimejiCatState = 'curious';
          shimejiCatVx = Math.random() < 0.5 ? 1 : -1;
          shimejiCatNextSwitch = ts + 2500 + Math.random() * 1500;
        } else {
          shimejiCatState = Math.random() < 0.5 ? 'sit' : 'loaf';
          shimejiCatNextSwitch = ts + 4000 + Math.random() * 3000;
        }
      }
    }
  }

  shimejiCatX = Math.max(3, Math.min(PW - 16, shimejiCatX));
  const drawX = Math.round(shimejiCatX);
  const drawY = Math.round(catFloorY + shimejiCatY);

  drawShimejiCatPixels(drawX, drawY, pal, breedId, shimejiCatState, shimejiCatVx, ts);
}
let islandToastTimer = null;
let islandToastText = null;

function showIslandToast(text, icon = '🏝️', durationMs = 2500) {
  islandToastText = { text, icon, until: performance.now() + durationMs };
  if (islandToastTimer) clearTimeout(islandToastTimer);
  islandToastTimer = setTimeout(() => {
    islandToastText = null;
    renderPet();
  }, durationMs);
  renderPet();
}

function setPetDisplayMode(mode, fromHost = false) {
  closePetModeMenu();
  if (mode === 'shimeji' && appMode === 'office') return;

  petMode = mode;
  store.set('petMode', petMode);
  lastPetW = 0;

  const gt = $('genToast');
  if (gt) gt.classList.remove('show');
  if (genToastTimer) clearTimeout(genToastTimer);

  if (petMode === 'island') {
    if (WIDGET_WINDOW) send({ cmd: 'pet-backdrop', noBg: true });
    showIslandToast(T('초슬림 미니바 켜짐 · 모드 버튼으로 변경', 'Ultra-slim mini-bar active · mode button to change'), '🏝️');
  } else if (petMode === 'shimeji') {
    shimejiX = 24;
    shimejiVx = 1;
    shimejiState = 'walk';
    markQuest('shimeji_walk');
    if (WIDGET_WINDOW) send({ cmd: 'pet-backdrop', noBg: true });
    showToast(T('산책 모드 활성화!', 'Walk Mode Activated!'), '🐾');
  } else { // 'normal'
    if (WIDGET_WINDOW) send({ cmd: 'pet-backdrop', noBg: (appMode === 'office') ? false : petNoBgOn() });
    islandToastText = null;
    if (islandToastTimer) clearTimeout(islandToastTimer);
  }

  if (petIslandEl && petMode !== 'island') {
    petIslandEl.hidden = true;

  }
  petEl.classList.toggle('pet-island', petMode === 'island');
  petEl.classList.toggle('pet-shimeji', petMode === 'shimeji');

  if (!fromHost) {
    send({ cmd: 'pet-mode', mode: petMode });
  }
  renderPet();
}

function togglePetWalk() {
  setPetDisplayMode(petMode === 'shimeji' ? 'normal' : 'shimeji');
}

function togglePetIsland() {
  setPetDisplayMode(petMode === 'island' ? 'normal' : 'island');
}

function closePetModeMenu() {
  if (petModeMenuEl && !petModeMenuEl.hidden) {
    petModeMenuEl.hidden = true;
  }
}

function openPetModeMenu(anchorBtn, clientX, clientY) {
  if (WIDGET_WINDOW) {
    let rect;
    if (anchorBtn && typeof anchorBtn.getBoundingClientRect === 'function') {
      rect = anchorBtn.getBoundingClientRect();
    } else {
      const cx = clientX !== undefined ? clientX : 0;
      const cy = clientY !== undefined ? clientY : 0;
      rect = { left: cx, top: cy, right: cx + 24, bottom: cy + 24 };
    }
    send({
      cmd: 'pet-mode-menu',
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      island: petMode === 'island',
    });
    return;
  }

  if (!petModeMenuEl) {
    petModeMenuEl = elem('div', 'pet-mode-menu');
    petModeMenuEl.id = 'petModeMenu';
    document.body.append(petModeMenuEl);
  }
  petModeMenuEl.replaceChildren();

  const modes = [
    { id: 'normal', icon: '🪟', name: T('바탕화면 미니위젯', 'Desktop MiniWidget') },
    { id: 'island', icon: '🏝️', name: T('미니바 (초슬림)', 'Mini-bar (Ultra-slim)') },
    { id: 'shimeji', icon: '🐾', name: T('산책 모드', 'Walk Mode'), disabled: appMode === 'office' },
  ];

  for (const m of modes) {
    const btn = elem('button', 'mode-menu-item' + (m.id === petMode ? ' active' : ''));
    btn.type = 'button';
    if (m.disabled) {
      btn.disabled = true;
      btn.style.opacity = '0.4';
      btn.title = T('오피스 모드에서는 비활성화됨', 'Disabled in office mode');
    }
    const check = elem('span', 'm-check', m.id === petMode ? '✓' : '');
    const ic = elem('span', 'm-icon', m.icon);
    const tx = elem('span', 'm-txt', m.name);
    btn.append(check, ic, tx);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPetDisplayMode(m.id);
    });
    petModeMenuEl.append(btn);
  }

  petModeMenuEl.hidden = false;

  const menuW = 180;
  const menuH = 110;
  let left = 10, top = 10;
  if (clientX !== undefined && clientY !== undefined) {
    left = Math.min(clientX, window.innerWidth - menuW - 8);
    top = (clientY + menuH + 8 <= window.innerHeight) ? (clientY + 4) : Math.max(8, clientY - menuH - 4);
  } else if (anchorBtn) {
    const rect = anchorBtn.getBoundingClientRect();
    left = Math.min(Math.max(8, rect.right - menuW), window.innerWidth - menuW - 8);
    if (petMode === 'island' || rect.bottom + menuH + 8 > window.innerHeight) {
      top = Math.max(8, rect.top - menuH - 4);
    } else {
      top = rect.bottom + 4;
    }
  }
  petModeMenuEl.style.left = Math.max(4, Math.round(left)) + 'px';
  petModeMenuEl.style.top = Math.max(4, Math.round(top)) + 'px';
}

function togglePetModeMenu(anchorBtn, e) {
  if (WIDGET_WINDOW) {
    const cx = e ? e.clientX : undefined;
    const cy = e ? e.clientY : undefined;
    openPetModeMenu(anchorBtn, cx, cy);
    return;
  }
  if (petModeMenuEl && !petModeMenuEl.hidden) {
    closePetModeMenu();
  } else {
    const cx = e ? e.clientX : undefined;
    const cy = e ? e.clientY : undefined;
    openPetModeMenu(anchorBtn, cx, cy);
  }
}

function renderPetIsland(s) {
  if (!petEl) return;
  if (!petIslandEl) {
    petIslandEl = elem('div', 'island-wrap');
    petEl.append(petIslandEl);
  }
  petIslandEl.hidden = false;

  if (!islandDomBuilt) {
    islandAvatarEl = elem('span', 'island-avatar', '🏝️');
    islandInfoEl = elem('div', 'island-info');

    islandSelEl = elem('select', 'island-sel');
    islandSelEl.title = T('대표 직원 선택', 'Choose representative employee');
    islandSelEl.addEventListener('change', (e) => {
      e.stopPropagation();
      setPetSession(islandSelEl.value);
    });
    islandSelEl.addEventListener('mousedown', (e) => e.stopPropagation());
    islandSelEl.addEventListener('click', (e) => e.stopPropagation());

    islandDotEl = elem('span', 'island-dot');
    islandTextEl = elem('span', 'island-text');
    islandInfoEl.append(islandAvatarEl, islandSelEl, islandDotEl, islandTextEl);

    islandActionsEl = elem('div', 'island-actions');
    islandActionsEl.addEventListener('mousedown', (e) => e.stopPropagation());

    islandJumpBtn = elem('button', 'island-btn btn-jump', '⚡');
    islandJumpBtn.title = T('작업 창(VS Code · Claude 데스크톱 · 터미널)으로 점프', 'Jump to working window (VS Code · Claude Desktop · Terminal)');
    islandJumpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = resolvePetSession();
      if (cur) jumpToConsole(cur.id, cur);
    });
    islandJumpBtn.addEventListener('mousedown', (e) => e.stopPropagation());

    islandStopBtn = elem('button', 'island-btn btn-stop', '🛑');
    islandStopBtn.title = T('긴급 중단', 'Emergency Stop');
    islandStopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = resolvePetSession();
      if (cur) stopSession(cur.id);
    });
    islandStopBtn.addEventListener('mousedown', (e) => e.stopPropagation());

    islandPinBtn = elem('button', 'island-btn btn-pin', '📌');
    islandPinBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPetTopmost(!petTopmostOn());
    });
    islandPinBtn.addEventListener('mousedown', (e) => e.stopPropagation());

    islandModeBtn = elem('button', 'island-btn btn-pet-mode', '🔄');
    islandModeBtn.title = T('화면 모드 변경 (미니위젯 · 미니바 · 산책 모드)', 'Change View Mode (MiniWidget · Mini-bar · Walk Mode)');
    islandModeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePetModeMenu(islandModeBtn);
    });
    islandModeBtn.addEventListener('mousedown', (e) => e.stopPropagation());

    islandCloseBtn = elem('button', 'island-btn btn-close', '✕');
    islandCloseBtn.title = T('미니바 닫기', 'Close mini-bar');
    islandCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPet(false);
    });
    islandCloseBtn.addEventListener('mousedown', (e) => e.stopPropagation());

    islandActionsEl.append(islandJumpBtn, islandStopBtn, islandPinBtn, islandModeBtn, islandCloseBtn);
    petIslandEl.replaceChildren(islandInfoEl, islandActionsEl);

    petIslandEl.oncontextmenu = (e) => {
      if (e.target instanceof Element && e.target.closest('select, input, textarea, button')) return;
      e.preventDefault();
      e.stopPropagation();
      openPetModeMenu(islandModeBtn, e.clientX, e.clientY);
    };

    islandDomBuilt = true;
  }

  // Update State in-place without rebuilding DOM
  const isWait = !!s && !!actOf(s).wait;
  const isNotice = !!(islandToastText && performance.now() < islandToastText.until);

  if (isNotice) {
    setPixelContent(islandAvatarEl, islandToastText.icon || '🏝️');
    islandAvatarEl.hidden = false;
    islandDotEl.hidden = true;
    islandTextEl.className = 'island-text island-notice';
    islandTextEl.textContent = islandToastText.text;
    islandTextEl.title = islandToastText.text;
  } else {
    islandAvatarEl.hidden = true;
    islandDotEl.hidden = false;
    islandDotEl.className = 'island-dot' + (isWait ? ' waiting' : '');
    const statusText = s ? (s.text || T('대기 중', 'Standing by')) : T('직원 대기 중', 'Standing by');
    islandTextEl.className = 'island-text';
    islandTextEl.textContent = statusText;
    islandTextEl.title = statusText;
  }

  // Update Combobox options and value only when not focused by user
  if (document.activeElement !== islandSelEl) {
    const pref = petSessionPref();
    const autoLabel = s && !pref
      ? T(`🌟 자동 · ${displayName(s)}`, `🌟 Auto · ${displayName(s)}`)
      : T('🌟 자동 (최근 순)', '🌟 Auto (recent)');
    const opts = [new Option(autoLabel, '')];
    for (const item of (data.sessions || [])) {
      const listening = remoteOf(item.id)?.listen;
      opts.push(new Option(`${item.icon} ${displayName(item)}${listening ? ' · 📡' : ''}`, item.id));
    }
    const optsKey = opts.map((o) => o.value + ':' + o.text).join('|');
    if (islandSelEl._optsKey !== optsKey) {
      islandSelEl.replaceChildren(...opts);
      islandSelEl._optsKey = optsKey;
    }
    const targetVal = pref && data.sessions.some((x) => x.id === pref) ? pref : '';
    if (islandSelEl.value !== targetVal) {
      islandSelEl.value = targetVal;
    }
  }

  // Update button visibility and state
  islandJumpBtn.style.display = s ? 'inline-flex' : 'none';
  islandStopBtn.style.display = s ? 'inline-flex' : 'none';

  const isPinned = petTopmostOn();
  islandPinBtn.className = `island-btn btn-pin ${isPinned ? 'pinned' : ''}`;
  islandPinBtn.title = isPinned
    ? T('항상 위 고정됨 (클릭 시 고정 해제하여 다른 창 뒤에 숨김)', 'Always on top (click to unpin and allow hiding behind windows)')
    : T('항상 위 고정 해제됨 (클릭 시 항상 위로 고정)', 'Not on top (click to pin always on top)');
}

function drawShimejiPerson(x, y, L, vx, t, s, state) {
  // vx < 0 일 때 캐릭터 중심(x + 5)을 기준으로 좌우 반전하여 왼쪽을 바라보도록 렌더링
  const isLeft = vx < 0;
  if (isLeft) {
    g.save();
    g.translate(Math.round(2 * x + 10), 0);
    g.scale(-1, 1);
  }

  const isWalking = state === 'walk' || state === 'walk_coffee';
  const step = isWalking ? tick(t, 460, 4) : 0;
  const isSitting = state === 'sit';
  const isPetting = state === 'pet_cat';
  const isWaving = state === 'wave';
  const isThinking = state === 'think';
  const isHumming = state === 'hum';
  const isStretching = state === 'stretch';
  const isSipping = state === 'sip';
  const isCoffee = state === 'walk_coffee' || isSipping;

  // 1. 몸통 및 다리
  if (isSitting) {
    // 바닥 착석 자세: 엉덩이를 바닥에 대고 다리를 앞으로 모아 뻗은 자연스러운 포즈
    const torsoY = y + 11;
    R(x + 1, torsoY, 8, 7, L.shirt);
    R(x + 1, torsoY, 8, 1, shade(L.shirt, 1.18));
    R(x + 5, torsoY + 1, 1, 6, shade(L.shirt, 0.82));

    // 바닥에 닿는 엉덩이/골반 바지
    R(x + 1, y + 18, 7, 5, L.pants);
    P(x + 1, y + 22, shade(L.pants, 0.78));

    // 위로 세운 무릎 & 앞으로 뻗은 정강이/다리
    R(x + 6, y + 16, 4, 7, L.pants);
    P(x + 6, y + 17, shade(L.pants, 0.85));
    R(x + 8, y + 19, 5, 4, L.pants);
    R(x + 8, y + 19, 4, 1, shade(L.pants, 1.15));

    // 바닥에 단정하게 놓인 신발
    R(x + 12, y + 19, 4, 4, PAL.shoe);
    R(x + 12, y + 19, 4, 1, shade(PAL.shoe, 1.25));
    R(x + 12, y + 22, 4, 1, '#111827');
  } else if (isPetting) {
    // 고양이 쓰다듬기: 무릎을 굽혀 다정하게 쪼그려 앉은 자세
    const torsoY = y + 10;
    R(x + 1, torsoY, 8, 7, L.shirt);
    R(x + 1, torsoY, 8, 1, shade(L.shirt, 1.18));
    R(x + 5, torsoY + 1, 1, 6, shade(L.shirt, 0.82));

    // 굽힌 바지 & 무릎
    R(x + 1, y + 17, 5, 5, L.pants);
    R(x + 5, y + 18, 4, 4, L.pants);
    // 신발
    R(x + 1, y + 22, 4, 2, PAL.shoe);
    R(x + 6, y + 22, 4, 2, PAL.shoe);
  } else {
    // 서 있거나 걷는 다리
    if (isWalking) {
      // 4-단계 자연스러운 워크 사이클 (앞다리, 중립, 뒷다리, 중립)
      let leg1Off = 0, leg2Off = 0;
      if (step === 0) { leg1Off = -2; leg2Off = 1; }
      else if (step === 2) { leg1Off = 1; leg2Off = -2; }
      const leg1Y = y + 17 + leg1Off;
      const leg2Y = y + 17 + leg2Off;
      R(x + 1, leg1Y, 3, 6, L.pants);
      R(x + 6, leg2Y, 3, 6, L.pants);
      R(x + 1, leg1Y + 5, 4, 2, PAL.shoe);
      R(x + 6, leg2Y + 5, 4, 2, PAL.shoe);
    } else {
      // 서 있는 기본 다리 (idle, sip, stretch, jump, look, wave, think, hum)
      R(x + 1, y + 17, 3, 6, L.pants);
      R(x + 6, y + 17, 3, 6, L.pants);
      R(x + 1, y + 22, 4, 2, PAL.shoe);
      R(x + 6, y + 22, 4, 2, PAL.shoe);
    }

    // 직립 몸통
    const torsoY = y + 8;
    R(x + 1, torsoY, 9, 10, L.shirt);
    R(x + 1, torsoY, 9, 1, shade(L.shirt, 1.18));
    R(x + 6, torsoY + 1, 1, 9, shade(L.shirt, 0.82));
  }

  // 팔: 소매 + 손(책상에 앉은 모습과 같은 긴소매)
  const sleeve = shade(L.shirt, 0.9);
  const arm = (ax, ay, h) => { R(ax, ay, 2, h - 2, sleeve); R(ax, ay + h - 2, 2, 2, L.skin); };
  const mug = (mx, my) => { R(mx, my, 3, 4, '#f2f2f2'); R(mx, my, 3, 1, '#6b3e22'); R(mx + 3, my + 1, 1, 2, '#d5d5d5'); };

  // 2. 머리
  let headBob = 0;
  if (isWalking) headBob = (step % 2 === 0 ? 0 : 1);
  else if (isSitting) headBob = 3;
  else if (isPetting) headBob = 2;
  else if (isHumming) headBob = tick(t, 360, 2);
  const hx = x + 1, hy = y + headBob - 1;

  if (isStretching) {
    drawHead(hx, hy, L, 'idle', t, true, s);
  } else if (isSipping) {
    // 커피 홀짝: 눈 감고 흐뭇하게 (^ ^ 표정)
    drawHead(hx, hy, L, 'sleep', t, false, s);
    blush(hx, hy, L);
  } else if (isPetting) {
    // 고양이를 내려다보며 흐뭇한 눈웃음 (^ ^) & 발그레한 볼
    drawHead(hx + 1, hy, L, 'sleep', t, false, s);
    blush(hx + 1, hy, L);
  } else if (isHumming) {
    // 콧노래: 눈 감고 음악을 음미하는 편안한 표정
    drawHead(hx, hy, L, 'sleep', t, false, s);
    blush(hx, hy, L);
  } else if (isWaving) {
    // 손 흔들기: 밝은 눈망울과 방긋 미소 & 볼터치
    drawHead(hx, hy, L, 'idle', t, false, s);
    blush(hx, hy, L);
  } else if (isThinking) {
    // 생각하기: 살짝 고개를 갸웃
    drawHead(hx, hy - 1, L, 'idle', t, false, s);
  } else if (state === 'look') {
    // 둘러보기: 맑은 눈망울
    drawHead(hx, hy, L, 'idle', t, false, s);
  } else {
    drawHead(hx, hy, L, isWalking ? 'run' : 'idle', t, false, s);
  }

  // 4. 팔 및 소품 (커피 머그컵, 기지개, 쓰다듬기, 손흔들기, 생각하기, 콧노래 등)
  if (isPetting) {
    // 다정하게 손을 뻗어 고양이 머리 쓰다듬기 (부드러운 패팅 모션)
    arm(x - 1, y + 11, 5); // 뒷팔 무릎 지탱
    const stroke = tick(t, 320, 2); // 부드러운 패팅 모션
    R(x + 5, y + 12, 3, 2, sleeve); // 뻗은 앞팔
    R(x + 7, y + 13 + stroke, 4, 2, L.skin); // 고양이 머리를 쓰다듬는 손
    P(x + 10, y + 14 + stroke, shade(L.skin, 0.88));
  } else if (isWaving) {
    // 사용자에게 반갑게 손 흔들기
    arm(x - 1, y + 10, 5);
    const waveTick = tick(t, 240, 2);
    R(x + 8, y + 9, 3, 2, sleeve);
    R(x + 10, y + 4, 2, 6, sleeve);        // 얼굴 옆으로 든 팔
    R(x + 10 + waveTick, y + 1, 2, 3, L.skin);
  } else if (isThinking) {
    // 턱 괴고 궁리하기
    arm(x - 1, y + 10, 5);
    R(x + 5, y + 10, 2, 4, sleeve);
    R(x + 6, y + 8, 2, 2, L.skin);
    // 머리 위 떠오르는 전구 (아이디어 💡)
    const by = hy - 9 - tick(t, 500, 2);
    R(hx + 3, by, 3, 3, '#fde047');
    P(hx + 3, by, '#fff6b8');
    P(hx + 4, by + 3, '#9aa0ae');
  } else if (isHumming) {
    // 음악 리듬 타며 콧노래 (음표 🎵)
    const humArm = tick(t, 360, 2);
    arm(x - 1, y + 10 + humArm, 5);
    arm(x + 8, y + 10 - humArm, 5);
    const noteY = tick(t, 600, 3);
    R(hx + 10, hy - 4 - noteY, 1, 4, '#c4b5fd');   // 음표: 기둥·꼬리·머리
    P(hx + 11, hy - 3 - noteY, '#c4b5fd');
    R(hx + 9, hy - 1 - noteY, 2, 1, '#c4b5fd');
  } else if (isStretching) {
    // 양팔을 하늘 높이 번쩍!
    for (const ax of [x - 1, x + 9]) { R(ax, y + 2, 2, 8, sleeve); R(ax, y, 2, 2, L.skin); }
  } else if (isCoffee) {
    // 양손으로 가슴 앞에 따뜻한 머그컵 받쳐 들기
    R(x + 3, y + 11, 5, 2, sleeve);
    mug(x + 9, y + 9);
    R(x + 8, y + 11, 2, 2, L.skin);
    const steamY = tick(t, 450, 3);
    P(x + 10, y + 7 - steamY, 'rgba(255,255,255,0.75)');
    P(x + 11, y + 6 - steamY, 'rgba(255,255,255,0.5)');
    arm(x - 1, y + 10, 5);    // 뒷팔
  } else if (isSitting) {
    // 무릎 위에 얹은 손 & 바닥 옆 머그잔과 김
    R(x + 3, y + 13, 3, 2, sleeve);
    R(x + 6, y + 14, 2, 2, L.skin);
    mug(x - 4, y + 19);
    const steamY = tick(t, 450, 3);
    P(x - 3, y + 17 - steamY, 'rgba(255,255,255,0.7)');
  } else if (state === 'jump') {
    // 깡총 뛸 때 양팔 살짝 벌리기
    R(x - 1, y + 8, 2, 3, sleeve); R(x - 2, y + 6, 2, 2, L.skin);
    R(x + 9, y + 8, 2, 3, sleeve); R(x + 10, y + 6, 2, 2, L.skin);
  } else if (isWalking) {
    // 걸을 때 자연스러운 팔 스윙
    const armSwing = (step === 0 ? 2 : step === 2 ? -2 : 0);
    arm(x + 5 + armSwing, y + 10, 6);
  } else {
    // 서 있는 기본 자세
    arm(x - 1, y + 10, 6);
    arm(x + 8, y + 10, 6);
  }

  if (isLeft) {
    g.restore();
  }
}

// ───────────────────────────── 🤝 Feature 5: 회의실 테이블 & 브로드캐스트 & 야간 당직 ─────────────────────────────
function drawMeetingTable(x, y, t) {
  curFurnitureBoxes.push({ id: 'meeting_table', x, y, w: 46, h: 22, name: T('🤝 전략 회의 테이블', '🤝 Conference Table') });

  // 원목/스틸 회의 테이블 본체
  R(x, y + 5, 46, 13, '#1e293b');
  R(x + 2, y + 5, 42, 1, '#38bdf8');
  R(x + 2, y + 17, 42, 1, '#0f172a');
  // 테이블 다리
  R(x + 4, y + 18, 3, 4, '#334155');
  R(x + 39, y + 18, 3, 4, '#334155');

  // 오픈된 개발 노트북 화면 2대
  R(x + 8, y + 6, 8, 5, '#0284c7');
  R(x + 9, y + 7, 6, 3, tick(t, 400) ? '#38bdf8' : '#7dd3fc');

  R(x + 28, y + 6, 8, 5, '#7c3aed');
  R(x + 29, y + 7, 6, 3, tick(t, 500) ? '#c084fc' : '#e9d5ff');

  // 테이블 좌우 회의용 체어
  R(x + 4, y + 2, 5, 3, '#475569');
  R(x + 35, y + 2, 5, 3, '#475569');
}

// ───────────────────────────── 📢 여러 직원에게 한 번에 지시 ─────────────────────────────
let bcPicked = new Set();   // 고른 직원. 창을 열어 둔 사이 새로 온 직원은 저절로 고르지 않는다
let bcSent = null;          // 방금 보낸 것 { ids, prev: {직원: 보내기 전 지시 시각}, fail: {직원: 이유} } — 줄마다 결과를 보여 준다
let bcSig = '', bcBusy = false;

/** 이 직원에게 지금 보내면 언제 전달되나. ok 가 아니면 고를 수 없다. */
function bcWhen(s) {
  if (isVirtualSession(s)) return { ok: true, text: T('다음에 응답할 때 전달', 'On its next response') };
  if (REMOTE ? !remoteState?.installed : !DEMO && !claudeConnected()) return { ok: false, text: T('Claude Code 연결 필요', 'Claude Code not connected') };
  if (!canSay(s)) return { ok: false, text: T('PC를 쓰는 중이라 못 보내요', 'PC is in use') };
  if (remoteOf(s.id)?.listen) return { ok: true, text: T('바로 전달', 'Right away') };
  const a = actOf(s);
  return { ok: true, text: handsBusy(s) || a.wait ? T('일을 마치면 전달', 'After its current task') : T('다음 답을 마치면 전달', 'After its next answer') };
}

/** 보낸 뒤의 결과: PC 가 알려 준 실제 상태(said)만 쓴다. */
function bcResult(s) {
  const fail = bcSent.fail[s.id], said = remoteOf(s.id)?.said;
  if (fail) return { cls: 'bad', text: fail };
  if (!said || said.t === bcSent.prev[s.id]) return { cls: '', text: T('보내는 중…', 'Sending…') };
  if (said.state === 'delivered') return { cls: 'ok', text: T('✅ 전했어요', '✅ Delivered') };
  if (said.state === 'dropped') return { cls: 'bad', text: T('PC를 쓰는 중이라 못 전했어요', 'Not delivered: PC is in use') };
  return { cls: 'wait', text: '⏳ ' + bcWhen(s).text };
}

const bcList = () => (data.sessions || []).filter((s) => s.act !== 'away');

function openBroadcastModal() {
  if (!broadcastModalEl) return;
  broadcastModalEl.hidden = false;
  bcSent = null;
  bcSig = '';
  bcPicked = new Set(bcList().filter((s) => bcWhen(s).ok).map((s) => s.id));
  bcPromptInput.value = '';
  if (REMOTE) bcPromptInput.placeholder = T('고른 직원에게 똑같이 시킬 일', 'What should they all do?');
  bcStatusMsg.textContent = '';
  setTimeout(() => bcPromptInput.focus(), 60);
  renderBroadcast();
}

function closeBroadcastModal() {
  if (!broadcastModalEl || broadcastModalEl.hidden) return;
  broadcastModalEl.hidden = true;
  if (quickFor?.btn === $('bcQuick')) closeQuick();
}

function renderBroadcast() {
  if (!broadcastModalEl || broadcastModalEl.hidden) return;
  const rows = bcList().map((s) => {
    const when = bcWhen(s);
    if (!when.ok) bcPicked.delete(s.id);
    return { s, when, note: bcSent?.ids.includes(s.id) ? bcResult(s) : { cls: when.ok ? '' : 'bad', text: when.text } };
  });
  for (const id of bcPicked) if (!rows.some((x) => x.s.id === id)) bcPicked.delete(id);
  const teams = [...new Set(rows.filter((x) => x.when.ok).map((x) => x.s.team))];
  const n = bcPicked.size;
  bcSendBtn.textContent = n ? T(`📢 ${n}명에게 보내기`, `📢 Send to ${n}`) : T('📢 보내기', '📢 Send');
  bcSendBtn.disabled = !n || bcBusy;

  const sig = JSON.stringify([LANG, rows.map((x) => [x.s.id, displayName(x.s), teamLabel(x.s.team), x.s.icon, x.when.ok, x.note, bcPicked.has(x.s.id)])]);
  if (sig === bcSig) return;   // 그대로면 다시 그리지 않는다(누르는 중에 줄이 바뀌지 않게)
  bcSig = sig;

  const focus = bcSessionListEl.contains(document.activeElement) ? document.activeElement.value : '';
  const top = bcSessionListEl.scrollTop;
  const pickAll = (list, on) => { for (const x of list) if (x.when.ok) bcPicked[on ? 'add' : 'delete'](x.s.id); renderBroadcast(); };
  const chip = (text, list) => {
    const can = list.filter((x) => x.when.ok), on = can.length > 0 && can.every((x) => bcPicked.has(x.s.id));
    const b = elem('button', 'mini-chip' + (on ? ' on' : ''), text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => pickAll(list, !on));
    return b;
  };
  $('bcTools').replaceChildren(chip(T('모두', 'All'), rows), ...(teams.length > 1 ? teams.map((t) => chip(teamLabel(t), rows.filter((x) => x.s.team === t))) : []));
  bcSessionListEl.replaceChildren(...rows.map(({ s, when, note }) => {
    const item = elem('label', 'bc-session-item' + (when.ok ? '' : ' off')), chk = elem('input');
    chk.type = 'checkbox';
    chk.value = s.id;
    chk.checked = bcPicked.has(s.id);
    chk.disabled = !when.ok;
    chk.addEventListener('change', () => { bcPicked[chk.checked ? 'add' : 'delete'](s.id); renderBroadcast(); });
    item.append(chk, elem('span', '', s.icon), elem('span', 'bc-session-nm', displayName(s)), elem('span', 'bc-session-team', teamLabel(s.team)), elem('span', 'bc-session-st ' + note.cls, note.text));
    return item;
  }));
  if (!rows.length) bcSessionListEl.append(elem('div', 'dim', T('지금 출근한 직원이 없어요', 'No employees are in right now')));
  bcSessionListEl.scrollTop = top;
  if (focus) bcSessionListEl.querySelector(`input[value="${CSS.escape(focus)}"]`)?.focus();
}

function bcSay(text, bad = false) {
  bcStatusMsg.textContent = text;
  bcStatusMsg.classList.toggle('bad', bad);
}

async function sendBroadcast() {
  if (!bcPromptInput || bcBusy) return;
  const text = bcPromptInput.value.trim().slice(0, 1000);
  if (!text) { bcSay(T('무엇을 시킬지 적어 주세요', 'Type an instruction first'), true); bcPromptInput.focus(); return; }
  if (text.startsWith('/')) { bcSay(T('/로 시작하는 명령은 터미널에서만 쓸 수 있어요', 'Commands starting with / only work in the terminal'), true); return; }
  const ids = bcList().filter((s) => bcPicked.has(s.id) && bcWhen(s).ok).map((s) => s.id);
  if (!ids.length) { bcSay(T('보낼 직원을 골라 주세요', 'Pick at least one employee'), true); return; }
  bcSent = { ids, prev: Object.fromEntries(ids.map((id) => [id, remoteOf(id)?.said?.t])), fail: {} };
  bcSay('');
  if (DEMO) {
    remoteState = remoteState || { installed: true, away: false };
    remoteState.s = remoteState.s || {};
    for (const id of ids) {
      const cur = remoteState.s[id] = remoteState.s[id] || {};
      cur.said = { text, t: Date.now(), state: cur.listen ? 'delivered' : 'queued' };
    }
  } else if (!REMOTE) {
    send({ cmd: 'broadcast-say', sids: ids, text });
  } else {
    if (!remoteKey) { bcSent = null; return; }
    bcBusy = true;
    renderBroadcast();
    for (const id of ids) if (!await postInbox({ k: 'say', sid: id, text })) bcSent.fail[id] = lastPostError;
    bcBusy = false;
  }
  const failed = Object.keys(bcSent.fail).length, sent = ids.length - failed;
  if (sent) {
    playSfx('quest');
    markQuest('broadcast_lead');
    if (!failed) bcPromptInput.value = '';   // 못 보낸 직원이 있으면 쓴 글을 남긴다
  }
  bcSay(failed ? T(`${failed}명에게 못 보냈어요. 다시 보내 주세요`, `Couldn't send to ${failed}. Try again`) : T(`${sent}명에게 보냈어요`, `Sent to ${sent}`), failed > 0);
  if (failed) bcPicked = new Set(Object.keys(bcSent.fail));   // 다시 누르면 못 받은 직원에게만
  renderBroadcast();
}

/** PC 가 못 맡은 직원을 알려 준다(맡아 둔 지시가 꽉 참). */
function onBroadcastResult(m) {
  if (!bcSent) return;
  for (const id of m.full || []) bcSent.fail[id] = T('밀린 지시가 5개라 더 못 맡아요', 'Already holding 5 instructions');
  const failed = (m.full || []).length;
  if (failed) bcSay(T(`${failed}명은 밀린 지시가 많아 못 맡았어요`, `${failed} already have too many waiting`), true);
  renderBroadcast();
}

// 🌙 야간 당직 모달
let nightShiftActive = store.get('nightShiftActive', false);
let nightShiftStartTime = store.get('nightShiftStartTime', 0);
let nightShiftEndTime = store.get('nightShiftEndTime', 0);
let nightLog = null;      // { from, items, cut } — items: { sid, name, team, t, prompt, reply, fail }, 새것부터
let nightTimer = 0, nightAsked = '', nightBusy = false;   // 마지막으로 물어본 때의 직원 상태 · 답을 기다리는 중
const NIGHT_ROWS = 60;    // 화면에는 이만큼만, 복사에는 다 넣는다

/** 브리핑에 넣을 시간대. 당직을 켰으면 켠 때부터, 끈 지 12시간 안이면 그 당직, 아니면 어제(저녁이면 오늘) 저녁 6시부터. */
function nightRange() {
  const t = Date.now();
  if (nightShiftActive) return { kind: 'on', from: nightShiftStartTime, to: t };
  if (nightShiftEndTime > nightShiftStartTime && t - nightShiftEndTime < 12 * 3600e3) return { kind: 'past', from: nightShiftStartTime, to: nightShiftEndTime };
  const d = new Date(t);
  if (d.getHours() < 18) d.setDate(d.getDate() - 1);
  d.setHours(18, 0, 0, 0);
  return { kind: 'auto', from: d.getTime(), to: t };
}

function openNightShiftModal() {
  if (!nightShiftModalEl) return;
  nightShiftModalEl.hidden = false;
  loadNight();
  clearInterval(nightTimer);
  nightTimer = setInterval(() => (nightShiftModalEl.hidden ? clearInterval(nightTimer) : nightStamp() !== nightAsked ? loadNight() : renderNightShiftModal()), 20000);
}

function closeNightShiftModal() {
  if (nightShiftModalEl) nightShiftModalEl.hidden = true;
  clearInterval(nightTimer);
}

/** 끝난 일이 달라졌을 수 있는지 — 기록을 읽는 데 몇 초 걸리므로 그대로면 다시 묻지 않는다. */
const nightStamp = () => nightRange().from + (data.sessions || []).map((s) => s.id + (s.done || '') + (s.act === 'failed' ? s.since : '')).join();

/** 그 시간대에 끝난 일을 PC 에 물어본다. 휴대폰·견본은 기록 파일을 못 읽으니 직원마다 마지막 일만 안다. */
function loadNight() {
  const r = nightRange();
  if (nightLog?.from !== r.from) nightLog = null;
  if (host && !REMOTE && !DEMO) {
    if (!nightBusy || nightAsked.slice(0, 13) !== String(r.from)) {
      nightBusy = true;
      nightAsked = nightStamp();
      send({ cmd: 'night', from: r.from, to: r.to });
    }
  }
  else {
    const items = [];
    for (const s of data.sessions || []) {
      const t = s.done || (s.act === 'failed' ? s.since : 0);
      if (t >= r.from && t <= r.to) items.push({ sid: s.id, name: s.name, team: s.team, t, prompt: s.prompt, reply: s.done ? s.reply : null, fail: s.done ? null : s.text });
    }
    nightLog = { from: r.from, items: items.sort((a, b) => b.t - a.t), cut: false, lastOnly: true };
  }
  renderNightShiftModal();
}

function onNight(m) {
  if (m.from !== nightRange().from) return;   // 기다리는 사이 당직을 켜거나 끔
  nightBusy = false;
  if (!m.items) nightAsked = '';   // 못 읽었으면 다음에 다시 묻는다
  nightLog = { from: m.from, items: m.items || [], cut: !!m.cut, failed: !m.items };
  if (!nightShiftModalEl.hidden) renderNightShiftModal();
}

function toggleNightShift() {
  nightShiftActive = !nightShiftActive;
  store.set('nightShiftActive', nightShiftActive);
  if (nightShiftActive) {
    nightShiftStartTime = Date.now();
    store.set('nightShiftStartTime', nightShiftStartTime);
    markQuest('night_shift_guard');
    playSfx('quest');
    showToast(T('🌙 지금부터 끝나는 일을 모을게요', '🌙 Collecting finished work from now on'), '🌙');
  } else {
    nightShiftEndTime = Date.now();
    store.set('nightShiftEndTime', nightShiftEndTime);
    showToast(T('☀️ 당직을 마쳤어요. 아침 브리핑을 확인하세요', '☀️ Night shift over. Check the morning briefing'), '☀️');
  }
  loadNight();
}

const nightWho = (x) => { const s = (data.sessions || []).find((y) => y.id === x.sid); return s ? displayName(s) : x.name; };

/** "12/25 18:00" — 밤을 넘기므로 날짜도 적는다. */
function fmtNightTime(ms) {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtTime(ms).slice(0, 5)}`;
}

function renderNightShiftModal() {
  const r = nightRange();
  setPixelContent(nsToggleBtn, nightShiftActive ? T('🌙 당직 마치기', '🌙 End shift') : T('🌙 당직 켜기', '🌙 Start shift'));
  nsToggleBtn.classList.toggle('active', nightShiftActive);
  setPixelContent($('nsStatusIcon'), nightShiftActive ? '🌙' : '☀️');
  $('nsStatusTitle').textContent = nightShiftActive ? T(`당직 중 · ${fmtDur(r.to - r.from)}`, `On night shift · ${fmtDur(r.to - r.from)}`)
    : r.kind === 'past' ? T('지난 당직', 'Last night shift') : new Date(r.from).getDate() === new Date().getDate() ? T('오늘 저녁부터 지금까지', 'Since this evening') : T('어제 저녁부터 지금까지', 'Since yesterday evening');
  $('nsStatusDesc').textContent = `${fmtNightTime(r.from)} ~ ${nightShiftActive ? T('지금', 'now') : fmtNightTime(r.to)}`
    + (r.kind === 'auto' ? T(' · 당직을 켜면 켠 때부터 모아요', ' · Start a shift to count from that moment') : '');

  const items = nightLog?.items, waiting = (data.sessions || []).filter(isWaiting);
  const count = (id, v) => { $(id).textContent = v === undefined ? '–' : v; };
  count('nsStatDone', items && !nightLog.failed ? T(`${items.filter((x) => !x.fail).length}건`, items.filter((x) => !x.fail).length) : undefined);
  count('nsStatFail', items && !nightLog.failed ? T(`${items.filter((x) => x.fail).length}건`, items.filter((x) => x.fail).length) : undefined);
  count('nsStatWho', items && !nightLog.failed ? T(`${new Set(items.map((x) => x.sid)).size}명`, new Set(items.map((x) => x.sid)).size) : undefined);
  count('nsStatWait', T(`${waiting.length}명`, waiting.length));
  nsCopyBtn.disabled = !items?.length;

  const rows = [], note = (t) => rows.push(elem('p', 'ns-note', t));
  if (!nightLog) note(T('기록을 읽는 중…', 'Reading records…'));
  else if (nightLog.failed) note(T('기록을 읽지 못했어요. 잠시 뒤 다시 해 볼게요', "Couldn't read the records. Trying again shortly"));
  else if (!items.length) note(T('이 사이에 끝난 일이 없어요', 'Nothing was finished in this time'));
  for (const x of (items || []).slice(0, NIGHT_ROWS)) {
    const row = elem('div', `ib-row ${x.fail ? 'wait' : 'done'}`), head = elem('div', 'ib-head');
    head.append(elem('b', '', nightWho(x)), elem('span', 'dim', `${x.team} · ${fmtNightTime(x.t)}`));
    row.append(head);
    if (x.prompt) row.append(elem('p', 'ib-text dim', x.prompt));
    const said = x.fail ? `⚠️ ${x.fail}` : x.reply;
    if (said) row.append(elem('p', 'ib-text', plainMd(said)));
    if ((data.sessions || []).some((s) => s.id === x.sid)) {   // 사무실에 있는 직원이면 눌러서 대화방으로
      row.classList.add('open');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.title = T('대화방 열기', 'Open chat');
      const go = () => { closeNightShiftModal(); openChat(x.sid); };
      row.addEventListener('click', go);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    }
    rows.push(row);
  }
  if (items?.length > NIGHT_ROWS) note(T(`이 밖에 ${items.length - NIGHT_ROWS}건 더 있어요. 복사하면 모두 들어갑니다`, `${items.length - NIGHT_ROWS} more. Copy includes all of them`));
  if (nightLog?.cut) note(T('기록이 아주 길어 앞부분은 빠졌을 수 있어요', 'Records are very long, so the earliest part may be missing'));
  if (nightLog?.lastOnly && REMOTE) note(T('휴대폰에서는 직원마다 마지막 일만 보여요. 전체는 PC에서 볼 수 있어요', 'The phone shows only the last task of each employee. See everything on the PC'));

  // 20초마다 다시 읽는다 — 달라진 것이 없으면 그대로 둬야 보던 자리와 눌러 둔 줄이 풀리지 않는다
  const sig = JSON.stringify([LANG, nightLog, (items || []).map(nightWho)]);
  if (nsReportContent._sig === sig) return;
  nsReportContent._sig = sig;
  nsReportContent.replaceChildren(...rows);
}

function nightMarkdown() {
  const r = nightRange(), items = nightLog?.items || [], by = new Map();
  for (const x of [...items].reverse()) by.has(x.sid) ? by.get(x.sid).push(x) : by.set(x.sid, [x]);
  const out = [`### ${T('아침 브리핑', 'Morning briefing')} (${fmtNightTime(r.from)} ~ ${fmtNightTime(r.to)})`,
    T(`- 마친 일 ${items.filter((x) => !x.fail).length}건, 오류로 멈춤 ${items.filter((x) => x.fail).length}건`,
      `- Finished ${items.filter((x) => !x.fail).length}, stopped by an error ${items.filter((x) => x.fail).length}`)];
  for (const list of by.values()) {
    out.push('', `**${nightWho(list[0])}** (${list[0].team})`);
    for (const x of list) out.push(`- ${fmtNightTime(x.t)} ${x.prompt || ''}${x.fail ? ` → ⚠️ ${x.fail}` : x.reply ? ` → ${x.reply}` : ''}`);
  }
  return out.join('\n');
}

function copyNightShiftReport() {
  if (!nightLog?.items?.length) return;
  navigator.clipboard?.writeText(nightMarkdown())
    .then(() => showToast(T('📋 아침 브리핑을 복사했어요', '📋 Morning briefing copied'), '📋')).catch(() => {});
}

function makeDiffAccordion(diff) {
  const diffWrap = elem('details', 'diff-accordion');
  const diffSummary = elem('summary', 'diff-summary');

  const diffLines = diff.split('\n');
  let added = 0, removed = 0;
  for (const line of diffLines) {
    if (line.startsWith('+') && !line.startsWith('+++')) added++;
    else if (line.startsWith('-') && !line.startsWith('---')) removed++;
  }

  const titleSpan = elem('span', 'diff-title', T('📄 변경 코드 미리보기 (Diff)', '📄 Code Diff Preview'));
  const badge = elem('span', 'diff-badge');
  if (added > 0) badge.append(elem('span', 'diff-add', `+${added}`));
  if (removed > 0) badge.append(elem('span', 'diff-del', `-${removed}`));
  diffSummary.append(titleSpan, badge);

  const diffBox = elem('div', 'diff-box');
  for (const line of diffLines) {
    let cls = 'diff-line';
    if (line.startsWith('+++') || line.startsWith('---')) cls += ' diff-hdr';
    else if (line.startsWith('@@')) cls += ' diff-chunk';
    else if (line.startsWith('+')) cls += ' diff-add-line';
    else if (line.startsWith('-')) cls += ' diff-del-line';

    diffBox.append(elem('div', cls, line));
  }

  diffWrap.append(diffSummary, diffBox);
  return diffWrap;
}

function setupVoicePrompt(btnEl, targetInputEl) {
  if (!btnEl || !targetInputEl) return;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    btnEl.addEventListener('click', () => {
      showToast(T('이 브라우저/환경에서는 음성 인식을 지원하지 않습니다.', 'Voice recognition is not supported in this environment.'), '🎙️');
    });
    return;
  }

  let recognition = null;
  let isListening = false;

  const stopListening = () => {
    isListening = false;
    btnEl.classList.remove('recording');
    btnEl.textContent = '🎙️';
    btnEl.title = T('음성으로 지시하기 (Voice-to-Prompt)', 'Voice-to-Prompt');
  };

  btnEl.addEventListener('click', () => {
    if (isListening) {
      if (recognition) recognition.stop();
      return;
    }

    try {
      recognition = new SpeechRecognition();
      recognition.lang = LANG === 'en' ? 'en-US' : 'ko-KR';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        isListening = true;
        btnEl.classList.add('recording');
        btnEl.textContent = '🔴';
        btnEl.title = T('듣는 중... (말씀을 마치면 자동으로 입력됩니다)', 'Listening... (auto-fills when you stop speaking)');
        playRetroSound('send');
      };

      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        if (transcript) {
          targetInputEl.value = transcript;
          targetInputEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };

      recognition.onerror = (event) => {
        console.warn('SpeechRecognition error:', event.error);
        stopListening();
        if (event.error === 'not-allowed') {
          showToast(T('마이크 접근 권한이 허용되지 않았습니다.', 'Microphone access denied.'), '🎙️');
        }
      };

      recognition.onend = () => {
        stopListening();
      };

      recognition.start();
    } catch (err) {
      console.warn('SpeechRecognition start failed:', err);
      stopListening();
    }
  });
}

function makePetAsk(sid, a) {
  const isQuestion = a.kind === 'question' || (Array.isArray(a.options) && a.options.length > 0);
  const el = elem('div', 'pet-ask');
  el.dataset.sid = sid;
  const head = elem('div', '');
  head.append(
    elem('span', 'what', (isQuestion ? T('❓ 질문: ', '❓ Question: ') : T('✋ 승인 요청: ', '✋ Approve: ')) + a.text),
    elem('span', 'dim age')
  );
  el.append(head);
  if (a.detail) el.append(elem('div', isQuestion ? 'qtxt' : 'cmd', a.detail));
  if (a.diff) el.append(makeDiffAccordion(a.diff));

  const why = elem('input', 'field');
  why.type = 'text';
  why.maxLength = 1000;

  const btns = elem('div', 'btns');
  const term = elem('button', 'pet-btn', T('🖥️ 터미널에서', '🖥️ In terminal'));
  term.title = T('미니위젯에서 결정하지 않고 원래 터미널·VS Code 창으로 넘깁니다', 'Pass to the terminal or VS Code prompt');
  term.addEventListener('click', () => answerPetAsk(sid, a.id, null, '', isQuestion));

  if (isQuestion) {
    if (Array.isArray(a.options) && a.options.length > 0) {
      const opts = elem('div', 'opts');
      for (const opt of a.options) {
        const ob = elem('button', 'opt-btn', `👉 ${opt}`);
        ob.addEventListener('click', () => answerPetAsk(sid, a.id, true, opt, true));
        opts.append(ob);
      }
      el.append(opts);
    }
    why.placeholder = T('직접 답 입력 (Enter 전송)', 'Type a custom answer (Enter to send)');
    const sendAns = () => {
      const val = why.value.trim() || (Array.isArray(a.options) && a.options[0]) || '';
      if (val) answerPetAsk(sid, a.id, true, val, true);
    };
    why.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendAns(); } });
    const ok = elem('button', 'pet-btn ok', T('💬 답 보내기', '💬 Send answer'));
    ok.addEventListener('click', sendAns);
    btns.append(term, ok);
    el.append(why, btns);
    return el;
  }

  why.placeholder = T('거절 시 대신 시킬 일 (선택)', 'What to do instead if denied (optional)');
  const no = elem('button', 'pet-btn no', T('🚫 거절', '🚫 Deny'));
  const ok = elem('button', 'pet-btn ok', T('👍 승인', '👍 Approve'));
  no.addEventListener('click', () => answerPetAsk(sid, a.id, false, why.value, false));
  ok.addEventListener('click', () => answerPetAsk(sid, a.id, true, '', false));
  btns.append(term, no, ok);
  el.append(why, btns);
  return el;
}

function answerPetAsk(sid, id, allow, why, isQuestion = false) {
  petAnswered.set(id, Date.now());
  answered.set(id, Date.now());
  if (allow !== null) askSent.set(sid, Date.now());
  const text = (why || '').trim().slice(0, 1000);
  const doneMsg = allow === true
    ? (isQuestion && text ? T(`💬 "${text.slice(0, 22)}" 답을 보냈어요`, `💬 Answered "${text.slice(0, 22)}"`) : T('👍 승인을 보냈어요', '👍 Approval sent'))
    : allow === false ? T('🚫 거절을 보냈어요', '🚫 Denial sent')
    : T('🖥️ 터미널로 넘겼어요', '🖥️ Passed to terminal');
  if (DEMO) {
    const r = remoteState?.s?.[sid];
    if (r && Array.isArray(r.asks)) r.asks = r.asks.filter((x) => x.id !== id);
    if (isQuestion && allow === true && text && r) {
      r.said = { text, t: Date.now(), state: 'delivered' };
    }
    petNote = { sid, at: Date.now(), text: doneMsg };
    remoteNote = { sid, at: Date.now(), text: doneMsg };
    renderPet();
    if (selectedId) renderPanel();
    renderInbox();
    return;
  }
  send({ cmd: 'pet-decide', id, allow, text: allow === true && !isQuestion ? '' : text });
  if (allow === null) send({ cmd: 'focus-session', id: sid });
  petNote = { sid, at: Date.now(), text: doneMsg };
  remoteNote = { sid, at: Date.now(), text: doneMsg };
  renderPet();
  if (selectedId) renderPanel();
  renderInbox();
}

function wakeTerminal(sid, text) {
  if (sid) {
    send({ cmd: 'focus-session', id: sid });
    if (!WIDGET_WINDOW) selectSession(sid);
  }
  const toCopy = text || T('안녕', 'Hello');
  if (toCopy && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(toCopy).catch(() => {});
  }
}

function doWakeTerminal(sid) {
  if (!sid) return;
  const r = remoteOf(sid);
  const text = r && r.said ? r.said.text : '';
  const toCopy = text || T('안녕', 'Hello');
  wakeTerminal(sid, toCopy);
  markQuest('first_connect');
  const note = text
    ? T(`📋 작성하신 지시("${text.slice(0, 18)}") 자동 복사됨! 터미널에서 Ctrl+V 후 Enter를 누르세요`,
        `📋 Copied your instruction ("${text.slice(0, 18)}")! Press Ctrl+V then Enter in terminal`)
    : T(`📋 연결 약속어 '${toCopy}' 자동 복사됨! 터미널에서 Ctrl+V 후 Enter를 누르면 연결됩니다`,
        `📋 Copied handshake phrase '${toCopy}'! Press Ctrl+V then Enter in terminal to connect`);
  if (WIDGET_WINDOW) {
    petNote = { sid, at: Date.now(), text: note };
    renderPet();
  } else {
    remoteNote = { sid, at: Date.now(), text: note };
    renderPanel();
  }
}

function onWakeTerminal(sid) {
  if (!sid) return;
  const skip = store.get('skipConnectGuide', false);
  if (!skip) {
    openConnectGuide(sid);
    return;
  }
  doWakeTerminal(sid);
}

async function stopSession(sid) {
  if (!sid) return;
  if (DEMO) {
    const s = (data.sessions || []).find((x) => x.id === sid);
    if (s) {
      s.act = 'idle';
      s.icon = '☕';
      s.text = T('작업 중단됨 (대기)', 'Stopped (Idle)');
      s.reply = T('사용자에 의해 작업이 긴급 중단되었습니다.', 'Task was stopped by user.');
      renderPanel();
      if (petOn()) renderPet();
    }
    return;
  }
  if (REMOTE) {
    if (!remoteKey) return;
    const ok = await postInbox({ k: 'stop', sid });
    const msg = ok
      ? T('🛑 PC로 긴급 중단 신호를 보냈어요! 즉시 작업을 멈춥니다.', '🛑 Sent emergency stop to PC! Halting task immediately.')
      : lastPostError;
    remoteNote = { sid, at: Date.now(), text: msg };
    renderPanel();
    return;
  }
  send({ cmd: 'stop-session', id: sid });
}

let connectGuideSid = '';
const connectGuideEl = $('connectGuide');

function openConnectGuide(sid) {
  if (!connectGuideEl) return;
  connectGuideSid = sid || selectedId || resolvePetSession()?.id || '';
  connectGuideEl.hidden = false;
  const skip = store.get('skipConnectGuide', false);
  const chk = $('cgSkip');
  if (chk) chk.checked = !!skip;
  applyConnectGuideLang();
  if (WIDGET_WINDOW) syncPetHeight();
}

function closeConnectGuide() {
  if (!connectGuideEl) return;
  connectGuideEl.hidden = true;
  connectGuideSid = '';
  if (WIDGET_WINDOW) {
    if (petMode === 'island') syncPetHeight();
    else send({ cmd: 'pet-restore-height' });
  }
}

// ❓ 세션이 안 보여요 Q&A 모달 제어
const sessionFaqModalEl = $('sessionFaqModal');
const btnSessionFaqHead = $('btnSessionFaqHead');
const faqCloseBtn = $('faqClose');
const faqCloseBottomBtn = $('faqCloseBottom');
const faqOpenMcpGuideBtn = $('faqOpenMcpGuide');

function openSessionFaqModal() {
  if (!sessionFaqModalEl) return;
  sessionFaqModalEl.hidden = false;
  if (WIDGET_WINDOW) syncPetHeight();
}

function closeSessionFaqModal() {
  if (!sessionFaqModalEl) return;
  sessionFaqModalEl.hidden = true;
  if (WIDGET_WINDOW) {
    if (petMode === 'island') syncPetHeight();
    else send({ cmd: 'pet-restore-height' });
  }
}

if (btnSessionFaqHead) btnSessionFaqHead.addEventListener('click', openSessionFaqModal);
if (faqCloseBtn) faqCloseBtn.addEventListener('click', closeSessionFaqModal);
if (faqCloseBottomBtn) faqCloseBottomBtn.addEventListener('click', closeSessionFaqModal);
if (sessionFaqModalEl) {
  sessionFaqModalEl.addEventListener('click', (e) => {
    if (e.target === sessionFaqModalEl) closeSessionFaqModal();
  });
}
if (faqOpenMcpGuideBtn) {
  faqOpenMcpGuideBtn.addEventListener('click', () => {
    closeSessionFaqModal();
    send({ cmd: 'open-mcp-guide' });
  });
}

// ➕ 새 AI 직원 & MCP 수동 연동 모달 제어
let aiPlatforms = [];
let aiMcpSnippet = '';

const PRESET_AI_PLATFORMS = [
  { id: 'cursor', name: T('Cursor 에디터', 'Cursor editor'), type: 'mcp', icon: '⚡', description: T('Cursor AI 에디터 MCP 연동 (~/.cursor/mcp.json)', 'Connects the Cursor AI editor over MCP (~/.cursor/mcp.json)') },
  { id: 'windsurf', name: T('Windsurf 에디터', 'Windsurf editor'), type: 'mcp', icon: '🏄', description: T('Codeium Windsurf 에디터 MCP 연동', 'Connects the Codeium Windsurf editor over MCP') },
  { id: 'chatgpt', name: T('ChatGPT (데스크톱/웹)', 'ChatGPT (desktop/web)'), type: 'webhook', icon: '🟢', description: T('OpenAI ChatGPT 맞춤형 지침 및 웹훅 연동', 'Connects OpenAI ChatGPT with custom instructions and a webhook') },
  { id: 'gemini', name: T('Google Gemini (웹/API)', 'Google Gemini (web/API)'), type: 'webhook', icon: '✨', description: T('Google Gemini 웹 대화 및 REST API 웹훅 연동', 'Connects Google Gemini web chats and the REST API with a webhook') },
  { id: 'deepseek', name: T('DeepSeek / 로컬 LLM', 'DeepSeek / local LLM'), type: 'webhook', icon: '🐬', description: T('DeepSeek 및 Ollama 등 내 PC 로컬 LLM 연동', 'Connects DeepSeek, Ollama and other LLMs on your PC') },
  { id: 'antigravity', name: 'Google Antigravity (Gemini)', type: 'mcp', icon: '✨', description: T('Google Antigravity IDE Gemini 에이전트 MCP 연동', 'Connects the Gemini agent in Google Antigravity IDE over MCP') }
];

function getHiddenPlatformIds() {
  return new Set(store.get('hidden_ai_platforms', []));
}

function getAddedPlatformIds() {
  return new Set(store.get('added_ai_platforms', []));
}

function getCustomPlatforms() {
  return store.get('custom_ai_platforms', []);
}

function addPlatformToList(id) {
  const added = store.get('added_ai_platforms', []);
  if (!added.includes(id)) {
    added.push(id);
    store.set('added_ai_platforms', added);
  }
  let hidden = store.get('hidden_ai_platforms', []);
  if (hidden.includes(id)) {
    hidden = hidden.filter(x => x !== id);
    store.set('hidden_ai_platforms', hidden);
  }
}

function hidePlatform(id) {
  const hidden = store.get('hidden_ai_platforms', []);
  if (!hidden.includes(id)) {
    hidden.push(id);
    store.set('hidden_ai_platforms', hidden);
  }
  let added = store.get('added_ai_platforms', []);
  if (added.includes(id)) {
    added = added.filter(x => x !== id);
    store.set('added_ai_platforms', added);
  }
  // If it was configured MCP/webhook, unconfigure it
  send({ cmd: 'unconfigure-platform-mcp', id: id });
  updateAiPlatformsGrid();
  showToast(T('플랫폼을 목록에서 제거했습니다.', 'Platform removed from list.'), '🗑️', 2000);
}

function unhidePlatform(id) {
  addPlatformToList(id);
  updateAiPlatformsGrid();
}

function saveCustomPlatform(item) {
  const custom = getCustomPlatforms();
  const existingIdx = custom.findIndex(x => x.id === item.id);
  if (existingIdx >= 0) {
    custom[existingIdx] = { ...custom[existingIdx], ...item };
  } else {
    custom.push(item);
  }
  store.set('custom_ai_platforms', custom);
  updateAiPlatformsGrid();
  showToast(T(`'${item.name}' 플랫폼이 저장되었습니다.`, `'${item.name}' saved.`), '✅', 2500);
}

function deleteCustomPlatform(id) {
  let custom = getCustomPlatforms();
  const target = custom.find(x => x.id === id);
  custom = custom.filter(x => x.id !== id);
  store.set('custom_ai_platforms', custom);
  updateAiPlatformsGrid();
  showToast(T(`'${target?.name || id}' 플랫폼을 삭제했습니다.`, `'${target?.name || id}' deleted.`), '🗑️', 2000);
}

function getVisiblePlatforms() {
  const hidden = getHiddenPlatformIds();
  const added = getAddedPlatformIds();
  const custom = getCustomPlatforms().map(p => ({
    ...p,
    isCustom: true,
    isInstalled: true,
    isConfigured: p.isConfigured !== undefined ? !!p.isConfigured : (p.type !== 'mcp')
  }));

  // From scanned auto platforms: include if installed, configured, or explicitly added by user, and not hidden
  const autoList = (aiPlatforms || [])
    .filter(p => (p.isInstalled || p.isConfigured || added.has(p.id)) && !hidden.has(p.id))
    .map(p => ({ ...p, isCustom: false }));

  const autoIds = new Set(autoList.map(p => p.id));
  const customIds = new Set(custom.map(p => p.id));

  // Fallback for presets added before C# scan arrives or in browser preview mode
  for (const id of added) {
    if (!hidden.has(id) && !autoIds.has(id) && !customIds.has(id)) {
      const preset = PRESET_AI_PLATFORMS.find(x => x.id === id);
      if (preset) {
        autoList.push({
          ...preset,
          isInstalled: true,
          isConfigured: false,
          isCustom: false
        });
      }
    }
  }

  return [...autoList, ...custom].filter(p => p.id !== 'claude-desktop');
}

function updateAiPlatformsGrid() {
  if (typeof window._renderAiPlatformsGrid === 'function') {
    window._renderAiPlatformsGrid();
  }
  renderPresetGrid();
  if (typeof refreshSettings === 'function') {
    refreshSettings();
  }
}

let userTriggeredScan = false;

function onAiPlatforms(platforms, snippet, silent = false) {
  aiPlatforms = Array.isArray(platforms) ? platforms.map(p => ({
    id: p.id || p.Id,
    name: p.name || p.Name,
    type: p.type || p.Type,
    icon: p.icon || p.Icon,
    isInstalled: !!(p.isInstalled ?? p.IsInstalled),
    isConfigured: !!(p.isConfigured ?? p.IsConfigured),
    configPath: p.configPath || p.ConfigPath,
    description: p.description || p.Description,
    instructionsPrompt: p.instructionsPrompt || p.InstructionsPrompt,
    isCustom: !!p.isCustom
  })) : [];
  if (snippet) aiMcpSnippet = snippet;
  const snippetEl = $('mcpJsonSnippetCode');
  if (snippetEl && aiMcpSnippet) snippetEl.textContent = aiMcpSnippet;
  updateAiPlatformsGrid();

  if (userTriggeredScan) {
    userTriggeredScan = false;
    const visibleList = getVisiblePlatforms().filter(p => p.id !== 'claude-desktop');
    const detected = visibleList.filter(p => p.isInstalled || p.isConfigured);
    const unseated = detected.filter(p => {
      return !(data.sessions || []).some(s => {
        if (s.act === 'away') return false;
        const entry = (s.entry || '').toLowerCase();
        const team = (s.team || '').toLowerCase();
        const pId = p.id.toLowerCase();
        if (entry.includes(pId) || team.includes(pId)) return true;
        if (pId === 'antigravity' && (entry === 'antigravity' || entry === 'gemini')) return true;
        if (pId === 'gemini' && (entry === 'gemini' || entry === 'antigravity')) return true;
        return false;
      });
    });

    if (unseated.length > 0) {
      const count = unseated.length;
      const names = unseated.map(p => p.name).join(', ');
      const question = count === 1
        ? T(`${names} 1건을 찾았습니다.\r\n사무실 메인화면에 직원을 추가(출근)할까요?`,
            `Found 1 platform (${names}).\r\nAdd this employee to the office now?`)
        : T(`${count}건(${names})을 찾았습니다.\r\n사무실 메인화면에 직원을 추가(출근)할까요?`,
            `Found ${count} platforms (${names}).\r\nAdd these employees to the office now?`);

      if (confirm(question)) {
        for (const p of unseated) {
          addPlatformToList(p.id);
          const shortName = p.id === 'antigravity' ? 'Antigravity' : p.id === 'gemini' ? 'Gemini' : p.name.split(' ')[0];
          send({
            cmd: 'seat-ai',
            ai: p.id,
            name: shortName
          });
          if (!p.isConfigured) {
            send({ cmd: 'configure-platform-mcp', id: p.id, path: p.configPath || '' });
          }
        }

        if (pickMode === 'manual') {
          pickMode = 'recent';
          store.set('pickMode', 'recent');
        }
        if (maxShown < (data.sessions || []).length + unseated.length) {
          maxShown = Math.min(30, (data.sessions || []).length + unseated.length + 2);
          store.set('maxShown', maxShown);
        }
        if (waitOnly) {
          waitOnly = false;
          store.set('waitOnly', false);
        }

        if (SETTINGS_WINDOW) {
          send({ cmd: 'pet-open-office' });
        }
        setSettingsOpen(false);
        showToast(T(`${names} 직원이 메인 화면에 출근했습니다! 🎉`, `${names} employee(s) clocked in! 🎉`), '🎉', 3500);
        return;
      }
    } else if (detected.length > 0) {
      showToast(T(`검색된 AI 직원(${detected.map(p => p.name).join(', ')})이 이미 메인화면에 출근해 있습니다.`, `All detected AI employees are already clocked in.`), 'ℹ️', 3000);
      return;
    } else {
      showToast(T('새로 감지된 AI 플랫폼이 없습니다.', 'No new AI platforms detected.'), '🔍', 2500);
      return;
    }
  }

  // 연동 완료 또는 사용자가 추가한 AI 플랫폼이 메인화면 세션에 없으면 자동 출근 등록
  const addedIds = getAddedPlatformIds();
  const visibleList = getVisiblePlatforms().filter(p => p.id !== 'claude-desktop');
  const configuredOrAdded = visibleList.filter(p => p.isConfigured || addedIds.has(p.id));
  for (const p of configuredOrAdded) {
    const isAlreadySeated = (data.sessions || []).some(s => {
      if (s.act === 'away') return false;
      const entry = (s.entry || '').toLowerCase();
      const team = (s.team || '').toLowerCase();
      const pId = p.id.toLowerCase();
      if (entry.includes(pId) || team.includes(pId)) return true;
      if (pId === 'antigravity' && (entry === 'antigravity' || entry === 'gemini')) return true;
      if (pId === 'gemini' && (entry === 'gemini' || entry === 'antigravity')) return true;
      return false;
    });
    if (!isAlreadySeated) {
      const shortName = p.id === 'antigravity' ? 'Antigravity' : p.id === 'gemini' ? 'Gemini' : p.name.split(' ')[0];
      send({
        cmd: 'seat-ai',
        ai: p.id,
        name: shortName,
        silent: true
      });
    }
  }

  if (!silent) {
    const visibleCount = getVisiblePlatforms().length;
    showToast(T(`AI 플랫폼 검색 완료 (${visibleCount}개 연동 감지됨)`, `AI platforms scanned (${visibleCount} detected)`), '🔍', 2500);
  }
}

const addAiModalEl = $('addAiModal');
const addAiCloseBtn = $('addAiClose');
const addAiCloseBottomBtn = $('addAiCloseBottom');
const tabAddAiPresets = $('tabAddAiPresets');
const tabAddAiManual = $('tabAddAiManual');
const tabAddAiMcp = $('tabAddAiMcp');
const tabAddAiWebhook = $('tabAddAiWebhook');

const secAddAiPresets = $('secAddAiPresets');
const secAddAiManual = $('secAddAiManual');
const secAddAiMcp = $('secAddAiMcp');
const secAddAiWebhook = $('secAddAiWebhook');

const btnCopyMcpJson = $('btnCopyMcpJson');
const btnTestClockInGemini = $('btnTestClockInGemini');
const btnTestClockInGpt = $('btnTestClockInGpt');

// Custom AI Form Elements
const customAiEditId = $('customAiEditId');
const inputCustomAiName = $('inputCustomAiName');
const selectCustomAiIcon = $('selectCustomAiIcon');
const selectCustomAiType = $('selectCustomAiType');
const inputCustomAiPath = $('inputCustomAiPath');
const inputCustomAiDesc = $('inputCustomAiDesc');
const btnSaveCustomAi = $('btnSaveCustomAi');
const btnCancelCustomAi = $('btnCancelCustomAi');
const customAiStatus = $('customAiStatus');
const customAiFormDesc = $('customAiFormDesc');

function switchAddAiTab(tab) {
  if (tabAddAiPresets) tabAddAiPresets.classList.toggle('active', tab === 'presets');
  if (tabAddAiManual) tabAddAiManual.classList.toggle('active', tab === 'manual');
  if (tabAddAiMcp) tabAddAiMcp.classList.toggle('active', tab === 'mcp');
  if (tabAddAiWebhook) tabAddAiWebhook.classList.toggle('active', tab === 'webhook');

  if (secAddAiPresets) secAddAiPresets.hidden = (tab !== 'presets');
  if (secAddAiManual) secAddAiManual.hidden = (tab !== 'manual');
  if (secAddAiMcp) secAddAiMcp.hidden = (tab !== 'mcp');
  if (secAddAiWebhook) secAddAiWebhook.hidden = (tab !== 'webhook');

  if (tab === 'presets') renderPresetGrid();
}

function renderPresetGrid() {
  const container = $('aiPresetsGrid');
  if (!container) return;
  container.innerHTML = '';

  const visibleList = getVisiblePlatforms();
  const visibleIds = new Set(visibleList.map(p => p.id));

  for (const preset of PRESET_AI_PLATFORMS) {
    const card = elem('div', 'ai-preset-card');
    const left = elem('div', 'ai-preset-left');
    const icon = elem('span', 'ai-preset-icon', preset.icon);
    const info = elem('div', 'ai-preset-info');
    const name = elem('span', 'ai-preset-name', preset.name);
    const desc = elem('span', 'ai-preset-desc', preset.description);
    info.append(name, desc);
    left.append(icon, info);

    const isAlreadyAdded = visibleIds.has(preset.id);
    const btnAdd = elem('button', 'btn-preset-add' + (isAlreadyAdded ? ' btn-preset-added' : ''), isAlreadyAdded ? T('✓ 추가됨', '✓ Added') : T('+ 목록에 추가', '+ Add to List'));
    if (!isAlreadyAdded) {
      btnAdd.addEventListener('click', () => {
        addPlatformToList(preset.id);
        send({ cmd: 'configure-platform-mcp', id: preset.id, path: preset.configPath || '' });
        updateAiPlatformsGrid();
        showToast(T(`'${preset.name}'이(가) 연동 목록에 추가되었습니다.`, `'${preset.name}' added to list.`), '✅', 2500);
      });
    }
    card.append(left, btnAdd);
    container.append(card);
  }
}

function resetCustomAiForm() {
  if (customAiEditId) customAiEditId.value = '';
  if (inputCustomAiName) inputCustomAiName.value = '';
  if (selectCustomAiIcon) selectCustomAiIcon.value = '✨';
  if (selectCustomAiType) selectCustomAiType.value = 'webhook';
  if (inputCustomAiPath) inputCustomAiPath.value = '';
  if (inputCustomAiDesc) inputCustomAiDesc.value = '';
  if (btnCancelCustomAi) btnCancelCustomAi.hidden = true;
  if (customAiStatus) customAiStatus.textContent = '';
  if (customAiFormDesc) customAiFormDesc.textContent = T('나만의 AI 에이전트, 사내 AI 도구, 또는 커스텀 MCP/웹훅 직원을 등록하고 편집합니다:', 'Register or edit a custom AI employee:');
}

function openEditCustomAiModal(item) {
  openAddAiModal('manual');
  if (customAiEditId) customAiEditId.value = item.id;
  if (inputCustomAiName) inputCustomAiName.value = item.name || '';
  if (selectCustomAiIcon) selectCustomAiIcon.value = item.icon || '🤖';
  if (selectCustomAiType) selectCustomAiType.value = item.type || 'webhook';
  if (inputCustomAiPath) inputCustomAiPath.value = item.configPath || '';
  if (inputCustomAiDesc) inputCustomAiDesc.value = item.description || '';
  if (btnCancelCustomAi) btnCancelCustomAi.hidden = false;
  if (customAiFormDesc) customAiFormDesc.textContent = T(`'${item.name}' 플랫폼 정보 수정:`, `Edit platform '${item.name}':`);
}

function openAddAiModal(defaultTab = 'presets') {
  if (!addAiModalEl) return;
  if (defaultTab !== 'manual') resetCustomAiForm();
  switchAddAiTab(defaultTab);
  if (aiMcpSnippet) {
    const codeEl = $('mcpJsonSnippetCode');
    if (codeEl) codeEl.textContent = aiMcpSnippet;
  }
  addAiModalEl.hidden = false;
  if (WIDGET_WINDOW) syncPetHeight();
}

function closeAddAiModal() {
  if (!addAiModalEl) return;
  addAiModalEl.hidden = true;
  resetCustomAiForm();
  if (WIDGET_WINDOW) {
    if (petMode === 'island') syncPetHeight();
    else send({ cmd: 'pet-restore-height' });
  }
}

if (addAiCloseBtn) addAiCloseBtn.addEventListener('click', closeAddAiModal);
if (addAiCloseBottomBtn) addAiCloseBottomBtn.addEventListener('click', closeAddAiModal);
if (addAiModalEl) {
  addAiModalEl.addEventListener('click', (e) => {
    if (e.target === addAiModalEl) closeAddAiModal();
  });
}
if (tabAddAiPresets) tabAddAiPresets.addEventListener('click', () => switchAddAiTab('presets'));
if (tabAddAiManual) tabAddAiManual.addEventListener('click', () => switchAddAiTab('manual'));
if (tabAddAiMcp) tabAddAiMcp.addEventListener('click', () => switchAddAiTab('mcp'));
if (tabAddAiWebhook) tabAddAiWebhook.addEventListener('click', () => switchAddAiTab('webhook'));

if (btnCancelCustomAi) {
  btnCancelCustomAi.addEventListener('click', () => {
    resetCustomAiForm();
    switchAddAiTab('presets');
  });
}

if (btnSaveCustomAi) {
  btnSaveCustomAi.addEventListener('click', () => {
    const nameVal = inputCustomAiName?.value?.trim();
    if (!nameVal) {
      if (customAiStatus) {
        customAiStatus.style.color = '#f87171';
        customAiStatus.textContent = T('AI 플랫폼 이름을 입력해 주세요.', 'Please enter an AI name.');
      }
      return;
    }

    const editId = customAiEditId?.value?.trim();
    const id = editId || `custom-${Date.now()}`;
    const icon = selectCustomAiIcon?.value || '🤖';
    const type = selectCustomAiType?.value || 'webhook';
    const path = inputCustomAiPath?.value?.trim() || '';
    const desc = inputCustomAiDesc?.value?.trim() || T('커스텀 연동 AI 직원', 'Custom AI Employee');

    saveCustomPlatform({
      id,
      name: nameVal,
      icon,
      type,
      configPath: path,
      description: desc
    });

    if (type === 'mcp' && path) {
      send({ cmd: 'configure-platform-mcp', id, path });
    }

    closeAddAiModal();
  });
}

if (btnCopyMcpJson) {
  btnCopyMcpJson.addEventListener('click', async () => {
    const textToCopy = aiMcpSnippet || $('mcpJsonSnippetCode')?.textContent || '';
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      const original = btnCopyMcpJson.textContent;
      btnCopyMcpJson.textContent = T('✓ 복사 완료!', '✓ Copied!');
      setTimeout(() => { btnCopyMcpJson.textContent = original; }, 2000);
    } catch {
      showToast(T('클립보드 복사에 실패했습니다.', 'Failed to copy to clipboard.'), '⚠️', 2000);
    }
  });
}

if (btnTestClockInGemini) {
  btnTestClockInGemini.addEventListener('click', () => {
    send({ cmd: 'seat-ai', ai: 'gemini' });
  });
}

if (btnTestClockInGpt) {
  btnTestClockInGpt.addEventListener('click', () => {
    send({ cmd: 'seat-ai', ai: 'chatgpt' });
  });
}

// 📢 업데이트 뉴스 — 최신이 위. 버전을 올릴 때마다 docs/CHANGELOG.md 의 내용을 쉬운 말로 한 건 적는다.
// 지금 버전의 소식이 없으면 빌드가 멈추고(csproj), 날짜가 CHANGELOG 와 다르면 단위 시험이 실패한다.
const news = (ver, date, title, enTitle, items) =>
  ({ id: 'v' + ver, ver: 'v' + ver, date, title, enTitle, items: items.map((x) => x[0]), enItems: items.map((x) => x[1]) });
const UPDATE_NEWS = [
  news('2.0.01', '2026-12-25', '할 일이 없는데 뜨던 결재 대기를 고쳤어요', 'No More Empty Reviews', [
    ['다른 세션이 끝났다는 소식에 직원이 답만 한 것은 "결재 대기"로 세지 않아요', 'When an employee only replies to news from another session, it no longer shows as "To review"'],
    ['그 전에 물어본 것이나 확인하지 않은 일의 표시는 그대로 남아요', 'Earlier questions and unreviewed work keep their marks'],
  ]),
  news('2.0.00', '2026-12-25', '물어본 것에 한 번 눌러 답해요', 'Answer Questions with One Click', [
    ['"커밋할까요?"처럼 하나만 물었으면 "네, 그렇게 해 주세요"와 "아니요, 그대로 두세요" 단추가 나와요', 'A single yes-or-no question now comes with "Yes, please go ahead" and "No, leave it as it is" buttons'],
    ['직원이 고를 답을 적어 두었으면 그 답이 단추로 나와요. 결재함, 직원 상세, 대화방, 휴대폰에서 모두 돼요', 'If the employee listed choices, those become the buttons, in the inbox, details, chat room and on the phone'],
  ]),
  news('1.9.99', '2026-12-25', '물어본 것을 더 잘 알아들어요', 'Better at Spotting Questions', [
    ['"어느 쪽으로 할지 정해 주세요"처럼 물음표 없이 묻거나, 물은 뒤 고를 것을 늘어놓아도 알아채요', 'Notices questions without a question mark, and questions followed by a list of choices'],
    ['"무엇을 도와드릴까요?" 같은 인사말은 물어본 것으로 세지 않아요', 'Small talk like "Anything else?" no longer counts as a question'],
  ]),
  news('1.9.98', '2026-12-25', '같은 저장소는 한 팀으로 모여요', 'One Team per Repository', [
    ['같은 저장소의 다른 폴더에서 일하는 직원들이 한 팀에 모여 앉아요', 'Employees working in different folders of the same repository now sit together'],
    ['사이드 채팅을 열기만 했을 때 똑같은 직원이 하나 더 앉던 것을 고쳤어요', 'Opening a side chat without typing no longer seats a duplicate employee'],
  ]),
  news('1.9.97', '2026-12-25', '겹치던 알림과 상단 메뉴를 고쳤어요', 'Overlapping Alerts and Top Bar Fixed', [
    ['아래쪽 알림이 서로 겹치거나 음악 막대와 직원 상세를 가리지 않아요', 'Alerts no longer cover each other, the music bar or employee details'],
    ['창이 좁으면 상단 메뉴가 그림과 숫자로 짧아져 간판을 가리지 않아요', 'In narrow windows the top bar shortens to icons and numbers instead of covering the sign'],
  ]),
  news('1.9.96', '2026-12-25', '건네준 파일을 모아 보여 줘요', 'Files Handed to You', [
    ['직원이 건네준 파일을 직원 상세에서 볼 수 있어요. 그림은 작게 바로 보여요', 'See the files an employee handed to you, with small previews for pictures'],
    ['파일을 누르면 탐색기에서 짚어 줘요', 'Click a file to find it in Explorer'],
  ]),
  news('1.9.95', '2026-12-25', '놓친 질문을 알려 줘요', 'No More Missed Questions', [
    ['짧은 일이라도 물어보며 마쳤는데 3분 동안 답이 없으면 알려 드려요', 'Get a notification when a question goes unanswered for 3 minutes, even after a short task'],
    ['금방 답하거나 이미 확인한 질문은 알리지 않아요', 'No notification if you answer quickly or have already seen it'],
  ]),
  news('1.9.94', '2026-12-25', '답에 적힌 파일과 주소를 눌러요', 'Click Files and Links in Answers', [
    ['답에 적힌 파일을 누르면 탐색기에서 짚어 주고, 웹 주소는 브라우저로 열어요', 'Click a file to find it in Explorer, or a web address to open it in your browser'],
    ['PC에 정말 있는 파일만 밑줄이 생겨요', 'Only files that really exist on this PC are underlined'],
  ]),
  news('1.9.93', '2026-12-25', '답을 끝까지, 읽기 좋게', 'Full Answers, Easier to Read', [
    ['긴 답의 끝이 잘려 질문이나 남은 일이 안 보이던 것을 고쳤어요', 'Long answers are no longer cut off before the question or next steps at the end'],
    ['굵은 글씨, 목록, 표, 코드가 별표나 막대 기호 대신 제 모양으로 보여요', 'Bold text, lists, tables and code now show properly instead of raw symbols'],
  ]),
  news('1.9.92', '2026-12-25', '근무 일지에 남긴 커밋이 나와요', 'Your Work Log Now Lists Commits', [
    ['직원들이 일한 폴더에서 오늘, 어제, 최근 7일에 남긴 커밋을 저장소별로 모아 보여 줘요', 'See the commits made today, yesterday, or in the last 7 days, grouped by repository'],
    ['📋 일지 복사에도 커밋 제목이 들어가 업무 보고에 바로 쓸 수 있어요', 'Copy Markdown includes the commit titles, ready for your status report'],
    ['위쪽 표시줄이 물어보며 마친 직원을 결재 대기와 따로 세요', 'The top bar now counts employees who asked you something separately'],
  ]),
  news('1.9.91', '2026-12-25', '대화가 길어져도 그대로 두세요', 'Long Chats Take Care of Themselves', [
    ['Claude Code가 대화를 저절로 압축하는데도 "즉시 /compact 권장"이라고 재촉하던 것을 없앴어요', 'No more "/compact now" warnings: Claude Code compacts long chats by itself'],
    ['대화 길이 막대의 끝을 실제로 압축되는 자리에 맞췄어요', 'The chat length bar now ends where compaction really happens'],
    ['압축한 뒤에는 언제, 얼마나 줄었는지 직원 상세에 나와요', 'After compaction, the detail panel shows when it happened and how much was saved'],
    ['영어로 쓸 때 한글로 남아 있던 단추와 안내를 영어로 바꿨어요', 'Buttons and help that were still in Korean are now in English'],
  ]),
  news('1.9.90', '2026-12-25', '대시보드 창 정돈과 새 소개 페이지', 'Tidier Dashboard Windows, New Intro Page', [
    ['대시보드 모드에서 상단 메뉴가 열린 창의 오른쪽 위를 덮던 것을 고쳤어요', 'Fixed: in dashboard mode the top menu covered the upper right of open windows'],
    ['소개 페이지의 글과 그림을 지금 모습으로 바꿨어요', 'The intro page now shows the app as it is today'],
  ]),
  news('1.9.89', '2026-12-25', '오래 켜 두어도 가볍게', 'Stays Light All Day', [
    ['사무실 창을 오래 띄워 둘수록 앱이 조금씩 무거워지던 것을 고쳤어요', 'Fixed: the app slowly got heavier the longer the office window stayed open'],
    ['가만히 있을 때 화면을 그리는 데 드는 힘도 조금 줄었어요', 'Drawing the office while idle takes a little less effort too'],
  ]),
  news('1.9.88', '2026-12-25', '끝난 일을 놓치지 않고 알려요', 'No More Missed Finish Alerts', [
    ['오래 걸린 일인데 중간에 질문이 있었거나 앱을 다시 켰으면 끝나도 알림이 오지 않던 것을 고쳤어요',
     'Fixed: long tasks that had a question along the way, or an app restart, could finish without an alert'],
    ['알림의 시간이 화면의 "○분 걸림"과 같아졌어요. 금방 끝난 일에 잘못 오던 알림도 없앴어요', 'The time in the alert now matches the screen, and quick tasks no longer trigger it by mistake'],
  ]),
  news('1.9.87', '2026-12-25', '지시 하나에 얼마나 걸렸는지', 'How Long Each Instruction Takes', [
    ['직원 상세의 "마지막 지시" 옆에 일하는 중이면 "12분째", 마쳤으면 "12분 걸림"이 나와요',
     'Next to Last prompt you now see "12m so far" while working, and "took 12m" when finished'],
    ['결재함과 팀 현황판에서도 볼 수 있어요. 쉰 시간은 빼고 세요', 'Also in the inbox and on the team board. Time spent resting is not counted'],
  ]),
  news('1.9.86', '2026-12-25', '일하는 중에 보탠 말도 보여요', 'Messages Sent While Working Now Show', [
    ['직원이 일하는 중에 Claude Code 창에서 끼워 넣은 말이 대화방과 "마지막 지시"에 나와요',
     'What you type in Claude Code while an employee is working now appears in the chat room and under Last prompt'],
    ['대화 찾기에서도 찾을 수 있고, 지시 횟수에도 들어가요', 'You can also find it in chat search, and it counts as an instruction'],
  ]),
  news('1.9.85', '2026-12-25', '자주 치는 말을 알아서 기억해요', 'It Remembers What You Often Type', [
    ['한 달 동안 3번 이상 친 짧은 지시가 ⭐ 자주 쓰는 지시에 저절로 나와요. 누르면 칸에 들어가요',
     'Short instructions you typed 3 or more times this month appear under ⭐ on their own. Click to fill one in'],
    ['＋ 로 저장하면 한 번에 보낼 수 있고, ✕ 를 누르면 다시 나오지 않아요', 'Press ＋ to save it for one-click sending, or ✕ to never see it again'],
  ]),
  news('1.9.84', '2026-12-25', '직원이 물어본 것을 놓치지 않아요', 'Never Miss a Question', [
    ['"고칠까요?"처럼 물어보며 답을 마친 직원은 결재함 위쪽에 따로 모이고, 그 자리에서 바로 답할 수 있어요',
     'Staff who end an answer with a question are grouped near the top of the inbox, where you can answer right away'],
    ['말풍선과 알림에도 물어본 말이 그대로 나와요', 'The question itself shows in the speech bubble and in alerts'],
  ]),
  news('1.9.83', '2026-12-25', '정말 끝났을 때만 알려 줘요', 'Told Only When Work Is Really Done', [
    ['오래 걸리는 일을 뒤에서 돌려 놓고 답한 직원은 "마쳤어요" 대신 기다리는 중으로 나와요',
     'Staff who answered but still have work running in the background now show as waiting, not finished'],
    ['결재함과 알림은 뒤의 일까지 끝난 다음에 와요', 'The inbox and alerts wait until that work is finished, too'],
  ]),
  news('1.9.82', '2026-12-25', '안경 쓴 얼굴을 다시 그렸어요', 'Glasses, Redrawn', [
    ['눈이 커다랗게 보이던 하얀 렌즈를 없애고 둥근 테로 바꿨어요', 'The white lenses that made eyes look huge are gone, replaced with round frames'],
  ]),
  news('1.9.81', '2026-12-25', '직원이 고친 파일을 보여 줘요', 'See What Each Employee Changed', [
    ['직원 상세에 이번 지시에서 고친 파일과 더하고 뺀 줄 수가 나와요. 누르면 탐색기에서 그 파일을 짚어 줘요',
     'Employee details list the files changed for this instruction with line counts. Click one to find it in Explorer'],
    ['결재함에서도 무엇을 고쳤는지 한 줄로 보고 확인할 수 있어요', 'The inbox sums up the changed files in one line, too'],
  ]),
  news('1.9.80', '2026-12-25', '파견 직원의 시각이 정확해졌어요', 'Honest Times for External AI', [
    ['Gemini, DeepSeek 같은 파견 직원은 소식이 온 뒤부터 시각이 나와요. 그 전에는 "아직 소식 없음"이라고 알려 줘요',
     'External AI staff show a time only after real news arrives. Until then it says "No news yet"'],
    ['자리에 앉힐 때 하지 않은 일이나 답이 적히지 않아요', 'Taking a seat no longer adds work or answers that never happened'],
  ]),
  news('1.9.79', '2026-12-25', '코인은 0개부터 모아요', 'Coins Start at Zero', [
    ['새로 설치하면 코인 0개에서 시작해 일한 만큼 모아요. 이미 가진 코인은 그대로예요',
     'New installs start with 0 coins and earn them by working. Coins you already have stay'],
    ['설정을 초기화해도 모은 코인과 업적은 남아요', 'Resetting the settings keeps your coins and achievements'],
  ]),
  news('1.9.78', '2026-12-25', '직원이 세운 계획과 진행 단계가 보여요', "See Each Employee's Plan", [
    ['Claude 데스크톱 앱의 대화는 스스로 세운 할 일 목록이 책상 위 막대, 팀 현황판, 직원 상세에 실제 단계로 나와요',
     'For chats in the Claude desktop app, the to-do list Claude makes now shows on the desk bar, the team board and in details'],
    ['브라우저 확인이나 PC 화면 조작처럼 연결 도구로 하는 일도 말풍선에 알기 쉬운 말로 나와요',
     'Work done with connected tools, like checking in a browser, is now described in plain words'],
  ]),
  news('1.9.77', '2026-12-25', '여러 직원에게 한 번에 지시하기를 고쳤어요', 'Instructing Several Employees at Once', [
    ['고르지 않은 직원에게도 가던 지시가 이제 고른 직원에게만 가요. 팀별로 고를 수도 있어요',
     'Instructions now go only to the employees you picked, not to everyone. You can also pick by team'],
    ['직원마다 언제 전달되는지, 보낸 뒤에는 실제로 전해졌는지 보여 줘요. 휴대폰에서도 보낼 수 있어요',
     'Each row shows when it will be delivered and, after sending, whether it was. It works from your phone too'],
    ['쉬는 직원들이 하지 않은 일을 했다고 말하던 회의 대사와 꾸며 낸 숫자를 뺐어요',
     'Removed made-up meeting lines and numbers about work that never happened'],
  ]),
  news('1.9.76', '2026-12-25', '직원 얼굴과 동작을 자연스럽게 다듬었어요', 'Better-Looking Staff', [
    ['안대처럼 보이던 안경을 렌즈가 보이는 안경으로 다시 그렸고, 앞머리가 눈에 붙어 보이지 않아요',
     'Glasses that looked like an eye patch now have clear lenses, and bangs no longer run into the eyes'],
    ['눈앞의 파란 땀을 없앴어요. 대화 길이가 거의 차면 머리에 얼음주머니를 얹어요',
     'The blue drop in front of the eyes is gone. Staff whose chat is nearly full wear an ice bag instead'],
    ['손을 들거나 기지개를 켤 때 팔이 얼굴을 가리지 않고, 돌아다닐 때도 긴소매 옷을 입어요',
     'Raised arms no longer cover the face, and staff keep their long sleeves when they walk around'],
  ]),
  news('1.9.75', '2026-12-25', '상단 메뉴를 한 줄로 정돈했어요', 'A Tidier Top Bar', [
    ['크기가 제각각이던 상자 세 개를 막대 하나로 합치고, 안의 단추를 모두 같은 크기로 맞췄어요',
     'Three boxes of different sizes are now one bar, and every button inside is the same size'],
  ]),
  news('1.9.74', '2026-12-25', '벽의 화이트보드가 팀 현황판이 됐어요', 'The Wall Whiteboard Is Now a Team Board', [
    ['내 차례·일하는 중·쉬는 중 세 칸으로, 누가 무슨 일을 하는지 한눈에 봐요. 맡긴 일과 지금 하는 일, 진행 단계가 함께 보여요',
     'Three columns show whose turn it is, who is working and who is resting, with the job, the current step and progress'],
    ['할 일 목록을 쓰는 대화만 나와서 비어 있기 쉬웠던 것을, 모든 직원이 나오게 바꿨어요',
     'It used to show only chats with to-do lists and was often empty. Now every employee appears'],
    ['벽의 작은 그림도 실제 인원수대로 칸이 채워져요. 더보기(⋯) 메뉴나 단축키 K 로도 열려요',
     'The little board on the wall fills up with the real headcount. Open it from the ⋯ menu or press K'],
  ]),
  news('1.9.73', '2026-12-25', '출근과 오늘의 미션이 저절로 챙겨집니다', 'Attendance and Daily Quests Now Run Themselves', [
    ['연속 출근을 실제로 일을 시킨 날로 세요. 창을 열어 보지 않아도 되고, 주말은 쉬어도 이어져요',
     'Your streak counts the days you really gave work. No need to open a window, and weekends off do not break it'],
    ['오늘의 미션은 터미널에서 시킨 일, 고양이 쓰다듬기와 밥 주기, 커피와 자판기도 세요. 코인은 단추를 누르지 않아도 들어와요',
     'Daily quests count terminal instructions, petting and feeding the cat, coffee and vending. Coins arrive without a button'],
    ['작업 완료 코인을 승인을 기다릴 때가 아니라 정말 일을 마쳤을 때 줘요',
     'Task coins now come when the work is really finished, not while it waits for approval'],
    ['업적에 적힌 보상을 쓰이지 않던 EXP 대신 실제로 받는 코인으로 바꿨어요',
     'Achievements now show the coins you really get instead of EXP that did nothing'],
  ]),
  news('1.9.72', '2026-12-25', '직원 레벨과 업적이 사라지지 않습니다', 'Levels and Achievements Now Stay', [
    ['최근 일주일만 보던 레벨을 지금까지 함께한 일 전체로 계산해요. 며칠 쉬어도 내려가지 않아요',
     'Levels count all the work so far, not just the last week, so a few days off no longer lowers them'],
    ['한 번 달성한 업적은 그 직원이 사무실을 떠나도 남아요',
     'Achievements stay after the employee who earned them leaves the office'],
    ['"야근 요정"은 밤에 창만 열어도 달성되던 것을, 실제로 밤에 일을 시켰을 때로 바꿨어요',
     '"Night Owl" now needs real work at night, not just an open window'],
    ['근무 일지가 시스템 알림까지 지시로 세던 것을 고쳤어요. 지시 횟수는 줄고 일한 시간은 늘 수 있어요',
     'The work log no longer counts system notices as instructions. Instruction counts may drop and work time may rise'],
  ]),
  news('1.9.71', '2026-12-25', '근무 일지의 비용을 공식 가격으로 셉니다', 'Work Log Cost Uses Official Prices', [
    ['Opus 5.6, Fable 5.2 등 지금 모델의 가격으로 답변마다 계산해요. 예전 숫자와 달라질 수 있어요',
     'Each answer is priced with its own current model, such as Opus 5.6 or Fable 5.2. Numbers may differ from before'],
    ['가격을 모르는 외부 AI 직원은 Claude 가격으로 셈하지 않고 —로 보여 줘요',
     'External AI employees without a known price show — instead of a Claude price'],
    ['안 보이던 일한 시간 막대를 되살리고, 이름이 길면 비용이 잘리던 것을 고쳤어요',
     'The work time bars are visible again, and long names no longer cut off the cost'],
  ]),
  news('1.9.70', '2026-12-25', '업데이트 뉴스가 다시 이어집니다', 'Update News Is Back', [
    ['1.9.31에서 멈춰 있던 뉴스를 채웠어요. 앞으로는 새 버전마다 소식이 함께 나와요',
     'News had stopped at 1.9.31. It is filled in now, and every new version comes with its news'],
    ['지난 소식의 날짜를 실제로 나온 날짜로 바로잡았어요',
     'Past news now shows the actual release dates'],
  ]),
  news('1.9.69', '2026-12-25', '근무 일지의 시간·비용을 바르게 셉니다', 'Work Log Time and Cost Counted Correctly', [
    ['이어받거나 갈라져 나온 대화의 앞부분을 두 번 더하지 않아요. 갈라져 나온 직원은 레벨이 내려갈 수 있어요',
     'The copied first part of resumed or forked conversations is no longer counted twice. Forked employees may drop a level'],
    ['자정을 걸쳐 한 일의 시간도 빠지지 않아요',
     'Work that runs past midnight is counted too'],
  ]),
  news('1.9.68', '2026-12-25', '한 해를 실제로 세는 연말 결산', 'A Year in Review From Real Records', [
    ['일한 시간, 지시, 가장 바빴던 날, 달마다 일한 시간을 이 PC에 남은 기록으로 보여 줘요(메뉴 ⋯ → 연말 결산)',
     'Time worked, instructions, busiest day and month by month, counted from records on this PC (menu ⋯ → Year in Review)'],
    ['날마다 숫자만 적어 두기 때문에 Claude Code가 오래된 대화를 지워도 남아요',
     'Only daily numbers are kept, so they stay even after Claude Code deletes old conversations'],
  ]),
  news('1.9.67', '2026-12-25', '야간 당직의 아침 브리핑이 실제 기록을 읽습니다', 'Night Shift Briefing Reads Real Records', [
    ['밤사이 마친 일과 오류로 멈춘 일을 직원별 지시·답과 함께 보여 줘요. 줄을 누르면 대화방이 열려요',
     'See what finished or failed overnight for each employee, with the instruction and answer. Click a line to open the chat'],
    ['당직을 켜는 것을 잊었어도 어제 저녁 6시부터 끝난 일이 저절로 나와요',
     'Forgot to turn it on? Work finished since 6 PM yesterday still shows up'],
  ]),
  news('1.9.66', '2026-12-25', '야간 당직 창에서 실제와 다른 숫자를 뺐습니다', 'Inaccurate Night Shift Numbers Removed', [
    ['"야간 코인"과 "토큰 절감량"을 빼고, 가동 시간과 처리한 작업만 보여 줘요',
     '"Night coins" and "tokens saved" are gone. Only running time and finished tasks remain'],
  ]),
  news('1.9.65', '2026-12-25', '아침 브리핑에서 사실과 다른 두 줄을 뺐습니다', 'Two Untrue Briefing Lines Removed', [
    ['실제 결과와 상관없이 늘 적히던 시험 통과와 비밀키 점검 문구를 뺐어요',
     'Removed the test-pass and secret-check lines that appeared no matter what really happened'],
  ]),
  news('1.9.64', '2026-12-25', '화면을 픽셀 게임 창 모양으로 통일했습니다', 'Pixel Game Look Across the App', [
    ['모든 창·버튼·말풍선이 사무실 그림과 같은 각진 모양이 되고, 버튼은 누르면 들어가요',
     'Windows, buttons and bubbles are now square like the office art, and buttons press in'],
    ['창을 열면 음악 막대가 창을 덮지 않게 숨어요. 소리는 그대로 나와요',
     'The music bar hides while a window is open. The music keeps playing'],
  ]),
  news('1.9.63', '2026-12-25', '휴대폰에서도 예약 지시', 'Scheduled Instructions on the Phone', [
    ['휴대폰의 직원 상세와 대화방에서 ⏰로 예약을 걸고, 보고, 취소해요',
     'Set, view and cancel schedules with ⏰ from employee details and chat on your phone'],
    ['걸어 둔 예약은 PC로 돌아와도 정한 시각에 가요',
     'Schedules still go out on time after you return to the PC'],
  ]),
  news('1.9.62', '2026-12-25', '새 직원 부르기', 'Hire a New Employee', [
    ['메뉴 ⋯에서 폴더를 고르고 첫 지시를 쓰면 새 창에서 Claude Code가 열려요',
     'Pick a folder and write the first instruction from menu ⋯ to open Claude Code in a new window'],
    ['맡아 둔 지시는 앱을 껐다 켜도 원문 그대로 남아요',
     'Held instructions keep their original text after a restart'],
  ]),
  news('1.9.61', '2026-12-25', '끝난 세션에 보낸 지시가 사라지지 않습니다', 'Instructions to Closed Sessions No Longer Vanish', [
    ['창을 그냥 닫아 끝난 Claude에게 보낸 지시가 "보냈어요"라고 나온 뒤 사라지던 것을 고쳤어요',
     'Fixed instructions being lost after "sent" when the Claude window had simply been closed'],
  ]),
  news('1.9.60', '2026-12-25', '예약 지시', 'Scheduled Instructions', [
    ['⏰를 누르면 30분·1시간·3시간 뒤, 아침 9시, 또는 고른 시각에 지시를 보내요. 앱을 껐다 켜도 남아요',
     'Press ⏰ to send in 30 minutes, 1 hour, 3 hours, at 9 AM or at a time you pick. Schedules survive a restart'],
    ['쉬는 직원에게 누른 🛑가 나중 대화를 막던 것을 고쳤어요',
     'Fixed 🛑 on a resting employee blocking a later conversation'],
  ]),
  news('1.9.59', '2026-12-25', '모든 대화에서 찾기, 일 넘기기', 'Search All Conversations, Hand Over Work', [
    ['단축키 F로 사무실에 없는 지난 대화까지 지시와 답변에서 찾아요',
     'Press F to search instructions and answers, including past conversations not in the office'],
    ['한 직원이 하던 일을 다른 직원에게 넘겨 이어서 시켜요',
     'Hand one employee\'s work to another to continue'],
  ]),
  news('1.9.58', '2026-12-25', '결재함에서 바로 답하기, 자주 쓰는 지시', 'Answer From the Inbox, Saved Instructions', [
    ['직원을 열지 않고 결재함에서 승인·거절하고 질문에 답하고 다음 일을 시켜요',
     'Approve, decline, answer and give the next task right from the inbox'],
    ['⭐에 자주 쓰는 말을 12개까지 저장해 두고 골라서 보내요',
     'Save up to 12 phrases under ⭐ and send one with a click'],
  ]),
  news('1.9.57', '2026-12-25', '대화 용량 계산과 오류 표시를 바로잡았습니다', 'Context Usage and Error Display Fixed', [
    ['"뇌 용량 포화"가 여유가 있는데도 뜨던 것을 모델에 맞춰 계산해요',
     '"Brain full" no longer shows too early. It is now based on the model'],
    ['오류로 멈춘 직원은 빨간색으로 자리에 남고 결재함 맨 위에 나와요',
     'Employees stopped by an error stay at their desk in red and top the inbox'],
    ['승인·질문·오류를 10분 넘게 두면 다시 알려 줘요(설정에서 끌 수 있어요)',
     'Approvals, questions and errors left over 10 minutes remind you again (can be turned off)'],
  ]),
  news('1.9.56', '2026-12-25', '결재함, 대화방, 휴게실과 회의실', 'Inbox, Chat, Lounge and Meeting Room', [
    ['일을 마친 직원은 확인할 때까지 노란색 "결재 대기"가 되고, 결재함에 모여요',
     'Finished employees turn yellow until you check them, and gather in the inbox'],
    ['단축키 C로 직원과의 대화를 메신저처럼 보고 지시해요',
     'Press C to read and instruct an employee like a messenger'],
    ['쉬는 직원은 휴게실로, 인턴에게 일을 맡긴 직원은 회의실로 걸어가요. 책상 위 막대로 진행도 보여요',
     'Resting employees walk to the lounge and those with interns to the meeting room. A bar on the desk shows progress'],
  ]),
  news('1.9.55', '2026-12-25', '말풍선과 알림이 끊기던 것을 고쳤습니다', 'Missing Bubbles and Alerts Fixed', [
    ['직원이 둘 이상일 때 말풍선이 한꺼번에 사라지던 것을 고쳤어요',
     'Bubbles no longer all vanish when there are two or more employees'],
    ['세션이 많으면 승인 요청과 알림이 안 오던 것을 고쳤어요',
     'Approvals and alerts arrive again with many sessions open'],
  ]),
  news('1.9.54', '2026-12-04', '오피스 모드에서 미니위젯이 잘리던 것을 고쳤습니다', 'Cut-off MiniWidget in Office Mode Fixed', [
    ['산책 모드를 켠 채 오피스 모드로 바꾸면 산책을 끄고 미니위젯 크기로 되돌려요',
     'Switching to office mode while walking now turns walking off and restores the widget size'],
  ]),
  news('1.9.53', '2026-12-03', '보안 강화', 'Security Hardening', [
    ['다른 웹 페이지가 앱의 PC 안 연결에 접근하지 못하게 막아요',
     'Other web pages can no longer reach the app\'s local connection'],
    ['화면과 휴대폰에 나오는 글에서 비밀 키로 보이는 글자를 가려요',
     'Text that looks like a secret key is masked on screen and on the phone'],
  ]),
  news('1.9.52', '2026-12-01', '화면 글자의 줄바꿈을 정리했습니다', 'Cleaner Line Breaks', [
    ['낱말 중간에서 줄이 바뀌거나 글자가 잘리던 곳을 고치고 설정 창을 넓혔어요',
     'Fixed words breaking mid-line and cut-off text, and widened the settings window'],
  ]),
  news('1.9.51', '2026-12-01', '겹치던 화면을 고쳤습니다', 'Overlapping Parts Fixed', [
    ['비즈니스 모드의 머리와 상단 표시, 음악 막대와 직원 상세가 겹치지 않아요',
     'The business mode header and the music bar no longer cover other parts'],
  ]),
  news('1.9.50', '2026-12-01', '비상정지가 Claude를 느리게 하지 않습니다', 'Emergency Stop No Longer Slows Claude', [
    ['도구를 쓸 때마다 앱에 물어보던 방식을 바꿔 기다림을 없앴어요',
     'Removed the wait caused by asking the app on every tool use'],
    ['연결이 빠졌거나 옛것이면 앱을 켤 때 저절로 맞춰요',
     'Missing or old connections are fixed when the app starts'],
  ]),
  news('1.9.49', '2026-11-23', '휴대폰과 설정 창에서 음악이 나옵니다', 'Music Plays on the Phone and in Settings', [
    ['휴대폰과 PC 설정 창에서 내장 Lo-Fi와 YouTube 음악이 재생되지 않던 것을 고쳤어요',
     'Fixed built-in Lo-Fi and YouTube music not playing on the phone and in the settings window'],
  ]),
  news('1.9.48', '2026-11-20', 'YouTube 코딩 음악 10곡', '10 YouTube Coding Tracks', [
    ['고를 수 있는 YouTube 음악이 3곡에서 10곡으로 늘었어요',
     'YouTube choices grew from 3 to 10'],
  ]),
  news('1.9.47', '2026-11-19', '사무실 화면의 음악 막대', 'Music Bar in the Office', [
    ['설정을 열지 않고 화면 오른쪽 아래에서 재생·다음 곡·음소거를 해요. 접거나 설정에서 끌 수 있어요',
     'Play, skip and mute from the bottom right without opening settings. Fold it or turn it off in settings'],
  ]),
  news('1.9.46', '2026-11-19', '외부 AI 직원의 답과 지시가 섞이지 않습니다', 'External AI Replies Kept Apart', [
    ['한 외부 AI의 답이 다른 직원의 답까지 덮어쓰던 것을 고쳤어요',
     'One external AI\'s reply no longer overwrites the others'],
    ['설정 창에서 바꾼 것이 사무실과 위젯에 바로 나타나요',
     'Changes in the settings window show up in the office and widget right away'],
  ]),
  news('1.9.45', '2026-11-18', '외부 AI에게 보낸 지시가 Claude로 가지 않습니다', 'External AI Instructions No Longer Reach Claude', [
    ['받을 AI가 꺼져 있으면 다른 창에 넣지 않고, 작업창을 찾을 수 없다고 알려 줘요',
     'If the target AI is not running, nothing is typed elsewhere and you are told its window was not found'],
  ]),
  news('1.9.44', '2026-11-17', '사무실이 너무 작게 보이던 것을 고쳤습니다', 'Tiny Office Fixed', [
    ['보통 창 크기에서 사무실이 알맞은 크기로 보이고, 설정에서 바꾼 크기가 바로 적용돼요',
     'The office shows at a proper size in normal windows, and size changes apply right away'],
  ]),
  news('1.9.43', '2026-11-17', '외부 AI의 작업창으로 바로 갑니다', 'Go to the Right External AI Window', [
    ['DeepSeek 등 외부 AI 직원에서 작업창으로 이동하면 Claude가 열리던 것을 고쳤어요',
     'Fixed Claude opening when jumping to the window of DeepSeek and other external AIs'],
  ]),
  news('1.9.42', '2026-11-17', '미니위젯 크기를 바꿀 때 흔들리지 않습니다', 'No More Shaking When Resizing the MiniWidget', [
    ['크기를 바꾸면 창이 떨리고 그림이 지나치게 커지던 것을 고쳤어요',
     'Fixed the window shaking and the art growing too large when changing size'],
  ]),
  news('1.9.41', '2026-11-17', '미니위젯이 빈 화면에서 멈추던 것을 고쳤습니다', 'MiniWidget Stuck on Empty Screen Fixed', [
    ['직원이 있는데도 "아직 출근한 직원이 없다"고 나오던 것을 고쳤어요',
     'Fixed the widget saying nobody is at work when somebody was'],
  ]),
  news('1.9.40', '2026-11-17', '미니위젯 높이 자동 조절', 'MiniWidget Height Adjusts Itself', [
    ['질문이나 승인 카드가 나오면 위로 늘어났다가 끝나면 원래 높이로 돌아와요(설정에서 끌 수 있어요)',
     'It grows upward for question and approval cards, then returns to its height (can be turned off)'],
  ]),
  news('1.9.39', '2026-11-17', '터미널에서 답한 질문이 저절로 정리됩니다', 'Questions Answered in the Terminal Clear Themselves', [
    ['터미널이나 VS Code에서 직접 답하거나 승인하면 위젯과 휴대폰의 카드도 없어져요',
     'Cards on the widget and phone go away when you answer or approve in the terminal or VS Code'],
  ]),
  news('1.9.38', '2026-11-17', '외부 AI 직원의 "파견" 배지', '"Dispatched" Badge for External AI', [
    ['Claude가 아닌 직원은 책상 오른쪽 아래에 "파견"이라고 나와요',
     'Employees other than Claude have a badge at the bottom right of the desk'],
  ]),
  news('1.9.37', '2026-11-16', 'Antigravity가 하는 일이 바로 보입니다', 'See What Antigravity Is Doing', [
    ['Google Antigravity의 명령 실행, 코드 작성, 파일 읽기, 웹 검색을 직원의 상태로 보여 줘요',
     'Google Antigravity\'s commands, coding, file reading and web searches show as employee status'],
    ['일하는 중에도 자는 것으로 나오던 것을 고쳤어요',
     'Fixed it showing as asleep while working'],
  ]),
  news('1.9.36', '2026-11-16', '휴대폰에서 외부 AI로 보낸 지시가 취소되지 않습니다', 'Phone Instructions to External AI Are Not Cancelled', [
    ['PC로 돌아와도 기다리던 지시가 없어지지 않아요',
     'Waiting instructions stay when you return to the PC'],
  ]),
  news('1.9.35', '2026-11-16', '미니위젯의 "전환" 버튼이 가려지지 않습니다', 'MiniWidget Switch Button No Longer Covered', [
    ['배경을 숨기거나 접었을 때 위쪽 도구 막대가 버튼을 덮던 것을 고쳤어요',
     'Fixed the toolbar covering the button with the background hidden or the widget folded'],
  ]),
  news('1.9.34', '2026-11-16', '외부 AI 창에 지시를 더 정확히 넣습니다', 'More Accurate Typing Into External AI Windows', [
    ['Antigravity와 ChatGPT에서 메뉴나 주소창에 글이 들어가던 것을 막았어요',
     'Text no longer lands in the menu or address bar in Antigravity and ChatGPT'],
  ]),
  news('1.9.33', '2026-11-16', '휴대폰 지시의 진행 상태를 바르게 보여 줍니다', 'Correct Progress for Phone Instructions', [
    ['PC가 실제로 받기 전에 "전달 완료"로 나오던 것을 고쳤어요',
     'Fixed "delivered" showing before the PC actually received it'],
    ['최소화한 외부 AI 창에도 지시가 들어가요',
     'Instructions reach minimized external AI windows too'],
  ]),
  news('1.9.32', '2026-11-16', '휴대폰의 "PC가 받는 중"이 오래 남지 않습니다', '"PC Is Receiving" No Longer Lingers', [
    ['PC가 지시를 받았는데도 안내가 30초 동안 그대로이던 것을 고쳤어요',
     'Fixed the message staying for 30 seconds after the PC had received the instruction'],
  ]),
  {
    id: 'v1.9.31',
    ver: 'v1.9.31',
    date: '2026-11-16',
    title: '모바일 원격 지시 외부 AI 직접 전달 & 고속 인메모리 MCP 디스패치',
    enTitle: 'Mobile Remote Instruction Direct Delivery to External AI & In-Memory MCP Dispatch',
    items: [
      '📱 모바일 원격에서 Antigravity, Cursor 등 외부 AI 세션으로 보낸 지시를 PC 작업창에 즉시 자동 포커스 및 직접 입력(Ctrl+V/Enter)',
      '⚡ HookServer 로컬 HTTP MCP 처리 시 루프백 소켓 호출 제거 및 100% 인메모리 고속 디스패치 연동',
      '💬 외부 AI 세션 선택 시 모바일 화면에서 지시 입력창 상시 활성화 및 비상정지 버튼 오표시 해결'
    ],
    enItems: [
      '📱 Direct auto-focus and keystroke delivery (Ctrl+V/Enter) for mobile remote instructions to external AI windows',
      '⚡ Zero-socket 100% in-memory dispatch for HookServer local HTTP MCP protocol',
      '💬 Always-active instruction input box for external AI on mobile and fixed emergency stop display'
    ]
  },
  {
    id: 'v1.9.30',
    ver: 'v1.9.30',
    date: '2026-11-16',
    title: '트레이 종료 시 프로세스 완전 종료 & MCP 보조 프로세스 누수 방지',
    enTitle: 'Clean Process Exit & MCP Daemon Leak Prevention',
    items: [
      '🛑 작업 트레이 [끝내기] 시 메인 GUI 및 보조 프로세스 즉시 완전 종료 (Environment.Exit & 프로세스 트리 강제 정리)',
      '🛡️ 메인 오피스 미실행 시 Claude 데스크톱의 MCP 보조 프로세스(--mcp) 자동 유휴 방지 및 5초 내 자동 종료',
      '⚙️ 앱 시작 시 Claude Desktop config 불필요한 자동 등록 제거 (설정 창 명시적 연동 방식으로 전환)'
    ],
    enItems: [
      '🛑 Guaranteed full process exit on tray Quit (Environment.Exit & process tree kill)',
      '🛡️ Auto-terminate orphaned MCP helper processes (--mcp) when main office is not running',
      '⚙️ Removed unwanted silent auto-registration into Claude Desktop config on startup'
    ]
  },
  {
    id: 'v1.9.29',
    ver: 'v1.9.29',
    date: '2026-11-16',
    title: '멀티 AI 연동(Google Antigravity·Cursor·Windsurf·ChatGPT) & 직접 창 전달 & 경량 MCP HTTP 지원',
    enTitle: 'Multi-AI Integration (Google Antigravity, Cursor, ChatGPT) & Direct Window Delivery',
    items: [
      '⚡ Google Antigravity, Cursor, Windsurf, ChatGPT Desktop 등 멀티 AI 플랫폼 자동 검색 및 연동',
      '💬 가상 사무실에서 외부 AI 창으로 원클릭 창 전환 및 메시지/지시 직접 전달 (Ctrl+V 자동 입력)',
      '🌐 프로세스 누수 없는 로컬 HTTP 스트리밍 MCP 서버(/mcp) 및 지시 큐(/mcp/say) 탑재',
      '🚀 앱 시작 시 등록된 AI 플랫폼 자동 출근 및 상태 동기화'
    ],
    enItems: [
      '⚡ Multi-AI platform support: Google Antigravity, Cursor, Windsurf, and ChatGPT Desktop',
      '💬 Direct message/instruction delivery from virtual office to external AI windows (auto Ctrl+V)',
      '🌐 Leak-free lightweight HTTP streaming MCP server (/mcp) and instruction queue (/mcp/say)',
      '🚀 Auto clock-in on launch for configured AI platforms and live status sync'
    ]
  },
  {
    id: 'v1.9.28',
    ver: 'v1.9.28',
    date: '2026-11-14',
    title: '세션 문제 해결 가이드 & 전용 Q&A 모달 탑재',
    enTitle: 'Session Troubleshooting Guide & Dedicated Q&A Modal',
    items: [
      '❓ Claude 데스크톱/Code 세션이 안 보일 때의 원인별 점검 및 자동 해결 가이드 모달 제공',
      '📋 MCP 연동 지침 원클릭 복사 및 실시간 프롬프트 검증 강화'
    ],
    enItems: [
      '❓ Q&A modal for troubleshooting missing Claude Desktop / Code sessions',
      '📋 One-click copy for MCP integration instructions & prompt validation'
    ]
  },
  {
    id: 'v1.9.27',
    ver: 'v1.9.27',
    date: '2026-11-13',
    title: 'Claude 데스크톱 MCP 실시간 양방향 연동 & 가이드 창 지원',
    enTitle: 'Claude Desktop MCP Real-time Integration & Guide Window',
    items: [
      '🖥️ Claude 데스크톱(MCP) 연동으로 데스크톱 앱에서 작업 중인 대화가 오피스에 실시간 출근',
      '🌐 원클릭 설치 및 브라우저 호환성 향상'
    ],
    enItems: [
      '🖥️ Real-time office attendance for Claude Desktop conversations via MCP',
      '🌐 One-click installer and browser compatibility improvements'
    ]
  },
  {
    id: 'v1.9.25',
    ver: 'v1.9.25',
    date: '2026-11-13',
    title: '일일 활성 사용자(DAU) 익명 집계 & 모바일 하트비트 연동',
    enTitle: 'Anonymous Daily Active Users (DAU) & Mobile Heartbeat',
    items: [
      '📊 안전한 익명 식별자 기반 일일 활성 사용자(DAU) 통계 연동',
      '📱 모바일 웹 리모트 하트비트 실시간 안정성 개선'
    ],
    enItems: [
      '📊 Safe anonymous identifier-based Daily Active User (DAU) metric',
      '📱 Mobile web remote heartbeat real-time stability improvements'
    ]
  },
  {
    id: 'v1.9.24',
    ver: 'v1.9.24',
    date: '2026-11-13',
    title: '레트로 CRT 스캔라인 효과 복원 & 모바일 소개 페이지 최적화',
    enTitle: 'Retro CRT Scanline Effect & Mobile Intro Page Optimization',
    items: [
      '📺 향수를 자극하는 레트로 브라운관(CRT) 스캔라인 및 픽셀 블룸 효과 탑재',
      '📱 모바일 환경 반응형 뷰포트 배율 최적화'
    ],
    enItems: [
      '📺 Retro CRT scanlines and pixel bloom effect toggles',
      '📱 Mobile responsive viewport scale optimization'
    ]
  },
  {
    id: 'v1.9.21',
    ver: 'v1.9.21',
    date: '2026-11-13',
    title: '산책 모드 신규 자율 모션 3종(손흔들기·궁리하기·콧노래) 추가',
    enTitle: 'Walk Mode 3 New Autonomous Motions (Wave, Think, Hum)',
    items: [
      '🚶 바탕화면을 자유롭게 돌아다니는 산책 모드 이동 경로 및 속도 최적화',
      '👋 작업 중 반갑게 손 흔들기, 깊은 생각에 잠겨 궁리하기, 기분 좋게 콧노래 부르기 모션 추가'
    ],
    enItems: [
      '🚶 Pathfinding and movement speed tuning for desktop Walk Mode',
      '👋 Added waving hand, deep thinking, and humming melody motions'
    ]
  },
  {
    id: 'v1.9.20',
    ver: 'v1.9.20',
    date: '2026-11-13',
    title: '대표 반려묘(Companion Cat) 시스템 도입 & 산책 모드 쓰다듬기',
    enTitle: 'Companion Cat System & Walk Mode Petting Interaction',
    items: [
      '🐱 입양한 고양이 중 한 마리를 대표 반려묘로 지정하여 바탕화면 산책 동행',
      '💕 클릭하여 쓰다듬기(Petting) 시 골골송 및 하트 이펙트 상호작용'
    ],
    enItems: [
      '🐱 Designate a companion cat from adopted pets to accompany your desktop',
      '💕 Click to pet with purring and floating heart effects'
    ]
  },
  {
    id: 'v1.9.19',
    ver: 'v1.9.19',
    date: '2026-11-12',
    title: '오피스 배경 테마 6종 대폭 확장 & 여성 헤어스타일 10종 다양화',
    enTitle: '6 New Office Background Themes & 10 Female Hairstyles',
    items: [
      '🎨 사이버펑크, 벚꽃 정원, 노을 테라스, 레트로 아케이드 등 상점 배경 6종 추가',
      '💇‍♀️ 여성 직원 픽셀 헤어스타일 10종 다양화 및 맞춤 커스터마이징'
    ],
    enItems: [
      '🎨 Cyberpunk, Cherry Blossom, Sunset Terrace, Retro Arcade background themes',
      '💇‍♀️ 10 diverse pixel hairstyles for female employees'
    ]
  },
  {
    id: 'v1.9.17',
    ver: 'v1.9.17',
    date: '2026-11-12',
    title: '산책 모드 8대 힐링 인터랙션(커피 한잔·기지개·바닥앉기 등) 탑재',
    enTitle: 'Walk Mode 8 Healing Interactions (Coffee, Stretch, Floor Sit)',
    items: [
      '☕ 따뜻한 커피 한 잔의 여유, 시원한 기지개 켜기, 바닥에 주저앉아 휴식하기 등 힐링 모션 대거 추가',
      '👀 마우스 커서를 따라 좌우를 쳐다보는 생동감 넘치는 시선 추적'
    ],
    enItems: [
      '☕ Coffee break, stretching, sitting on the floor relaxing motions',
      '👀 Responsive eye-tracking following the mouse cursor left and right'
    ]
  },
  {
    id: 'v1.9.15',
    ver: 'v1.9.15',
    date: '2026-11-12',
    title: '백그라운드 자동 업데이트 파이프라인 도입',
    enTitle: 'Seamless Background Auto-Update Pipeline',
    items: [
      '🔄 새 버전 출시 시 방해 없이 백그라운드에서 신속하게 자동 갱신',
      '🚀 PC 부팅 시 자동 시작 및 원활한 백그라운드 상주'
    ],
    enItems: [
      '🔄 Unobtrusive background auto-updater for new releases',
      '🚀 Windows startup integration and background residency'
    ]
  },
  {
    id: 'v1.9.12',
    ver: 'v1.9.12',
    date: '2026-11-12',
    title: 'YouTube 코딩 로파이 연동 & 4대 악기 스택 믹서 BGM 시스템',
    enTitle: 'YouTube Coding Lo-Fi & 4-Instrument Realtime Stack Mixer',
    items: [
      '🎧 유튜브 인기 코딩 음악 스트리밍 및 자체 8비트/16비트 레트로 로파이 음원 탑재',
      '📻 악기별 사운드를 직접 켜고 끄는 실시간 4대 악기 스택 믹서 지원'
    ],
    enItems: [
      '🎧 YouTube coding music streaming and built-in retro chiptune lo-fi tracks',
      '📻 Real-time 4-channel instrument toggle mixer'
    ]
  },
  {
    id: 'v1.9.7',
    ver: 'v1.9.7',
    date: '2026-11-12',
    title: '대규모 콘텐츠 확장: 전사 업적 도감 & 오락실 & 연말 결산 Wrapped',
    enTitle: 'Major Content Pack: Achievements, Arcade & Office Wrapped',
    items: [
      '🏆 20여 종의 다채로운 코딩 업적 도감 및 직원 직급 랭킹 시스템',
      '🕹️ 사무실 한편의 레트로 오락기 미니게임 탑재',
      '📊 한 해 동안의 코딩 여정을 돌아보는 오피스 랩드(Wrapped)'
    ],
    enItems: [
      '🏆 20+ coding achievements & employee rank leaderboard',
      '🕹️ Retro arcade mini-games in the office corner',
      '📊 End-of-year coding stats in Office Wrapped'
    ]
  },
  {
    id: 'v1.8.6',
    ver: 'v1.8.6',
    date: '2026-11-08',
    title: '3대 화면 모드(오피스·미니위젯·산책) 통합 전환 시스템',
    enTitle: 'Integrated 3 View Modes (Office, MiniWidget, Desktop Walk)',
    items: [
      '🪟 풀 오피스 모드, 화면 구석에 쏙 들어가는 미니위젯, 바탕화면을 거니는 산책 모드 원클릭 전환'
    ],
    enItems: [
      '🪟 Full Office, compact corner MiniWidget, and desktop Walk Mode switcher'
    ]
  },
  {
    id: 'v1.7.1',
    ver: 'v1.7.1',
    date: '2026-11-03',
    title: '고양이 3단계 성장 시스템 (아깽이 🍼 ➔ 캣초딩 ⚡ ➔ 성묘 👑)',
    enTitle: 'Cat 3-Stage Growth System (Kitten -> Junior -> Adult)',
    items: [
      '🐟 밥 주기와 놀아주기를 통해 하루하루 자라나는 반려묘 육성 시뮬레이션',
      '🛋️ 캣타워, 캣휠, 스크래쳐, 터널 등 고양이 놀이 기구 8종 연동'
    ],
    enItems: [
      '🐟 Pet care simulation: feed, clean litter, and watch cats grow daily',
      '🛋️ 8 interactive cat play furniture items (cat tower, wheel, scratcher, tunnel)'
    ]
  },
  {
    id: 'v1.6.0',
    ver: 'v1.6.0',
    date: '2026-11-02',
    title: '스마트폰 원격 웹 컨트롤러(Remote Web) 실시간 동기화',
    enTitle: 'Smartphone Remote Web Controller Real-time Sync',
    items: [
      '📱 QR 코드로 휴대폰과 연결하여 언제 어디서나 Claude에게 원격 지시 및 도구 승인',
      '🛋️ 사무실 가구 및 고양이 배치 실시간 모바일 동기화'
    ],
    enItems: [
      '📱 Connect via QR code to remotely instruct and approve Claude tools from mobile',
      '🛋️ Real-time mobile sync for office furniture and pets'
    ]
  }
];

const newsModalEl = $('newsModal');
const btnNewsEl = $('btnNews');
const newsCloseBtn = $('newsClose');
const btnNewsCloseBottom = $('btnNewsCloseBottom');
const btnMarkAllNewsRead = $('btnMarkAllNewsRead');

function getReadNewsIds() {
  const arr = store.get('readNewsIds', []);
  return new Set(Array.isArray(arr) ? arr : []);
}

function saveReadNewsIds(readSet) {
  store.set('readNewsIds', Array.from(readSet));
  updateNewsBadges();
}

function getUnreadNewsCount() {
  const readSet = getReadNewsIds();
  return UPDATE_NEWS.filter(n => !readSet.has(n.id)).length;
}

function updateNewsBadges() {
  const unreadCount = getUnreadNewsCount();
  const btnMoreBadge = $('btnMoreNewsBadge');
  const btnNewsBadge = $('btnNewsMenuBadge');

  if (btnMoreBadge) {
    btnMoreBadge.hidden = unreadCount === 0;
  }
  if (btnNewsBadge) {
    btnNewsBadge.hidden = unreadCount === 0;
    btnNewsBadge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
  }
  const summaryEl = $('newsUnreadCount');
  if (summaryEl) {
    summaryEl.textContent = unreadCount > 0
      ? T(`안읽은 공지 ${unreadCount}개`, `${unreadCount} unread`)
      : T('모든 공지를 확인했습니다 ✨', 'All caught up! ✨');
  }
}

function renderNewsList() {
  const listEl = $('newsList');
  if (!listEl) return;
  listEl.innerHTML = '';

  const readSet = getReadNewsIds();

  UPDATE_NEWS.forEach((news) => {
    let isUnread = !readSet.has(news.id);

    const itemEl = document.createElement('div');
    itemEl.className = `news-item ${isUnread ? 'unread' : 'read'}`;
    itemEl.dataset.id = news.id;

    const rowEl = document.createElement('div');
    rowEl.className = 'news-item-row';

    const badgeCol = document.createElement('div');
    badgeCol.className = 'nb-col nb-badge-col';
    const badge = document.createElement('span');
    badge.className = `news-badge ${isUnread ? 'badge-new' : 'badge-read'}`;
    badge.textContent = isUnread ? 'N' : '✓';
    badgeCol.appendChild(badge);

    const verCol = document.createElement('div');
    verCol.className = 'nb-col nb-ver-col';
    const verTag = document.createElement('span');
    verTag.className = 'news-ver-tag';
    verTag.textContent = news.ver;
    verCol.appendChild(verTag);

    const titleCol = document.createElement('div');
    titleCol.className = 'nb-col nb-title-col';
    const titleTxt = document.createElement('span');
    titleTxt.className = 'news-title-txt';
    // "Antigravity·Cursor·Windsurf" 처럼 가운뎃점으로 이은 긴 낱말은 줄을 바꿀 자리가 없어 글자 중간에서 끊긴다 — 점 뒤에서 바꿀 수 있게(보이지 않는 공백)
    titleTxt.textContent = T(news.title, news.enTitle).replace(/·/g, '·​');
    const arrow = document.createElement('span');
    arrow.className = 'news-item-arrow';
    arrow.textContent = '▶';
    titleCol.appendChild(titleTxt);
    titleCol.appendChild(arrow);

    const dateCol = document.createElement('div');
    dateCol.className = 'nb-col nb-date-col';
    const dateTxt = document.createElement('span');
    dateTxt.className = 'news-date-txt';
    dateTxt.textContent = news.date;
    dateCol.appendChild(dateTxt);

    rowEl.appendChild(badgeCol);
    rowEl.appendChild(verCol);
    rowEl.appendChild(titleCol);
    rowEl.appendChild(dateCol);

    const detailsEl = document.createElement('div');
    detailsEl.className = 'news-item-details';
    const ul = document.createElement('ul');
    ul.className = 'news-details-list';
    T(news.items, news.enItems).forEach(it => {
      const li = document.createElement('li');
      li.textContent = it;
      ul.appendChild(li);
    });
    detailsEl.appendChild(ul);

    rowEl.addEventListener('click', () => {
      const willOpen = !itemEl.classList.contains('open');
      itemEl.classList.toggle('open', willOpen);

      if (isUnread) {
        const curRead = getReadNewsIds();
        curRead.add(news.id);
        saveReadNewsIds(curRead);
        isUnread = false;

        itemEl.classList.remove('unread');
        itemEl.classList.add('read');
        badge.className = 'news-badge badge-read';
        badge.textContent = '✓';
      }
    });

    itemEl.appendChild(rowEl);
    itemEl.appendChild(detailsEl);
    listEl.appendChild(itemEl);
  });

  updateNewsBadges();
}

function openNewsModal() {
  if (!newsModalEl) return;
  renderNewsList();
  newsModalEl.hidden = false;
  if (WIDGET_WINDOW) syncPetHeight();
}

function closeNewsModal() {
  if (!newsModalEl) return;
  newsModalEl.hidden = true;
  if (WIDGET_WINDOW) {
    if (petMode === 'island') syncPetHeight();
    else send({ cmd: 'pet-restore-height' });
  }
}

function markAllNewsRead() {
  const allIds = new Set(UPDATE_NEWS.map(n => n.id));
  saveReadNewsIds(allIds);
  renderNewsList();
  showToast(T('📢 모든 업데이트 뉴스를 읽음 처리했습니다.', '📢 Marked all update news as read.'), '✓');
}

function initUpdateNews() {
  if (btnNewsEl) btnNewsEl.addEventListener('click', openNewsModal);
  if (newsCloseBtn) newsCloseBtn.addEventListener('click', closeNewsModal);
  if (btnNewsCloseBottom) btnNewsCloseBottom.addEventListener('click', closeNewsModal);
  if (btnMarkAllNewsRead) btnMarkAllNewsRead.addEventListener('click', markAllNewsRead);
  if (newsModalEl) {
    newsModalEl.addEventListener('click', (e) => {
      if (e.target === newsModalEl) closeNewsModal();
    });
  }
  // 처음 쓰는 사람에게 지난 소식 수십 건을 안 읽었다고 하지 않는다 — 지금 버전의 소식만 새 소식
  if (store.get('readNewsIds', null) === null) store.set('readNewsIds', UPDATE_NEWS.slice(1).map((n) => n.id));
  updateNewsBadges();
}


function applyConnectGuideLang() {
  if (!connectGuideEl) return;
  const t = (id, ko, en) => { const el = $(id); if (el) el.textContent = T(ko, en); };
  t('cgTitle', '📡 세션 최초 1회 연결 안내', '📡 First-time Session Connection Guide');
  t('cgLead', '이 세션에 오피스에서 지시를 보내려면 최초 1회 터미널 연결이 필요합니다.', 'To send instructions to this session, a one-time connection is required.');
  t('cgSub', '새로 시작된 세션은 터미널에서 최소 1회 명령이 실행되어야 오피스 감시 훅과 실시간으로 연결됩니다.', 'Due to Claude Code security, a new session must run once in the terminal to connect with Office hooks.');

  const sid = connectGuideSid || selectedId || resolvePetSession()?.id || '';
  const r = sid ? remoteOf(sid) : null;
  const text = r && r.said ? r.said.text : '';

  if (text) {
    t('cgPrevLbl', '📋 클립보드에 자동 복사된 지시 (미리보기):', '📋 Instruction automatically copied by Office:');
    const pt = $('cgPrevTxt');
    if (pt) pt.textContent = `"${text}"`;
    t('cgPrevHint', '💡 사용자가 직접 복사할 필요 없이 오피스가 알아서 복사해 두었습니다. 터미널 창에서 바로 [Ctrl+V]를 누르고 [Enter]를 실행하세요.',
      '💡 No need to press Ctrl+C; Office copies it for you, so just press Ctrl+V in the terminal.');
  } else {
    t('cgPrevLbl', '🤝 연결용 약속 언어 (클립보드에 자동 복사됨):', '🤝 Connection handshake phrase (auto-copied):');
    const pt = $('cgPrevTxt');
    if (pt) pt.textContent = T('"안녕" (가벼운 인사로 첫 대화를 시작해 연결을 엽니다)', '"Hello" (simple greeting to start the first conversation and connect)');
    t('cgPrevHint', '💡 별도 지시가 없을 땐 약속어 "안녕"이 복사됩니다. Claude가 첫 답변을 마치면 즉시 실시간 연결이 완료됩니다!',
      '💡 Handshake phrase "Hello" is copied. Once Claude finishes replying, the session is connected!');
  }

  t('cgS1Title', '🖥️ 1. [지금 터미널로 이동] 클릭', '1. Click [🖥️ Terminal] button');
  t('cgS1Desc', '해당 직원의 VS Code / 터미널 창으로 화면이 자동 전환되고 위 내용이 클립보드에 준비됩니다.', "Switches to this session's terminal / VS Code window and automatically copies the text above.");
  t('cgS2Title', '⌨️ 2. 터미널 창에서 Ctrl+V 후 Enter 실행', '2. Paste with Ctrl+V & Enter');
  t('cgS2Desc', '별도로 복사하지 않아도 클립보드에 이미 들어 있으니, 입력창에 그대로 붙여넣고 Enter를 누르세요.', 'No need to press Ctrl+C beforehand. Just paste with Ctrl+V and press Enter.');
  t('cgS3Title', '✅ 3. 실시간 연결 완료!', '3. Connection Complete!');
  t('cgS3Desc', 'Claude의 첫 답변이 끝나면 연결이 완료되어, 다음부터는 터미널로 이동할 필요 없이 오피스나 미니위젯에서 바로 지시가 전달됩니다!', 'Once Claude finishes this reply, future instructions will be sent directly from the Office / MiniPet.');
  t('cgSkipLbl', '다음부터는 팝업 없이 바로 터미널로 이동', 'Skip this guide next time and jump directly to terminal');
  t('cgWakeBtn', '🖥️ 지금 터미널로 이동 (클립보드 자동 복사)', '🖥️ Go to Terminal Now (Copy)');
  t('cgCancelBtn', '닫기', 'Close');
}

function initConnectGuide() {
  if (!connectGuideEl) return;
  $('cgClose')?.addEventListener('click', closeConnectGuide);
  $('cgCancelBtn')?.addEventListener('click', closeConnectGuide);
  connectGuideEl.addEventListener('click', (e) => {
    if (e.target === connectGuideEl) closeConnectGuide();
  });
  $('cgSkip')?.addEventListener('change', (e) => {
    store.set('skipConnectGuide', !!e.target.checked);
  });
  $('cgWakeBtn')?.addEventListener('click', () => {
    const sid = connectGuideSid || selectedId || resolvePetSession()?.id;
    const chk = $('cgSkip');
    if (chk) store.set('skipConnectGuide', !!chk.checked);
    closeConnectGuide();
    if (sid) doWakeTerminal(sid);
  });
}

const whiteboardModalEl = $('whiteboardModal');
let wbTeam = null;   // 고른 팀(null = 모두)

function openWhiteboardModal() {
  if (!whiteboardModalEl) return;
  whiteboardModalEl.hidden = false;
  wbSig = '';
  renderWhiteboardCards();
  markQuest('view_whiteboard');
}

function closeWhiteboardModal() {
  if (!whiteboardModalEl) return;
  whiteboardModalEl.hidden = true;
}

// 전역 토스트 알림 헬퍼
/** 아래쪽 알림 자리: 음악 막대 위, 펼친 서랍 왼쪽. 둘이 함께 뜨면 위아래로 쌓는다(작은 창은 office.css 가 위쪽에 둔다). */
function placeToasts() {
  const gen = $('genToast'), quest = $('questToast'), cls = document.body.classList;
  if (cls.contains('widget-window') || cls.contains('pet-window')) return;
  const edge = cls.contains('panel-open') && innerWidth > 600 ? DRAWER_W : 0;
  const bar = document.querySelector('.bgm-player-bar')?.getBoundingClientRect();
  const base = bar?.height && bar.bottom <= innerHeight ? innerHeight - bar.top + 10 : 24;
  if (quest) { quest.style.right = `${edge + 24}px`; quest.style.bottom = `${base}px`; }
  if (!gen) return;
  gen.style.left = `${(innerWidth - edge) / 2}px`;
  const beside = !quest || quest.hidden || (innerWidth - edge + gen.offsetWidth) / 2 + 8 <= quest.getBoundingClientRect().left;
  gen.style.bottom = `${beside ? base : base + quest.offsetHeight + 8}px`;
}

let genToastTimer = null;
function showToast(msg, icon = '⚡', durationMs = 2200) {
  if (petMode === 'island') {
    showIslandToast(msg, icon, durationMs);
    return;
  }
  let t = $('genToast');
  if (!t) {
    t = elem('div', 'gen-toast');
    t.id = 'genToast';
    document.body.append(t);
  }
  if (genToastTimer) clearTimeout(genToastTimer);
  const cleanMsg = (icon && typeof msg === 'string' && msg.startsWith(icon)) ? msg.slice(icon.length).trim() : msg;
  setPixelContent(t, `${icon ? icon + ' ' : ''}${cleanMsg}`);
  placeToasts();
  t.classList.add('show');
  t.onclick = () => { if (t) t.classList.remove('show'); };
  genToastTimer = setTimeout(() => {
    if (t) t.classList.remove('show');
  }, durationMs);
}

// 💼 오피스 모드: 그래픽 요소를 제외한 깔끔한 비즈니스 대시보드 뷰 렌더링
function renderCleanOffice() {
  if (WIDGET_WINDOW) return;
  const container = $('ocvContent');
  const nameEl = $('ocvOfficeName');
  const statsEl = $('ocvStats');
  if (!container) return;

  if (nameEl) nameEl.textContent = officeName || DEFAULT_OFFICE;

  // 전체 통계 계산
  const sessions = visibleSessions();
  let busy = 0, wait = 0, rest = 0, away = 0;
  for (const s of data.sessions || []) {
    const a = actOf(s);
    if (s.act === 'away') away++;
    else if (a.wait) wait++;
    else if (a.busy) busy++;
    else if (!needsReview(s)) rest++;
  }
  const review = (data.sessions || []).filter(needsReview).length;

  if (statsEl) {
    statsEl.replaceChildren(
      elem('div', 'ocv-stat-pill', T(`총 세션 ${(data.sessions || []).length}개`, `Total ${(data.sessions || []).length} sessions`)),
      elem('div', `ocv-stat-pill ${busy > 0 ? 'busy' : ''}`, T(`⚡ 작업 중 ${busy}`, `⚡ Busy ${busy}`)),
      elem('div', `ocv-stat-pill ${wait > 0 ? 'wait' : ''}`, T(`✋ 확인 필요 ${wait}`, `✋ Needs you ${wait}`)),
      elem('div', `ocv-stat-pill ${review > 0 ? 'review' : ''}`, T(`📋 결재 대기 ${review}`, `📋 To review ${review}`)),
      elem('div', 'ocv-stat-pill', T(`💤 대기 ${rest}`, `💤 Idle ${rest}`))
    );
  }

  if (!sessions || sessions.length === 0) {
    container.replaceChildren(
      elem('div', 'ocv-empty', T('🏢 출근한 세션이 없습니다.\nClaude Code 터미널에서 작업을 시작하면 실시간으로 감시됩니다.',
        '🏢 No active sessions yet.\nStart a conversation in Claude Code to monitor in real-time.'))
    );
    return;
  }

  // 팀별 그룹화
  const teamMap = new Map();
  for (const s of sessions) {
    const tId = s.team || '__default__';
    if (!teamMap.has(tId)) teamMap.set(tId, []);
    teamMap.get(tId).push(s);
  }

  const sections = [];
  for (const [tId, sList] of teamMap) {
    const sec = elem('div', 'ocv-team-section');
    const header = elem('div', 'ocv-team-header');
    const title = elem('div', 'ocv-team-title');
    const teamName = tId === '__default__' ? T('기본 프로젝트', 'Default Project') : teamLabel(tId);
    title.textContent = `📁 ${teamName}`;
    const count = elem('span', 'ocv-team-count', T(` (${sList.length}개 세션)`, ` (${sList.length} sessions)`));
    title.append(count);
    header.append(title);

    const grid = elem('div', 'ocv-grid');
    for (const s of sList) {
      const isSelected = selectedId === s.id && !panelEl.hidden;
      const card = elem('div', `ocv-card ${isSelected ? 'selected' : ''}`);
      card.onclick = (e) => {
        if (e.target.closest('.ocv-btn')) return;
        selectSession(s.id);
      };

      const top = elem('div', 'ocv-card-top');
      const emp = elem('div', 'ocv-card-emp');
      const a = actOf(s);
      let statusClass = 'rest';
      const mark = markOf(s);
      if (mark) card.classList.add(mark);
      if (mark === 'review') statusClass = 'review';
      else if (s.act === 'away') statusClass = 'away';
      else if (a.wait) statusClass = 'wait';
      else if (a.busy) statusClass = 'busy';

      const dot = elem('div', `ocv-emp-dot ${statusClass}`);
      const name = elem('span', 'ocv-emp-name', displayName(s));
      emp.append(dot, name);

      const badge = elem('span', `ocv-badge ${statusClass}`, mark === 'review' ? reviewLabel(s) : a.label);
      top.append(emp, badge);

      const promptText = s.lastPrompt || s.text || T('대기 중', 'Standing by');
      const promptEl = elem('div', 'ocv-card-prompt', promptText);
      promptEl.title = promptText;

      const meta = elem('div', 'ocv-card-meta');
      const prog = progressOf(s);
      if (prog) meta.append(progressBar(prog));
      if (s.branch) {
        meta.append(elem('span', '', `🌿 ${s.branch}`));
      }
      if (s.model) {
        const shortModel = s.model.replace('claude-', '').replace('-20241022', '');
        meta.append(elem('span', '', `🤖 ${shortModel}`));
      }
      if (s.since || s.last) {
        const activeTime = s.last || s.since;
        meta.append(elem('span', '', `🕒 ${s.noNews ? NO_NEWS : fmtAgo(now() - activeTime)}`));
      }

      const actions = elem('div', 'ocv-card-actions');
      const btnDrawer = elem('button', 'ocv-btn', T('💬 지시하기', '💬 Instruct'));
      btnDrawer.onclick = (e) => {
        e.stopPropagation();
        selectSession(s.id);
        const sayField = $('rSay');
        if (sayField) sayField.focus();
      };
      const btnConsole = elem('button', 'ocv-btn', T('⚡ 콘솔 점프', '⚡ Console Jump'));
      btnConsole.onclick = (e) => {
        e.stopPropagation();
        jumpToConsole(s.id, s);
      };
      actions.append(btnDrawer, btnConsole);

      card.append(top, promptEl, meta, actions);
      grid.append(card);
    }

    sec.append(header, grid);
    sections.push(sec);
  }

  container.replaceChildren(...sections);
}

/** 목록·카드용 진행 막대. */
function progressBar(p) {
  const el = elem('span', 'pbar-mini' + (p.done >= p.total ? ' full' : ''));
  const track = elem('i', 'track'), fill = elem('i', 'fill');
  fill.style.width = Math.round(100 * p.done / p.total) + '%';
  track.append(fill);
  el.append(track, elem('span', '', p.text));
  return el;
}

// ───────────────────────────── 📋 결재함: 나를 기다리는 직원 ─────────────────────────
const inboxModalEl = $('inboxModal'), btnBox = $('btnBox');

function openInbox() { inboxModalEl.hidden = false; renderInbox(); }
function closeInbox() { inboxModalEl.hidden = true; closeQuick(); }

// 줄은 직원마다 한 번만 만들어 고쳐 쓴다 — 상태는 1초에도 몇 번씩 오는데 다시 만들면 쓰던 글과 커서가 사라진다.
const inboxRows = new Map(), inboxHeads = new Map();

function makeInboxRow(sid, kind) {
  const find = () => data.sessions.find((x) => x.id === sid);
  const done = kind === 'review' || kind === 'ask';   // ask: 물어보며 답을 마친 직원
  const el = elem('div', `ib-row ${done ? 'review' : 'wait'}`);
  const name = elem('b'), meta = elem('span', 'dim'), text = elem('p', 'ib-text'), files = elem('div', 'ib-files'), asksEl = elem('div', 'ib-asks'), recap = elem('p', 'ib-recap dim'), answers = elem('div', 'ans-row'), prog = elem('span'), note = elem('span', 'ib-note dim');
  const head = elem('div', 'ib-head'), foot = elem('div', 'ib-foot'), say = elem('div', 'ib-say');
  head.append(name, meta);

  const input = elem('input', 'field');
  input.type = 'text'; input.maxLength = 1000; input.autocomplete = 'off';
  input.placeholder = kind === 'fail' ? T('다시 시킬 일 (Enter 보내기)', 'What to do now (Enter to send)') : kind === 'ask' ? T('답 쓰기 (Enter 보내기)', 'Your answer (Enter to send)') : T('다음 지시 (Enter 보내기)', 'Next instruction (Enter to send)');
  const quick = elem('button', 'mini', '⭐'), go = elem('button', 'mini go', T('보내기', 'Send'));
  quick.title = T('자주 쓰는 지시', 'Saved instructions');
  const tell = async (msg) => {
    if (!msg) return false;
    go.disabled = true;
    const ok = await sayTo(sid, msg);
    go.disabled = false;
    const s = find();
    if (s && remoteNote?.sid === sid) showToast(`${displayName(s)} — ${remoteNote.text}`);
    if (!ok) return false;   // 못 보냈으면 쓴 글을 남긴다
    if (input.value.trim() === msg) input.value = '';
    say.hidden = true;
    if (s && (DEMO || isVirtualSession(s) || remoteOf(sid)?.listen)) markSeen(s);   // 바로 전해졌으면 확인한 것(맡아 두기만 했으면 줄을 남긴다)
    renderInbox();
    return true;
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); tell(input.value.trim()); } });
  go.addEventListener('click', () => tell(input.value.trim()));
  quick.addEventListener('click', () => toggleQuick(quick, input, tell));
  say.append(input, quick, go);
  say.hidden = kind !== 'ask';   // 물어본 것은 바로 답을 쓸 수 있게 열어 둔다

  const button = (label, cls, run) => { const x = elem('button', 'mini' + cls, label); x.addEventListener('click', run); return x; };
  const sayBtn = button(kind === 'ask' ? T('답하기', 'Answer') : T('지시하기', 'Instruct'), '', () => { say.hidden = !say.hidden; closeQuick(); if (!say.hidden) input.focus(); });
  const jump = button(T('⚡ 콘솔 점프', '⚡ Console Jump'), '', () => { const s = find(); if (s) jumpToConsole(sid, s); });
  const open = button(done ? T('대화 보기', 'Open chat') : T('직원 보기', 'View'), ' go', () => { closeInbox(); selectSession(sid); if (done) openChat(sid); });
  const handBtn = button(T('넘기기', 'Hand off'), '', () => openHandoff(sid));
  handBtn.title = HAND_TIP;
  foot.append(prog, note, elem('span', 'sp'));
  if (done) foot.append(button(T('확인', 'Done'), '', () => markSeen(find())));
  else foot.append(jump);
  if (kind !== 'wait') foot.append(sayBtn, handBtn);
  foot.append(open);
  el.append(head, recap, text, files, asksEl, answers, say, foot);

  const askMap = new Map();
  let progText = null, filesText = '';
  return { el, update(s) {
    const at = done ? s.done : s.since;
    name.textContent = displayName(s);
    meta.textContent = `${teamLabel(s.team)}${at ? ' · ' + fmtAgo(now() - at) : ''}${done && jobTime(s) ? ' · ' + jobTime(s) : ''}`;
    text.textContent = (kind === 'ask' ? s.ask : done ? plainMd(s.recap || s.reply) || s.prompt || s.text : s.text) || '';
    recap.hidden = kind !== 'ask' || !s.recap;   // 직원이 적은 한 일 — 물음만으로는 무엇에 대한 것인지 모를 때가 있다
    recap.textContent = recap.hidden ? '' : plainMd(s.recap);
    renderAnswers(answers, kind === 'ask' ? s : null, tell);

    const c = kind === 'wait' ? null : s.changes, ft = c ? JSON.stringify(c) : '';
    files.hidden = !c;
    if (ft !== filesText) { filesText = ft; files.replaceChildren(...(c ? [elem('span', '', `✏️ ${filesBrief(c)}`), lineCount(c.add, c.del)] : [])); }

    // 승인·질문 칸(상세 창과 같은 것)
    const asks = kind === 'wait' ? activeAsksOf(s) : [], keep = new Set(asks.map((a) => a.id));
    for (const [id, x] of askMap) if (!keep.has(id)) { x.remove(); askMap.delete(id); }
    for (const a of asks) {
      let x = askMap.get(a.id);
      if (!x) { x = makeAsk(sid, a); askMap.set(a.id, x); asksEl.append(x); }
      x.querySelector('.age').textContent = ' · ' + fmtAgo(now() - a.t);
      for (const b of x.querySelectorAll('button')) b.disabled = answered.has(a.id);
    }
    const sent = kind === 'wait' && Date.now() - (askSent.get(sid) || 0) < 15000;   // 방금 답했다 — 곧 다시 일하기 시작한다
    text.hidden = asks.length > 0;
    jump.hidden = REMOTE || asks.length > 0 || sent;   // 여기서 답할 수 없는 것만 그 창으로
    const r = remoteOf(sid);
    note.textContent = kind !== 'wait' && r?.said?.state === 'queued' && !r.listen && !isVirtualSession(s) ? T('⏳ 지시를 맡아 뒀어요 — 그 창에서 한 번 답을 마치면 전해요', '⏳ Instruction held — delivered after the next answer in its window')
      : kind !== 'wait' || asks.length ? '' : sent ? T('답을 보냈어요', 'Answer sent') : (REMOTE ? T('PC에서 답해 주세요', 'Answer on the PC') : T('그 창에서 답해 주세요', 'Answer in its window'));

    const can = canSay(s);
    sayBtn.hidden = !can;
    handBtn.hidden = !canHandOff(sid);
    if (!can) say.hidden = true;

    const p = progressOf(s), t = p ? p.text : '';
    if (t !== progText) { progText = t; prog.replaceChildren(...(p ? [progressBar(p)] : [])); }
  } };
}

function renderInbox() {
  if (inboxModalEl.hidden) return;
  const byOld = (key) => (a, b) => (key(a) || 0) - (key(b) || 0);   // 오래 기다린 직원부터
  const groups = [
    ['fail', T('⚠️ 오류로 멈췄어요', '⚠️ Stopped by an error'), data.sessions.filter((s) => s.act === 'failed').sort(byOld((s) => s.since))],
    ['wait', T('✋ 지금 답을 기다려요', '✋ Waiting for you'), data.sessions.filter((s) => isWaiting(s) && s.act !== 'failed').sort(byOld((s) => s.since))],
    ['ask', T('❓ 물어봤어요 — 답해 주세요', '❓ Asked you — please answer'), data.sessions.filter((s) => s.ask && needsReview(s)).sort(byOld((s) => s.done))],
    ['review', T('📋 마친 일 — 결재 대기', '📋 Finished — to review'), data.sessions.filter((s) => !s.ask && needsReview(s)).sort(byOld((s) => s.done))],
  ];
  $('ibAll').hidden = groups[3][2].length === 0;
  const want = [], keys = new Set();
  for (const [kind, title, list] of groups) {
    if (!list.length) continue;
    let h = inboxHeads.get(kind);
    if (!h) inboxHeads.set(kind, h = elem('h3', kind === 'review' || kind === 'ask' ? 'review' : 'wait'));
    if (h.dataset.n !== String(list.length)) { h.dataset.n = list.length; setPixelContent(h, `${title} ${list.length}`); }
    want.push(h);
    for (const s of list) {
      const key = `${kind}:${s.id}`;
      let row = inboxRows.get(key);
      if (!row) inboxRows.set(key, row = makeInboxRow(s.id, kind));
      row.update(s);
      keys.add(key);
      want.push(row.el);
    }
  }
  for (const k of inboxRows.keys()) if (!keys.has(k)) inboxRows.delete(k);
  if (!want.length) want.push(elem('div', 'ib-empty', T('기다리는 직원이 없어요 ☕', 'Nobody is waiting for you ☕')));

  // 자리가 바뀐 것만 옮긴다(글을 쓰는 칸이 든 줄을 옮기면 커서가 풀린다)
  const body = $('ibBody'), keep = new Set(want);
  for (const x of [...body.children]) if (!keep.has(x)) x.remove();
  let at = body.firstElementChild;
  for (const x of want) { if (x === at) at = at.nextElementSibling; else body.insertBefore(x, at); }
  if (quickFor && !quickFor.btn.isConnected) closeQuick();
}
btnBox.addEventListener('click', () => (inboxModalEl.hidden ? openInbox() : closeInbox()));
$('ibClose').addEventListener('click', closeInbox);
$('ibAll').addEventListener('click', () => markSeen(...data.sessions.filter((s) => !s.ask)));   // 물어본 것은 답하거나 하나씩 확인한다
inboxModalEl.addEventListener('click', (e) => { if (e.target === inboxModalEl) closeInbox(); });

// ⚡ 원클릭 터미널/콘솔 창 점프
function jumpToConsole(sid, s) {
  if (!sid || REMOTE) return;
  send({ cmd: 'focus-session', id: sid });
  const name = s ? displayName(s) : sid;
  showToast(T(`⚡ ${name} 작업 창으로 점프!`, `⚡ Jumped to ${name} window!`));
  markQuest('console_jump');
}

/** 팀 현황판의 칸: 내가 답하거나 확인할 직원 / 일하는 직원 / 쉬거나 퇴근한 직원. */
const boardCol = (s) => (markOf(s) ? 'mine' : actOf(s).busy ? 'work' : 'rest');
const agoMin = (t) => (now() - t < 60e3 ? T('방금', 'just now') : fmtAgo(now() - t));   // 초마다 다시 그리지 않게 분까지만
const BOARD_COLS = [
  ['mine', T('✋ 내 차례', '✋ Your turn'), T('답하거나 확인할 것이 없어요', 'Nothing waiting for you')],
  ['work', T('⏳ 일하는 중', '⏳ Working'), T('지금 일하는 직원이 없어요', 'Nobody is working right now')],
  ['rest', T('☕ 쉬는 중', '☕ Resting'), T('쉬는 직원이 없어요', 'Nobody is resting')],
];
let wbSig = '';

/** 카드에 보여 줄 것만 뽑는다(글자가 그대로면 다시 그리지 않는다). */
function boardCard(s) {
  const col = boardCol(s), mark = markOf(s), a = actOf(s), p = progressOf(s);
  const todos = (s.todos || []).some((t) => t.status !== 'completed') ? s.todos : [];
  const first = Math.max(0, todos.findIndex((t) => t.status !== 'completed') - 1);   // 방금 끝낸 것 하나부터
  return {
    id: s.id, col, name: displayName(s), team: teamLabel(s.team),
    when: col === 'mine' ? agoMin(mark === 'review' ? s.done : s.since) : col === 'work' ? jobTime(s) : s.noNews ? NO_NEWS : (s.act === 'away' ? T('퇴근 · ', 'Gone home · ') : '') + agoMin(s.last),
    job: s.prompt || '',
    now: mark === 'review' && s.ask ? `❓ ${s.ask}` : mark === 'review' ? T('📋 일을 마쳤어요 — 확인해 주세요', '📋 Finished — please review')
      : s.act === 'failed' ? `⚠️ ${s.text || a.label}` : mark ? `✋ ${s.text || a.label}` : col === 'work' ? `${s.icon} ${s.text || a.label}` : '',
    prog: p && { done: p.done, total: p.total, text: p.text },
    todos: todos.slice(first, first + 4).map((t) => [t.status, t.content]), more: Math.max(0, todos.length - first - 4),
    interns: (s.interns || []).length, jump: !REMOTE && !isVirtualSession(s),
  };
}

function renderWhiteboardCards() {
  if (!whiteboardModalEl || whiteboardModalEl.hidden) return;
  const all = data.sessions || [], teams = [...new Set(all.map((s) => s.team))];
  if (!teams.includes(wbTeam)) wbTeam = null;
  const list = wbTeam === null ? all : all.filter((s) => s.team === wbTeam);
  const since = (s) => (markOf(s) === 'review' ? s.done : s.since) || 0;
  const cards = { mine: [], work: [], rest: [] };
  for (const s of list) cards[boardCol(s)].push(s);
  cards.mine.sort((a, b) => since(a) - since(b));   // 오래 기다린 직원부터
  cards.rest.sort((a, b) => !!a.noNews - !!b.noNews || b.last - a.last);
  for (const k in cards) cards[k] = cards[k].map(boardCard);

  const sum = (key) => list.reduce((n, s) => n + (s.today?.[key] || 0), 0);
  const summary = T(`직원 ${list.length}명 · 오늘 지시 ${sum('prompts')}번 · 일한 시간 ${fmtWork(sum('work'))}`,
    `${list.length} employees · ${sum('prompts')} instructions today · ${fmtWork(sum('work'))} worked`);
  const sig = JSON.stringify([wbTeam, teams.map(teamLabel), summary, cards]);
  const body = $('wbBody');
  if (sig === wbSig && body.firstElementChild) return;
  wbSig = sig;
  $('wbSummary').textContent = summary;

  const bar = $('wbFilterBar');
  bar.hidden = teams.length < 2;
  bar.replaceChildren(...[null, ...teams].map((team) => {
    const chip = elem('button', 'wb-chip' + (team === wbTeam ? ' active' : ''), team === null ? T('모든 팀', 'All teams') : teamLabel(team));
    chip.addEventListener('click', () => { wbTeam = team; renderWhiteboardCards(); });
    return chip;
  }));

  const tops = [body, ...body.querySelectorAll('.wb-col-cards')].map((x) => x.scrollTop);
  const grid = elem('div', 'wb-kanban');
  for (const [key, title, none] of BOARD_COLS) {
    const col = elem('div', `wb-col ${key}`), head = elem('div', 'wb-col-head'), box = elem('div', 'wb-col-cards');
    head.append(elem('div', 'wb-col-title', title), elem('span', 'wb-col-count', String(cards[key].length)));
    box.append(...(cards[key].length ? cards[key].map(makeBoardCard) : [elem('div', 'wb-col-empty', none)]));
    col.append(head, box);
    grid.append(col);
  }
  body.replaceChildren(grid);
  [body, ...body.querySelectorAll('.wb-col-cards')].forEach((x, i) => { x.scrollTop = tops[i] || 0; });
}

function makeBoardCard(c) {
  const el = elem('div', `wb-kcard ${c.col}`);
  const go = (text, title, fn, cls = '') => {
    const b = elem('button', `wb-kcard-act ${cls}`, text);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  const head = elem('div', 'wb-kcard-head');
  const name = elem('button', 'wb-kcard-agent', c.name);
  name.type = 'button';
  name.title = T('이 직원의 상세 창으로 이동', 'View employee details');
  name.addEventListener('click', () => { closeWhiteboardModal(); selectSession(c.id); });
  head.append(name, elem('span', 'wb-kcard-meta', [c.team, c.when].filter(Boolean).join(' · ')));
  el.append(head);
  if (c.job) { const job = elem('div', 'wb-kcard-text', c.job); job.title = c.job; el.append(job); }
  if (c.now) el.append(elem('div', 'wb-kcard-now', c.now));
  if (c.todos.length) {
    const ul = elem('ul', 'wb-list');
    for (const [status, text] of c.todos) {
      const li = elem('li', `wb-item ${status}`);
      li.append(elem('span', 'wb-item-icon', status === 'completed' ? '✅' : status === 'in_progress' ? '⏳' : '⬜'), elem('span', 'wb-item-text', text));
      ul.append(li);
    }
    if (c.more) ul.append(elem('li', 'wb-item more', T(`그 밖에 ${c.more}개`, `${c.more} more`)));
    el.append(ul);
  }
  const foot = elem('div', 'wb-kcard-foot'), info = elem('span', 'wb-kcard-info'), btns = elem('span', 'wb-kcard-btns');
  if (c.prog) info.append(progressBar(c.prog));
  if (c.interns) info.append(elem('span', '', T(`인턴 ${c.interns}명`, `${c.interns} intern${c.interns > 1 ? 's' : ''}`)));
  if (c.jump) btns.append(go(T('⚡ 콘솔', '⚡ Console'), T('이 직원의 실제 작업 창(VS Code · Claude 데스크톱 · 터미널)으로 점프', 'Jump to working window (VS Code · Claude Desktop · Terminal)'), () => jumpToConsole(c.id, data.sessions.find((s) => s.id === c.id))));
  btns.append(c.col === 'mine'
    ? go(T('결재함', 'Inbox'), T('결재함에서 답하거나 확인하기', 'Answer or review in the inbox'), () => { closeWhiteboardModal(); openInbox(); }, 'main')
    : go(T('대화', 'Chat'), T('이 직원과의 대화 보기', 'Open the chat'), () => { closeWhiteboardModal(); openChat(c.id); }));
  foot.append(info, btns);
  el.append(foot);
  return el;
}
setInterval(renderWhiteboardCards, 20000);   // 모두 조용해도 "3분 전"은 흐른다

// ───────────────────────────── 직원 직급 & 성장 시스템 ─────────────────────────────
const RANKS = [
  { lv: 1,  name: '인턴',       en: 'Intern',             exp: 0 },
  { lv: 2,  name: '수습',       en: 'Junior Apprentice',  exp: 100 },
  { lv: 3,  name: '주임',       en: 'Senior Apprentice',  exp: 300 },
  { lv: 4,  name: '대리',       en: 'Associate',          exp: 600 },
  { lv: 5,  name: '과장',       en: 'Specialist',         exp: 1000 },
  { lv: 6,  name: '차장',       en: 'Lead Specialist',    exp: 1500 },
  { lv: 7,  name: '팀장',       en: 'Team Lead',          exp: 2200 },
  { lv: 8,  name: '부장',       en: 'Director',           exp: 3000 },
  { lv: 9,  name: '이사',       en: 'VP / Principal',     exp: 4000 },
  { lv: 10, name: '수석 연구원', en: 'Chief Scientist',    exp: 5500 },
];

/** 직원이 지금까지 쌓은 일·지시·도구. PC 앱의 장부에서 온다 — 아직 장부에 없으면(방금 출근, 외부 AI, 옛 앱) 최근 일주일로. */
function careerOf(s) {
  if (s?.career) return s.career;
  const tw = s?.week || {}, td = s?.today || {};
  const tools = (tw.tools && tw.tools.length ? tw.tools : td.tools) || [];
  return { work: Math.max(tw.work || 0, td.work || 0), prompts: Math.max(tw.prompts || 0, td.prompts || 0), night: 0, tools: tools.reduce((n, x) => n + (x.c || 0), 0) };
}

function calcSessionExp(s) {
  const c = careerOf(s);
  return Math.floor(c.work / 60000) * 5 + c.prompts * 20 + c.tools * 3;
}

function calcSessionRank(s) {
  const exp = calcSessionExp(s);
  let curRank = RANKS[0];
  let nextRank = RANKS[1];

  for (let i = RANKS.length - 1; i >= 0; i--) {
    if (exp >= RANKS[i].exp) {
      curRank = RANKS[i];
      nextRank = RANKS[i + 1] || null;
      break;
    }
  }

  const name = T(curRank.name, curRank.en);
  const nextName = nextRank ? T(nextRank.name, nextRank.en) : null;
  const curBase = curRank.exp;
  const target = nextRank ? nextRank.exp : curBase;
  const range = nextRank ? (target - curBase) : 1;
  const curProg = nextRank ? (exp - curBase) : 1;
  const pct = nextRank ? Math.min(100, Math.max(0, Math.round((curProg / range) * 100))) : 100;

  return {
    lv: curRank.lv,
    name,
    exp,
    nextRank,
    nextName,
    pct,
    needed: nextRank ? Math.max(0, target - exp) : 0,
  };
}

function getSessionStats(s) {
  const c = careerOf(s), tw = s?.week || {}, td = s?.today || {};
  return { workMs: c.work, prompts: c.prompts, toolCount: c.tools, night: c.night, exp: calcSessionExp(s),
    cacheRead: Math.max(tw.cacheRead || 0, td.cacheRead || 0), saved: Math.max(tw.saved || 0, td.saved || 0) };
}

// ───────────────────────────── 도전 과제 (퀘스트) 저장 및 알림 ─────────────────────────────
let userQuests = null;
function getQuestStore() {
  if (!userQuests) userQuests = store.get('quests', {});
  return userQuests;
}
function getQuest(id) {
  return !!getQuestStore()[id];
}
/** 달성을 저장한다. 위젯 창 등 다른 창이 그 사이 저장한 것을 지우지 않게 합쳐서 쓴다. */
function keepQuests(ids) {
  userQuests = { ...store.get('quests', {}), ...getQuestStore() };
  for (const id of ids) userQuests[id] ||= Date.now();
  store.set('quests', userQuests);
}

/**
 * 조건으로만 판단하던 업적(승진·누적)을 달성한 순간 저장한다 — 그 직원이 사무실을 떠나도 사라지지 않게.
 * 처음 한 번은 이미 달성돼 있던 것을 알림·코인 없이 옮겨 적는다.
 */
function settleAchievements() {
  if (WIDGET_WINDOW || SETTINGS_WINDOW || !data.sessions.length || !(REMOTE || DEMO || data.sessions.some((s) => s.career))) return;
  const got = ALL_ACHIEVEMENTS.filter((a) => !getQuest(a.id) && isAchieved(a, data.sessions)).map((a) => a.id);
  if (store.get('achSettled', false)) got.forEach(markQuest);
  else {
    if (got.length) keepQuests(got);
    store.set('achSettled', true);
  }
}
setInterval(settleAchievements, 20000);

const ACH_COINS = 50;   // 업적 하나를 달성하면 받는 코인

function markQuest(id) {
  if (!id) return;
  if (getQuest(id)) return;
  keepQuests([id]);

  const ach = ALL_ACHIEVEMENTS.find((x) => x.id === id);
  if (ach) {
    showQuestToast(ach);
    playRetroSound('done');
    addCoins(ACH_COINS, T(`도전 과제 달성: ${ach.name}`, `Challenge: ${ach.en}`));
    if (achieveModalEl && !achieveModalEl.hidden) renderAchieveModal();
    if (selectedId) renderPanel();
  }
}

let toastTimer = null;
function showQuestToast(ach) {
  if (petMode === 'island') {
    showIslandToast(T(`🏆 ${ach.name} 달성! (+${ACH_COINS}🪙)`, `🏆 ${ach.en} completed! (+${ACH_COINS}🪙)`), ach.icon || '🏆', 4000);
    return;
  }
  const toast = $('questToast');
  if (!toast) return;
  if (toastTimer) clearTimeout(toastTimer);

  toast.replaceChildren();
  const icon = elem('div', 'quest-toast-icon', ach.icon);
  const body = elem('div', 'quest-toast-body');
  const tag = elem('div', 'quest-toast-tag', T('🏆 도전 과제 달성!', '🏆 Challenge Completed!'));
  const title = elem('div', 'quest-toast-title', `${T(ach.name, ach.en)} (+${ACH_COINS}🪙)`);
  const desc = elem('div', 'quest-toast-desc', T(ach.desc, ach.enDesc));
  body.append(tag, title, desc);

  toast.append(icon, body);
  toast.hidden = false;
  placeToasts();
  toast.onclick = () => {
    toast.hidden = true;
    if (WIDGET_WINDOW) {
      send({ cmd: 'pet-open-office' });
    } else {
      openAchieveModal();
    }
  };

  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4000);
}

// ───────────────────────────── 21종 온보딩 & 실전 도전 과제 카탈로그 ─────────────────────────────
const ALL_ACHIEVEMENTS = [
  {
    id: 'arcade_master',
    cat: 'mastery',
    icon: '🕹️',
    name: '오락실 제왕',
    en: 'Arcade Master',
    desc: '8비트 버그 퇴치 아케이드 게임에서 300점 이상을 달성하세요.',
    enDesc: 'Score 300+ points in the 8-bit Bug Squash arcade minigame.',
    guide: '오락기 가구 클릭 ➔ 30초 동안 날아다니는 버그 클릭',
    enGuide: 'Click arcade cabinet ➔ Squash bugs in 30s',
    check: () => (store.get('arcadeHighScore', 0) >= 300) || !!getQuest('arcade_master'),
  },
  {
    id: 'winter_season',
    cat: 'onboarding',
    icon: '❄️',
    name: '첫눈의 설렘',
    en: 'Winter Wonderland',
    desc: '창밖으로 새하얀 눈송이가 내리는 겨울 시즌에 사무실을 방문해보세요.',
    enDesc: 'Visit the office during the winter snow season.',
    guide: '겨울 시즌(11~2월)에 오피스 접속',
    enGuide: 'Visit office during winter season (Nov-Feb)',
    check: () => [10, 11, 0, 1].includes(new Date().getMonth()) || !!getQuest('winter_season'),
  },
  {
    id: 'cat_treat_master',
    cat: 'mastery',
    icon: '🐟',
    name: '특급 츄르 요리사',
    en: 'Master Treat Chef',
    desc: '상점에서 츄르 또는 캣닢을 구매하여 고양이들에게 직접 급여해보세요.',
    enDesc: 'Feed Churu or Catnip treats to office cats from the shop.',
    guide: '상점 ➔ 츄르 또는 캣닢 구매 후 [급여하기] 클릭',
    enGuide: 'Shop ➔ Buy Churu or Catnip ➔ Click [Feed]',
    check: () => !!getQuest('cat_treat_master'),
  },
  {
    id: 'theme_stylist',
    cat: 'mastery',
    icon: '🎨',
    name: '공간 스타일리스트',
    en: 'Interior Stylist',
    desc: '상점에서 사이버펑크, 우드카페 등 새로운 인테리어 테마를 구매하여 적용해보세요.',
    enDesc: 'Apply a custom office interior theme (Cyberpunk, Wood Cafe, Hanok, Space).',
    guide: '상점 ➔ 테마 구매 ➔ [테마 적용] 클릭',
    enGuide: 'Shop ➔ Buy theme ➔ Click [Apply]',
    check: () => (store.get('officeTheme', 'default') !== 'default') || !!getQuest('theme_stylist'),
  },

  // 🏢 1. 오피스 기초 & 온보딩 (12개)
  {
    id: 'rename_company',
    cat: 'onboarding',
    icon: '🏢',
    name: '나만의 회사 설립',
    en: 'Company Headquarters',
    desc: '벽면 간판과 창 제목에 표시될 우리 회사/팀의 고유 이름을 지어보세요.',
    enDesc: 'Set a custom company name for the wall sign and window title.',
    guide: '설정 ⚙️ ➔ [화면] 탭 ➔ 사무실 이름 입력',
    enGuide: 'Settings ⚙️ ➔ [Display] tab ➔ Office name',
    action: () => setSettingsOpen(true, 'display'),
    check: () => !!(officeName && officeName !== DEFAULT_OFFICE && officeName.trim()) || !!getQuest('rename_company'),
  },
  {
    id: 'set_nickname',
    cat: 'onboarding',
    icon: '🏷️',
    name: '직원 애칭 붙이기',
    en: 'Special Nickname',
    desc: '직원 상세 서랍에서 직원의 친근한 별명을 지어주세요.',
    enDesc: 'Give an employee a friendly nickname in the detail panel.',
    guide: '직원 클릭 ➔ [별명] 입력창에 입력',
    enGuide: 'Click employee ➔ Type in [Nickname] field',
    action: () => { closeAchieveModal(); const s = visibleSessions()[0]; if (s) selectSession(s.id); },
    check: () => Object.values(notes || {}).some((n) => n && n.nick && n.nick.trim()) || !!getQuest('set_nickname'),
  },
  {
    id: 'write_memo',
    cat: 'onboarding',
    icon: '📝',
    name: '업무 메모장',
    en: 'Work Notes',
    desc: '직원 상세 서랍의 메모장에 진행 중인 작업이나 기억할 내용을 적어보세요.',
    enDesc: 'Write a work note or reminder in the detail drawer.',
    guide: '직원 클릭 ➔ [메모] 입력창에 작성',
    enGuide: 'Click employee ➔ Type in [Memo] field',
    action: () => { closeAchieveModal(); const s = visibleSessions()[0]; if (s) selectSession(s.id); },
    check: () => Object.values(notes || {}).some((n) => n && n.memo && n.memo.trim()) || !!getQuest('write_memo'),
  },
  {
    id: 'decorate_desk',
    cat: 'onboarding',
    icon: '☕',
    name: '데스크테리어',
    en: 'Desk Decorator',
    desc: '직원 책상에 머그컵(☕), 화분(🪴), 책(📚) 등 귀여운 소품을 배치해보세요.',
    enDesc: 'Place a mug, plant, or books on an employee\'s desk.',
    guide: '직원 클릭 ➔ 서랍 하단 [☕ 머그컵 / 🪴 화분 / 📚 책] 클릭',
    enGuide: 'Click employee ➔ Pick ☕/🪴/📚 at drawer bottom',
    action: () => { closeAchieveModal(); const s = visibleSessions()[0]; if (s) selectSession(s.id); },
    check: () => Object.values(notes || {}).some((n) => n && ((typeof n.look === 'number' && n.look > 0) || (typeof n.deco === 'number' && n.deco >= 0))) || !!getQuest('decorate_desk'),
  },
  {
    id: 'move_seat',
    cat: 'onboarding',
    icon: '💺',
    name: '자리 재배치',
    en: 'Office Reshuffle',
    desc: '같은 팀 내에서 [◀ 자리] 또는 [자리 ▶] 버튼으로 책상 자리를 바꿔보세요.',
    enDesc: 'Move employee seat forward or backward within the team.',
    guide: '직원 클릭 ➔ 팀 정보 옆 [◀ 자리 / 자리 ▶] 클릭',
    enGuide: 'Click employee ➔ Click [◀ Seat / Seat ▶]',
    action: () => { closeAchieveModal(); const s = visibleSessions()[0]; if (s) selectSession(s.id); },
    check: () => !!(seatOrder && Object.keys(seatOrder).length > 0) || !!getQuest('move_seat'),
  },
  {
    id: 'view_whiteboard',
    cat: 'onboarding',
    icon: '📋',
    name: '화이트보드 마스터',
    en: 'Whiteboard Master',
    desc: '사무실 벽의 화이트보드를 눌러 팀 현황판을 열어보세요.',
    enDesc: 'Click the wall whiteboard to open the team board.',
    guide: '벽의 화이트보드 클릭 또는 단축키 K',
    enGuide: 'Click the wall whiteboard or press K',
    action: () => { closeAchieveModal(); openWhiteboardModal(); },
    check: () => !!getQuest('view_whiteboard'),
  },
  {
    id: 'try_pet',
    cat: 'onboarding',
    icon: '💻',
    name: '바탕화면 파트너',
    en: 'Desktop Companion',
    desc: '바탕화면 미니위젯을 켜서 직원을 내 컴퓨터 바탕화면 구석에 꺼내두세요.',
    enDesc: 'Turn on Desktop MiniWidget to keep an employee on your desktop.',
    guide: '상단 바 [💻] 버튼 또는 단축키 M 누르기',
    enGuide: 'Top [💻] button or shortcut M',
    action: () => { closeAchieveModal(); setPet(true); },
    check: () => petOn() || !!getQuest('try_pet'),
  },
  {
    id: 'try_widget',
    cat: 'onboarding',
    icon: '📋',
    name: '목록형 작게 보기',
    en: 'Compact List View',
    desc: '복잡한 그래픽 대신 슬림한 한 줄 직원 목록으로 전환해 화면을 간결하게 정리해보세요.',
    enDesc: 'Switch to the compact single-line list view.',
    guide: '더보기(⋯) 메뉴 ➔ [📋 목록형 작게 보기] 또는 단축키 W 누르기',
    enGuide: 'More (⋯) menu ➔ [📋 Compact List] or shortcut W',
    action: () => { closeAchieveModal(); setWidget(true); },
    check: () => widgetOn() || !!getQuest('try_widget'),
  },
  {
    id: 'try_search',
    cat: 'onboarding',
    icon: '🔍',
    name: '스피드 검색',
    en: 'Quick Finder',
    desc: '빠른 검색창을 열어 직원, 팀 이름, 작업 내용을 즉시 찾아보세요.',
    enDesc: 'Open search to find employees, teams, or tasks quickly.',
    guide: '상단 바 [🔍] 버튼 또는 단축키 / 누르기',
    enGuide: 'Top [🔍] button or shortcut /',
    action: () => { closeAchieveModal(); setSearchOpen(true); },
    check: () => !!getQuest('try_search'),
  },
  {
    id: 'view_worklog',
    cat: 'onboarding',
    icon: '📊',
    name: '근무 일지 분석',
    en: 'Work Log Analyst',
    desc: '오늘의 근무 일지를 열어 전체 직원의 작업 시간과 토큰 비용을 확인해보세요.',
    enDesc: 'Open the work log to inspect employee work times and token costs.',
    guide: '더보기(⋯) 메뉴 ➔ [📊 근무 일지] 또는 단축키 R 누르기',
    enGuide: 'More (⋯) menu ➔ [📊 Work Log] or shortcut R',
    action: () => { closeAchieveModal(); btnToday.click(); },
    check: () => (selectedId === REPORT_ID) || !!getQuest('view_worklog'),
  },
  {
    id: 'pin_window',
    cat: 'onboarding',
    icon: '📌',
    name: '항상 위에 고정',
    en: 'Always On Top',
    desc: '다른 작업 창에 가려지지 않도록 오피스 창을 화면 맨 위에 고정해보세요.',
    enDesc: 'Pin the Office window so it stays on top of other applications.',
    guide: '상단 바 [📌] 버튼 클릭',
    enGuide: 'Top [📌] button',
    action: () => { setPinned(true); },
    check: () => pinned || !!getQuest('pin_window'),
  },
  {
    id: 'mobile_register',
    cat: 'onboarding',
    icon: '📱',
    name: '스마트 오피스',
    en: 'Mobile Office',
    desc: '휴대폰 원격 연결을 켜거나 QR 코드를 스캔해 모바일에서 오피스를 열어보세요.',
    enDesc: 'Enable phone connection or scan QR to inspect your office on mobile.',
    guide: '설정 ⚙️ ➔ [휴대폰] 탭 ➔ 연결 켜기 / QR 스캔',
    enGuide: 'Settings ⚙️ ➔ [Phone] tab ➔ Turn on / Scan QR',
    action: () => setSettingsOpen(true, 'phone'),
    check: () => !!(cloud?.enabled || cloud?.state === 'on' || getQuest('mobile_register') || REMOTE),
  },

  // ⚡ 2. 실전 개발 & 세션 협업 (6개)
  {
    id: 'first_connect',
    cat: 'development',
    icon: '🚀',
    name: '첫 발걸음',
    en: 'First Step',
    desc: 'Claude Code 세션과 연결하고 오피스 또는 미니위젯에서 첫 지시를 전달해보세요.',
    enDesc: 'Connect a Claude Code session and deliver your first instruction.',
    guide: '지시 입력창에 명령 입력 후 [전송] 또는 터미널 연결',
    enGuide: 'Enter prompt and click [Send] or connect terminal',
    action: () => { closeAchieveModal(); const s = visibleSessions()[0]; if (s) selectSession(s.id); },
    check: (s, stats) => stats.prompts >= 1 || !!(s && s.said && s.said.text) || !!(s && s.reply) || !!getQuest('first_connect'),
  },
  {
    id: 'emergency_stop',
    cat: 'development',
    icon: '🛑',
    name: '비상 정지',
    en: 'Emergency Brake',
    desc: '직원이 작업 중일 때 [🛑 작업 중단] 버튼을 눌러 작업을 안전하게 멈춰보세요.',
    enDesc: 'Press emergency stop [🛑] to abort a running task safely.',
    guide: '직원이 일할 때 상세 서랍 또는 미니위젯의 [🛑] 버튼 클릭',
    enGuide: 'Click [🛑] button in drawer or MiniWidget while working',
    action: null,
    check: () => !!getQuest('emergency_stop'),
  },
  {
    id: 'multitasker',
    cat: 'development',
    icon: '⚡',
    name: '멀티태스커',
    en: 'Multi-tasker',
    desc: '인턴(서브에이전트)과 협업하거나 누적 지시 8회 이상을 수행해보세요.',
    enDesc: 'Collaborate with subagent interns or execute 8+ prompts.',
    guide: '지시 8회 이상 전송 또는 서브에이전트 협업 실행',
    enGuide: 'Send 8+ prompts or run subagent collaboration',
    action: null,
    check: (s, stats) => (s && s.interns && s.interns.length > 0) || stats.prompts >= 8,
  },
  {
    id: 'craftsman',
    cat: 'development',
    icon: '🛠️',
    name: '장인 개발자',
    en: 'Craftsman',
    desc: '파일 읽기/수정/Bash 등 도구 호출 8회 이상 또는 실전 구현 40분 이상을 달성해보세요.',
    enDesc: 'Execute 8+ tool calls or 40+ min practical coding.',
    guide: '도구 8회 호출 또는 40분 이상 작업 진행',
    enGuide: '8+ tool calls or 40+ min work time',
    action: null,
    check: (s, stats) => stats.toolCount >= 8 || stats.workMs >= 40 * 60000,
  },
  {
    id: 'token_saver',
    cat: 'development',
    icon: '💎',
    name: '토큰 절약왕',
    en: 'Token Saver',
    desc: '프롬프트 캐싱을 적극 활용해 API 비용 $0.05 이상 절약 또는 캐시 3만 토큰을 달성해보세요.',
    enDesc: 'Save $0.05+ via prompt cache or 30k+ cache read tokens.',
    guide: '긴 대화나 도구 실행 시 캐싱 재활용으로 비용 절감',
    enGuide: 'Save API costs by reusing prompt cache',
    action: null,
    check: (s, stats) => stats.saved >= 0.05 || stats.cacheRead > 30000,
  },
  {
    id: 'night_owl',
    cat: 'development',
    icon: '🌙',
    name: '야근 요정',
    en: 'Night Owl',
    desc: '밤 10시가 넘어 일을 시키거나, 한 직원과 모두 90분 이상 일해보세요.',
    enDesc: 'Give work after 10 PM, or reach 90 minutes in total with one employee.',
    guide: '밤 10시 ~ 아침 6시에 지시 또는 누적 90분',
    enGuide: 'Instruct between 10 PM and 6 AM, or 90+ min in total',
    action: null,
    check: (s, stats) => stats.workMs >= 90 * 60000 || stats.night > 0,
  },

  // 👑 3. 승진 & 명예의 전당 (3개)
  {
    id: 'rank_apprentice',
    cat: 'mastery',
    icon: '🌱',
    name: '첫 승진의 기쁨',
    en: 'First Promotion',
    desc: '직원을 Lv.2 수습으로 승진시켜보세요. (누적 100 EXP)',
    enDesc: 'Promote an employee to Lv.2 Junior Apprentice (100 EXP).',
    guide: '작업 시간, 지시 전송 등으로 100 EXP 획득',
    enGuide: 'Reach 100 EXP via work time and prompts',
    action: null,
    check: (s, stats) => stats.exp >= 100,
  },
  {
    id: 'rank_manager',
    cat: 'mastery',
    icon: '👔',
    name: '중간 관리자',
    en: 'Mid-level Manager',
    desc: '직원을 Lv.5 과장으로 승진시켜보세요. (누적 1,000 EXP)',
    enDesc: 'Promote an employee to Lv.5 Specialist (1,000 EXP).',
    guide: '누적 1,000 EXP 획득하여 과장 직급 달성',
    enGuide: 'Reach 1,000 EXP to achieve Specialist rank',
    action: null,
    check: (s, stats) => stats.exp >= 1000,
  },
  {
    id: 'rank_grandmaster',
    cat: 'mastery',
    icon: '👑',
    name: '만렙 마스터',
    en: 'Grandmaster',
    desc: '최고 직급인 Lv.10 수석 연구원 직급을 달성해보세요! (누적 5,500 EXP)',
    enDesc: 'Reach the maximum rank of Lv.10 Chief Scientist (5,500 EXP).',
    guide: '누적 5,500 EXP를 달성해 오피스 최고 직급 등극',
    enGuide: 'Reach 5,500 EXP to reach Chief Scientist',
    action: null,
    check: (s, stats) => stats.exp >= 5500,
  },
  // 🛋️ 4. 오피스 라이프 & 인테리어 신규 도전 과제
  {
    id: 'first_furniture',
    cat: 'mastery',
    icon: '🛋️',
    name: '인테리어 디자이너',
    en: 'Interior Designer',
    desc: '상점에서 첫 번째 가구나 소품을 구매하여 사무실을 꾸며보세요.',
    enDesc: 'Buy your first furniture or decor from the shop to decorate your office.',
    guide: '상단 🪙 코인 버튼(또는 단축키 S) ➔ 상점에서 가구 구매',
    enGuide: 'Click 🪙 top HUD or shortcut S ➔ Buy any item in the shop',
    action: () => openShopModal(),
    check: () => getOwnedFurniture().filter(id => id !== 'turntable' && id !== 'theme_default').length > 0 || !!getQuest('first_furniture'),
  },
  {
    id: 'interior_master',
    cat: 'mastery',
    icon: '👑',
    name: '오피스 인테리어 마스터',
    en: 'Interior Master',
    desc: '사무실 인테리어 및 고양이 가구를 8종 이상 수집하여 멋진 오피스를 완성하세요.',
    enDesc: 'Collect 8 or more pieces of furniture and cat items.',
    guide: '상점(🪙 코인 버튼)에서 가구 8종 이상 구매',
    enGuide: 'Buy 8+ furniture items from the shop',
    action: () => openShopModal(),
    check: () => getOwnedFurniture().length >= 8,
  },
  {
    id: 'coffee_break',
    cat: 'mastery',
    icon: '☕',
    name: '커피 브레이크',
    en: 'Coffee Break',
    desc: '커피 바를 클릭하여 신선한 커피를 내리거나 대기 중 커피 타임을 가져보세요.',
    enDesc: 'Click the Coffee Bar to brew fresh coffee or enjoy coffee time while idle.',
    guide: '오피스에 설치된 ☕ 커피 머신을 직접 클릭',
    enGuide: 'Click the ☕ Coffee Bar installed in the office',
    check: () => !!getQuest('coffee_break'),
  },
  {
    id: 'office_cat',
    cat: 'mastery',
    icon: '🐱',
    name: '집사의 탄생',
    en: 'Cat Butler',
    desc: '사무실 고양이 나비를 입양하고 캣타워 위의 나비를 쓰다듬어 보세요.',
    enDesc: 'Adopt office cat Nabi and pet her on the cat tower.',
    guide: '상점에서 캣타워 구매 ➔ 나비(🐱) 클릭',
    enGuide: 'Buy Cat Tower from shop ➔ Click Nabi (🐱)',
    check: () => !!getQuest('office_cat'),
  },
  {
    id: 'night_shift',
    cat: 'mastery',
    icon: '🌙',
    name: '열정의 야근러',
    en: 'Night Shift Legend',
    desc: '밤 10시 이후 야근 조명 아래에서 AI 에이전트와 작업을 완료해보세요.',
    enDesc: 'Complete a coding task with an AI agent after 10 PM under night shift lighting.',
    guide: '22:00 ~ 06:00 시간대에 세션 작업 완료',
    enGuide: 'Complete any task between 22:00 and 06:00',
    check: () => !!getQuest('night_shift'),
  },
  {
    id: 'console_jump',
    cat: 'onboarding',
    icon: '⚡',
    name: '스피드 콘솔 점프',
    en: 'Console Quick Jump',
    desc: '직원 책상 더블 클릭이나 [⚡ 콘솔 점프] 버튼, Alt+1~9 단축키로 터미널 창으로 즉시 점프해보세요.',
    enDesc: 'Jump to an agent\'s terminal window via double-click, [⚡ Console Jump] button, or Alt+1~9.',
    guide: '직원 상세에서 [⚡ 콘솔 점프] 누르거나 책상 더블 클릭',
    enGuide: 'Click [⚡ Console Jump] in detail panel or double-click desk',
    check: () => !!getQuest('console_jump'),
  },
  {
    id: 'shimeji_walk',
    cat: 'onboarding',
    icon: '🐾',
    name: '산책가',
    en: 'Office Walker',
    desc: '바탕화면 미니위젯에서 산책 모드를 켜서 직원이 화면을 자유롭게 걷게 해보세요.',
    enDesc: 'Turn on Walk mode in MiniWidget and watch your employee walk freely across the screen.',
    guide: '미니위젯 툴바에서 🐾 모드 메뉴 ➔ [산책 모드] 선택 또는 트레이 메뉴',
    enGuide: 'In MiniWidget toolbar click mode button ➔ select [Walk Mode] or via Tray',
    check: () => !!getQuest('shimeji_walk'),
  },
  {
    id: 'broadcast_lead',
    cat: 'development',
    icon: '📢',
    name: '전사 총지휘관',
    en: 'Fleet Commander',
    desc: '더보기(⋯) 메뉴의 📢 여러 직원에게 지시(단축키 B)로 한 번에 일을 시켜 보세요.',
    enDesc: 'Give several employees the same instruction from the More (⋯) menu or shortcut B.',
    guide: '더보기(⋯) 메뉴 ➔ [📢 여러 직원에게 지시] 또는 단축키 B 누르기',
    enGuide: 'More (⋯) menu ➔ [📢 Instruct several] or shortcut B',
    action: () => openBroadcastModal(),
    check: () => !!getQuest('broadcast_lead'),
  },
  {
    id: 'meeting_master',
    cat: 'development',
    icon: '🤝',
    name: '전략 회의 마스터',
    en: 'Meeting Master',
    desc: '사무실 캔버스에서 2명 이상의 AI 에이전트가 회의 테이블에서 협업하는 모습을 관측해보세요.',
    enDesc: 'Observe 2 or more AI agents collaborating at the office conference table.',
    guide: '2개 이상의 활성 세션을 유지하여 회의 협업 연출 관측',
    enGuide: 'Keep 2+ active sessions and watch meeting table collaboration',
    check: () => !!getQuest('meeting_master'),
  },
  {
    id: 'night_shift_guard',
    cat: 'mastery',
    icon: '🌙',
    name: '불야성 당직 수호자',
    en: 'Night Shift Guard',
    desc: '상단 🌙 야간 당직 모드를 활성화하고 아침 브리핑 요약 리포트를 확인해보세요.',
    enDesc: 'Activate 🌙 Night Shift Mode and review the morning briefing report summary.',
    guide: '상단 🌙 버튼 클릭 ➔ 야간 당직 모드 활성화',
    enGuide: 'Click 🌙 top button ➔ Turn on Night Shift mode',
    action: () => openNightShiftModal(),
    check: () => !!getQuest('night_shift_guard'),
  },
  {
    id: 'responsible_butler',
    cat: 'onboarding',
    icon: '🚽',
    name: '책임감 있는 집사의 첫걸음',
    en: 'Responsible Butler',
    desc: '고양이를 맞이하기 위한 필수품! [모래 화장실]과 [식기 & 물그릇]을 모두 구비해보세요.',
    enDesc: 'Prepare essential pet supplies: Litter Box and Food & Water Bowls.',
    guide: '상점 🪙 ➔ 모래 고양이 화장실 & 식기 세트 구매',
    enGuide: 'Shop 🪙 ➔ Buy Litter Box & Food Bowl set',
    action: () => openShopModal(),
    check: () => isFurnitureOwned('cat_litter_box') && isFurnitureOwned('cat_food_bowl'),
  },
  {
    id: 'first_cat_adopt',
    cat: 'onboarding',
    icon: '🐱',
    name: '새로운 털뭉치 가족',
    en: 'New Furry Family',
    desc: '상점에서 첫 고양이를 분양받아 사무실의 힐링 요정으로 맞이해보세요.',
    enDesc: 'Adopt your first office cat from the shop.',
    guide: '상점 🪙 ➔ 화장실·식기 준비 후 고양이 분양받기',
    enGuide: 'Shop 🪙 ➔ Adopt a cat after preparing essentials',
    action: () => openShopModal(),
    check: () => !!getAdoptedCatTypes().length,
  },
  {
    id: 'cat_purr_master',
    cat: 'development',
    icon: '💕',
    name: '골골송 마스터',
    en: 'Purr Master',
    desc: '사무실을 돌아다니는 고양이를 클릭하여 기분 좋게 10회 이상 쓰다듬어보세요.',
    enDesc: 'Pet roaming office cats 10+ times to make them purr.',
    guide: '오피스 캔버스 ➔ 돌아다니는 고양이 클릭하여 쓰다듬기',
    enGuide: 'Canvas ➔ Click roaming cat to pet',
    check: () => (officeCatState.pettedTotal || 0) >= 10,
  },
  {
    id: 'poop_cleaner',
    cat: 'development',
    icon: '🧹',
    name: '특급 환경미화 집사',
    en: 'Pro Poop Scooper',
    desc: '고양이 화장실의 맛동산과 감자(💩)를 클릭하여 깨끗하게 치워주고 코인을 획득해보세요.',
    enDesc: 'Scoop poop from the cat litter box to keep it clean and earn coins.',
    guide: '화장실에 💩 마크가 떴을 때 클릭하여 청소',
    enGuide: 'Click litter box when 💩 icon appears',
    check: () => (officeCatState.poopCleanedTotal || 0) >= 3,
  },
  {
    id: 'desk_invader',
    cat: 'mastery',
    icon: '🐾',
    name: '키보드 점령 사건',
    en: 'Keyboard Invader',
    desc: '고양이가 일하는 직원의 책상 위로 훌쩍 올라타 키보드를 밟는 모습을 관측해보세요.',
    enDesc: 'Observe a cat jumping on an employee desk and stepping on the keyboard.',
    guide: '고양이가 직원 책상 위로 올라가 낮잠을 자거나 장난칠 때 관측',
    enGuide: 'Watch cat climbing on employee desk',
    check: () => !!getQuest('desk_invader'),
  },
];

function isAchieved(ach, sessions) {
  if (getQuest(ach.id)) return true;
  if (ach.check.length === 0) return !!ach.check();
  return (sessions || []).some((s) => ach.check(s, getSessionStats(s)));
}

function calcSessionBadges(s) {
  if (!s) return [];
  const stats = getSessionStats(s);
  return ALL_ACHIEVEMENTS.map((ach) => {
    let unlocked = false;
    // 승진·누적 업적은 이 직원의 실적으로만 — 저장된 달성(getQuest)은 사무실 전체 것이라 다른 직원에게까지 붙는다
    if (ach.check.length > 0) unlocked = !!ach.check(s, stats);
    else unlocked = getQuest(ach.id) || !!ach.check();

    return {
      id: ach.id,
      cat: ach.cat,
      icon: ach.icon,
      name: T(ach.name, ach.en),
      desc: T(ach.desc, ach.enDesc),
      guide: T(ach.guide, ach.enGuide),
      tip: unlocked
        ? `${T('✓ [달성 완료]', '✓ [Unlocked]')} ${T(ach.desc, ach.enDesc)}`
        : `${T('🔒 [도전 과제]', '🔒 [Challenge]')} ${T(ach.desc, ach.enDesc)} (💡 ${T(ach.guide, ach.enGuide)})`,
      unlocked,
    };
  });
}

function initWhiteboardModal() {
  if (!whiteboardModalEl) return;
  $('wbClose')?.addEventListener('click', closeWhiteboardModal);
  whiteboardModalEl.addEventListener('click', (e) => {
    if (e.target === whiteboardModalEl) closeWhiteboardModal();
  });
}

const achieveModalEl = $('achieveModal');
let achieveCurTab = 'badges';
let achieveCurCat = 'all';
let achieveHideDone = store.get('ac_hide_done', false);

function openAchieveModal(tab) {
  if (!achieveModalEl) return;
  if (tab) achieveCurTab = tab;
  achieveModalEl.hidden = false;
  renderAchieveModal();
}

function closeAchieveModal() {
  if (!achieveModalEl) return;
  achieveModalEl.hidden = true;
}


// ── 🕹️ 8비트 버그 퇴치 아케이드 미니게임 시스템 (v1.9.4) ──
let arcadeGameState = {
  running: false,
  timer: 30,
  score: 0,
  combo: 0,
  bugs: [],
  timerInterval: null,
  animId: null
};

function openArcadeModal() {
  const modal = $('arcadeModal');
  if (!modal) return;
  modal.hidden = false;
  $('arcadeHighScore').textContent = store.get('arcadeHighScore', 0);
  $('arcadeScore').textContent = '0';
  $('arcadeCombo').textContent = '0';
  $('arcadeTimer').textContent = '30';
  $('arcadeOverlay').hidden = false;
  $('arcadeMsgTitle').textContent = T('👾 버그 사냥 준비!', '👾 Ready to Hunt Bugs!');
  $('arcadeMsgDesc').textContent = T('30초 동안 날아다니는 버그(🐛 일반 10점, 🪲 메모리 20점, 👾 크리티컬 50점)를 클릭하세요.', 'Click flying bugs (🐛 Common 10, 🪲 Leak 20, 👾 Critical 50) in 30s!');
  $('arcadeStartBtn').textContent = T('🎮 게임 시작', '🎮 Start Game');
  drawArcadeScreen();
}

function closeArcadeModal() {
  stopArcadeGame();
  const modal = $('arcadeModal');
  if (modal) modal.hidden = true;
}

function startArcadeGame() {
  const canvas = $('arcadeCanvas');
  if (!canvas) return;
  stopArcadeGame();
  $('arcadeOverlay').hidden = true;

  arcadeGameState.running = true;
  arcadeGameState.timer = 30;
  arcadeGameState.score = 0;
  arcadeGameState.combo = 0;
  arcadeGameState.bugs = [];
  arcadeGameState.particles = [];

  $('arcadeScore').textContent = '0';
  $('arcadeCombo').textContent = '0';
  $('arcadeTimer').textContent = '30';

  for (let i = 0; i < 4; i++) spawnArcadeBug();

  arcadeGameState.timerInterval = setInterval(() => {
    arcadeGameState.timer--;
    $('arcadeTimer').textContent = arcadeGameState.timer;
    if (arcadeGameState.timer <= 0) {
      endArcadeGame();
    }
  }, 1000);

  function loop() {
    if (!arcadeGameState.running) return;
    updateArcadeGame();
    drawArcadeScreen();
    arcadeGameState.animId = requestAnimationFrame(loop);
  }
  arcadeGameState.animId = requestAnimationFrame(loop);
}

function stopArcadeGame() {
  arcadeGameState.running = false;
  if (arcadeGameState.timerInterval) clearInterval(arcadeGameState.timerInterval);
  if (arcadeGameState.animId) cancelAnimationFrame(arcadeGameState.animId);
}

function spawnArcadeBug() {
  const canvas = $('arcadeCanvas');
  if (!canvas) return;
  const w = canvas.width, h = canvas.height;
  const rand = Math.random();
  let type = 'common', points = 10, icon = '🐛', radius = 18, speed = 1.6;
  if (rand > 0.85) {
    type = 'critical'; points = 50; icon = '👾'; radius = 24; speed = 3.0;
  } else if (rand > 0.60) {
    type = 'leak'; points = 20; icon = '🪲'; radius = 20; speed = 2.2;
  }
  arcadeGameState.bugs.push({
    x: 20 + Math.random() * (w - 40),
    y: 20 + Math.random() * (h - 40),
    vx: (Math.random() - 0.5) * speed * 2,
    vy: (Math.random() - 0.5) * speed * 2,
    type, points, icon, radius,
    wobble: Math.random() * 10
  });
}

function updateArcadeGame() {
  const canvas = $('arcadeCanvas');
  if (!canvas) return;
  const w = canvas.width, h = canvas.height;

  if (arcadeGameState.bugs.length < 5 && Math.random() < 0.04) {
    spawnArcadeBug();
  }

  for (const b of arcadeGameState.bugs) {
    b.x += b.vx;
    b.y += b.vy;
    b.wobble += 0.08;
    if (b.x < b.radius || b.x > w - b.radius) b.vx *= -1;
    if (b.y < b.radius || b.y > h - b.radius) b.vy *= -1;
  }
}

function drawArcadeScreen() {
  const canvas = $('arcadeCanvas');
  if (!canvas) return;
  const aCtx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;

  // Retro cyber grid background
  aCtx.fillStyle = '#060a14';
  aCtx.fillRect(0, 0, w, h);

  aCtx.strokeStyle = 'rgba(34, 197, 94, 0.08)';
  aCtx.lineWidth = 1;
  for (let x = 0; x < w; x += 20) {
    aCtx.beginPath(); aCtx.moveTo(x, 0); aCtx.lineTo(x, h); aCtx.stroke();
  }
  for (let y = 0; y < h; y += 20) {
    aCtx.beginPath(); aCtx.moveTo(0, y); aCtx.lineTo(w, y); aCtx.stroke();
  }

  // Draw bugs
  aCtx.textAlign = 'center';
  aCtx.textBaseline = 'middle';
  for (const b of arcadeGameState.bugs) {
    aCtx.font = `${b.radius * 1.6}px sans-serif`;
    aCtx.fillText(b.icon, b.x, b.y);
  }
}

function onArcadeCanvasClick(e) {
  if (!arcadeGameState.running) return;
  const canvas = $('arcadeCanvas');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const clickX = (e.clientX - rect.left) * scaleX;
  const clickY = (e.clientY - rect.top) * scaleY;

  let hitIndex = -1;
  for (let i = arcadeGameState.bugs.length - 1; i >= 0; i--) {
    const b = arcadeGameState.bugs[i];
    const dist = Math.hypot(b.x - clickX, b.y - clickY);
    if (dist <= b.radius * 1.3) {
      hitIndex = i;
      break;
    }
  }

  if (hitIndex >= 0) {
    const b = arcadeGameState.bugs[hitIndex];
    arcadeGameState.bugs.splice(hitIndex, 1);
    arcadeGameState.combo++;
    const comboMultiplier = Math.min(5, Math.floor(arcadeGameState.combo / 3) + 1);
    const added = b.points * comboMultiplier;
    arcadeGameState.score += added;
    $('arcadeScore').textContent = arcadeGameState.score;
    $('arcadeCombo').textContent = arcadeGameState.combo;
    playRetroSound('coin', true);
    spawnArcadeBug();
  } else {
    arcadeGameState.combo = 0;
    $('arcadeCombo').textContent = '0';
  }
}

function endArcadeGame() {
  stopArcadeGame();
  const score = arcadeGameState.score;
  const oldHigh = store.get('arcadeHighScore', 0);
  if (score > oldHigh) {
    store.set('arcadeHighScore', score);
    $('arcadeHighScore').textContent = score;
  }
  if (score >= 300) markQuest('arcade_master');

  // Daily arcade reward
  const today = getTodayDateStr();
  const lastPlay = store.get('arcadeLastRewardDate', '');
  let rewardCoins = 0;
  if (lastPlay !== today && score >= 100) {
    store.set('arcadeLastRewardDate', today);
    rewardCoins = score >= 500 ? 50 : (score >= 300 ? 30 : 15);
    addCoins(rewardCoins, T('오락실 일일 랭킹 보너스', 'Arcade Daily Bonus'));
    playRetroSound('done');
  }

  $('arcadeOverlay').hidden = false;
  $('arcadeMsgTitle').textContent = T(`🎉 게임 종료! ${score}점 달성`, `🎉 Game Over! ${score} pts`);
  $('arcadeMsgDesc').textContent = rewardCoins > 0
    ? T(`축하합니다! 일일 랭킹 보너스로 +${rewardCoins}🪙 획득!`, `Congrats! Earned +${rewardCoins}🪙 daily bonus!`)
    : T(`수고하셨습니다!`, `Great work!`);
  $('arcadeStartBtn').textContent = T('🔄 다시 도전하기', '🔄 Play Again');
}


// ── 📊 연말 결산 — PC 의 날짜별 장부(year.json)로 만든다. 휴대폰에는 장부를 올리지 않는다 ──
let yearLog = null;   // { days: [{ date, work, prompts, night, tools, out }], talks: { 2026: n } } — 날짜 순

function openWrappedModal() {
  $('wrappedModal').hidden = false;
  if (host && !REMOTE && !DEMO) send({ cmd: 'year' });
  else if (DEMO) yearLog = demoYear();
  renderWrappedReport();
}

function closeWrappedModal() {
  $('wrappedModal').hidden = true;
}

function onYear(m) {
  yearLog = { days: m.days || [], talks: m.talks || {}, failed: !m.days };
  if (!$('wrappedModal').hidden) renderWrappedReport();
}

/** 한 해의 합계. 1월에는 지난해 기록이 있으면 지난해 것을 보여 준다. */
function sumYear() {
  const t = new Date(), all = yearLog.days, has = (y) => all.some((d) => d.date.startsWith(y + '-') && d.prompts);
  const year = t.getMonth() === 0 && has(t.getFullYear() - 1) ? t.getFullYear() - 1 : t.getFullYear();
  const days = all.filter((d) => d.date.startsWith(year + '-')), on = days.filter((d) => d.prompts);
  const sum = (k) => days.reduce((n, d) => n + d[k], 0);
  let run = 0, streak = 0, prev = 0;
  for (const d of on) {
    const n = Math.round(Date.parse(d.date + 'T00:00:00Z') / 864e5);
    run = n === prev + 1 ? run + 1 : 1;
    prev = n;
    streak = Math.max(streak, run);
  }
  const months = Array(12).fill(0);
  for (const d of days) months[Number(d.date.slice(5, 7)) - 1] += d.work;
  return { year, since: on[0]?.date, days: on.length, streak, months, work: sum('work'), prompts: sum('prompts'), night: sum('night'), tools: sum('tools'), out: sum('out'),
    talks: yearLog.talks[year] || 0, busy: on.reduce((a, d) => (!a || d.work > a.work ? d : a), null) };
}

function yearTitle(y, cats) {
  if (y.prompts >= 30 && y.night / y.prompts >= 0.4) return T('🌙 야행성 사무실 지기', '🌙 Night Owl of the Office');
  if (y.streak >= 14) return T('🔥 쉬지 않는 개근왕', '🔥 Perfect Attendance');
  if (cats >= 3) return T('🐱 고양이 집사 겸 사장', '🐱 Boss and Cat Butler');
  if (y.prompts >= 30 && y.tools / y.prompts >= 25) return T('🛠️ 일 맡기기의 달인', '🛠️ Master Delegator');
  if (y.prompts >= 500) return T('⚡ 지시의 장인', '⚡ Prompt Artisan');
  return T('🏢 우리 사무실 사장님', '🏢 Head of the Office');
}

const fmtMonthDay = (date) => { const [, m, d] = date.split('-').map(Number); return T(`${m}월 ${d}일`, `${m}/${d}`); };

/** 근무 시간은 '일'로 넘기지 않고 시간으로만("33시간"). */
const fmtWorkHours = (ms) => (ms < 60e3 ? T('0분', '0m') : ms < 3600e3 ? fmtDur(ms) : T(`${Math.round(ms / 3600e3).toLocaleString()}시간`, `${Math.round(ms / 3600e3).toLocaleString()}h`));

function renderWrappedReport() {
  const grid = $('wrappedGrid'), months = $('wrappedMonths'), copy = $('wrappedCopyBtn'), title = $('wrappedDevTitle');
  const empty = (msg) => { grid.replaceChildren(); months.replaceChildren(); copy.hidden = true; $('wrappedSince').textContent = ''; title.textContent = msg; };
  $('wrappedTitle').textContent = T('📊 연말 결산', '📊 Year in Review');
  if (REMOTE) return empty(T('연말 결산은 PC에서 볼 수 있어요', 'Open the year in review on your PC'));
  if (!yearLog) return empty(T('한 해 기록을 세는 중…', 'Counting your year…'));
  if (yearLog.failed) return empty(T('기록을 읽지 못했어요. 다시 열어 주세요', "Couldn't read the records. Please open this again"));
  const y = sumYear();
  if (!y.days) return empty(T('아직 센 기록이 없어요', 'Nothing counted yet'));

  const cats = officeCatState.adoptedCats?.length || 0, sessions = data.sessions || [];
  const done = ALL_ACHIEVEMENTS.filter((a) => isAchieved(a, sessions)).length;
  const num = (n, ko, en = '') => T(`${n.toLocaleString()}${ko}`, `${n.toLocaleString()}${en}`);
  const hero = yearTitle(y, cats);
  $('wrappedTitle').textContent = T(`📊 ${y.year}년 연말 결산`, `📊 ${y.year} in Review`);
  $('wrappedSince').textContent = T(`${fmtMonthDay(y.since)}부터 이 PC에 남은 기록으로 셌어요`, `Counted from records on this PC since ${fmtMonthDay(y.since)}`);
  title.textContent = hero;
  const stats = [
    [fmtWorkHours(y.work), T('직원들이 일한 시간', 'Time worked by employees')],
    [num(y.prompts, '번'), T('내린 지시', 'Instructions')],
    [num(y.talks, '개'), T('함께한 대화', 'Conversations')],
    [num(y.days, '일'), T('일한 날', 'Days worked')],
    [num(y.streak, '일', y.streak === 1 ? ' day' : ' days'), T('가장 길게 이어 일한 날', 'Longest streak')],
    [fmtMonthDay(y.busy.date), T('가장 바빴던 날', 'Busiest day'), fmtWorkHours(y.busy.work)],
    [num(y.tools, '번'), T('도구를 쓴 횟수', 'Tool uses')],
    [fmtTok(y.out), T('Claude가 쓴 토큰', 'Tokens written by Claude')],
    [num(done, '개'), T('달성한 도전 과제', 'Achievements')],
  ];
  grid.replaceChildren(...stats.map(([val, lbl, more]) => {
    const card = elem('div', 'wrapped-stat-card');
    card.append(elem('div', 'wrapped-stat-val', val), elem('div', 'wrapped-stat-lbl', lbl), elem('div', 'wrapped-stat-sub', more || ''));
    return card;
  }));

  const top = Math.max(...y.months);
  months.setAttribute('aria-label', T('달마다 일한 시간', 'Time worked by month'));
  months.replaceChildren(...y.months.map((ms, i) => {
    const col = elem('div', 'wr-month' + (ms && ms === top ? ' top' : '')), bar = elem('i');
    bar.style.height = (ms ? Math.max(4, Math.round(80 * ms / top)) : 2) + 'px';
    col.title = `${T(`${i + 1}월`, `Month ${i + 1}`)} · ${ms ? fmtWorkHours(ms) : T('기록 없음', 'no records')}`;
    col.append(bar, elem('span', '', T(`${i + 1}월`, String(i + 1))));
    return col;
  }));
  copy.hidden = false;
  copy.onclick = () => {
    const text = [`${$('wrappedTitle').textContent} — ${hero}`, ...stats.map(([val, lbl, more]) => `- ${lbl}: ${val}${more ? ` (${more})` : ''}`), 'https://github.com/jibong614/claude-pixel-office'].join('\n');
    navigator.clipboard?.writeText(text).then(() => showToast(T('📋 연말 결산을 복사했어요', '📋 Year in review copied'), '📋')).catch(() => {});
  };
}

/** 견본: 9월부터 오늘까지 평일 위주로 일한 해. */
function demoYear() {
  const days = [], y = new Date().getFullYear(), end = Date.now();
  for (let t = Date.UTC(y, new Date().getMonth() >= 9 ? 8 : 0, 1), i = 0; t <= end; t += 864e5, i++) {
    const wd = new Date(t).getUTCDay(), k = (i * 37) % 11;
    if (wd === 0 || (wd === 6 && k > 3)) continue;
    days.push({ date: new Date(t).toISOString().slice(0, 10), work: (2 + k) * 36e5, prompts: 8 + k * 3, night: k > 7 ? 5 : 1, tools: 120 + k * 40, out: 90000 + k * 21000 });
  }
  return { days, talks: { [y]: 64 } };
}

function openShopModal() {
  if (!shopModalEl) return;
  shopModalEl.hidden = false;
  if (!settingsEl.hidden) setSettingsOpen(false);
  updateCoinDisplay();
  renderShopModal();
}

function closeShopModal() {
  if (!shopModalEl) return;
  shopModalEl.hidden = true;
}

// ── 🐾 상점 고양이 16x16 픽셀아트 아이콘 렌더러 (v1.9.7) ──
function createCatPixelIcon(breedId) {
  const cvs = document.createElement('canvas');
  cvs.width = 32;
  cvs.height = 32;
  cvs.className = 'cat-pixel-icon-canvas';
  const ctx = cvs.getContext('2d');
  if (!ctx) return cvs;

  const breed = CAT_BREEDS[breedId] || CAT_BREEDS.cheese;
  const pal = breed.palette;

  const base = pal.base;
  const dark = pal.dark;
  const white = pal.white || '#ffffff';
  const nose = pal.nose || '#f472b6';
  const eye = pal.eye || '#10b981';
  const eyeR = pal.eyeR || eye;
  const ear = pal.ear || '#f43f5e';

  // 16x16 그리드, 2배 스케일 렌더링 (각 도트 = 2x2)
  const p = (x, y, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x * 2, y * 2, 2, 2);
  };
  const r = (x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x * 2, y * 2, w * 2, h * 2);
  };

  // 귀 (Ears)
  p(4, 2, base);
  r(3, 3, 3, 1, base);
  r(3, 4, 3, 2, base);
  p(4, 4, ear);

  p(11, 2, base);
  r(10, 3, 3, 1, base);
  r(10, 4, 3, 2, base);
  p(11, 4, ear);

  // 머리 기본 형태 (Head base)
  r(4, 5, 8, 9, base);
  r(3, 6, 10, 7, base);

  // 품종별 고유 털 무늬 (Breed Markings)
  if (breedId === 'cheese') {
    r(7, 5, 2, 3, dark);
    p(5, 6, dark);
    p(10, 6, dark);
    p(3, 9, dark);
    p(12, 9, dark);
    r(6, 10, 4, 3, white);
  } else if (breedId === 'tuxedo') {
    r(6, 10, 4, 4, white);
    r(7, 9, 2, 1, white);
  } else if (breedId === 'calico') {
    r(3, 3, 3, 6, '#1f2937');
    p(4, 4, ear);
    r(10, 3, 3, 6, '#ea580c');
    p(11, 4, ear);
    r(6, 10, 4, 3, white);
  } else if (breedId === 'white') {
    r(4, 12, 8, 2, '#e2e8f0');
    r(5, 10, 6, 3, '#ffffff');
  } else if (breedId === 'mackerel') {
    r(7, 5, 2, 3, dark);
    p(5, 6, dark);
    p(10, 6, dark);
    p(3, 9, dark);
    p(12, 9, dark);
    r(6, 10, 4, 3, white);
  } else if (breedId === 'russian_blue') {
    r(4, 12, 8, 2, dark);
    r(6, 10, 4, 3, '#94a3b8');
  }

  // 눈 및 하이라이트 (Eyes & pupil shine)
  p(5, 8, eye);
  p(10, 8, eyeR);
  p(5, 7, '#ffffff');
  p(10, 7, '#ffffff');

  // 코 (Nose)
  r(7, 10, 2, 1, nose);

  // 수염 (Whiskers)
  const wColor = (breedId === 'tuxedo' || breedId === 'mackerel' || breedId === 'russian_blue') ? '#ffffff' : '#cbd5e1';
  r(1, 9, 2, 1, wColor);
  r(1, 11, 2, 1, wColor);
  r(13, 9, 2, 1, wColor);
  r(13, 11, 2, 1, wColor);

  return cvs;
}

function renderShopModal() {
  if (!shopGridEl) return;
  shopGridEl.replaceChildren();
  const owned = getOwnedFurniture();
  const coins = getCoins();
  const hasEssentials = isFurnitureOwned('cat_litter_box') && isFurnitureOwned('cat_food_bowl');

  let lastGroup = '';
  for (const item of SHOP_ITEMS) {
    if (item.catGroup !== lastGroup) {
      lastGroup = item.catGroup;
      const header = elem('div', 'shop-section-header');
      if (item.catGroup === 'pet' || item.catGroup === 'cat') {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🐾 고양이 입양 & 필수 용품', '🐾 Cat Adoption & Essentials'));
        const note = elem('div', 'shop-section-note', T('※ 고양이를 분양받으려면 [모래 화장실 🚽]과 [식기 🥣]를 먼저 구비해야 합니다.', '※ Must prepare Litter Box 🚽 & Food Bowl 🥣 before adopting a cat.'));
        left.append(title, note);
        header.append(left);
      } else if (item.catGroup === 'treat') {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🍖 고양이 간식 & 힐링 아이템', '🍖 Cat Treats & Play Items'));
        const note = elem('div', 'shop-section-note', T('반려묘를 위한 프리미엄 간식과 힐링 소모품입니다.', 'Special treats and consumable gifts for your office cats.'));
        left.append(title, note);
        header.append(left);
      } else if (item.catGroup === 'theme') {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🎨 사무실 인테리어 테마', '🎨 Office Themes'));
        const note = elem('div', 'shop-section-note', T('사무실 벽지와 바닥, 분위기를 완전히 새롭게 탈바꿈합니다.', 'Transform the office walls, floor, and atmosphere.'));
        left.append(title, note);
        header.append(left);
      } else if (item.catGroup === 'seasonal') {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🎄 겨울 & 크리스마스 시즌 한정', '🎄 Winter & Holiday Specials'));
        const note = elem('div', 'shop-section-note', T('포근한 연말 분위기를 더해주는 시즌 한정 데코레이션입니다.', 'Limited-edition decorations for the cozy holiday season.'));
        left.append(title, note);
        header.append(left);
      } else if (false) {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🐾 고양이 입양 & 필수 용품', '🐾 Cat Adoption & Essentials'));
        const note = elem('div', 'shop-section-note', T('※ 고양이를 분양받으려면 [모래 화장실 🚽]과 [식기 🥣]를 먼저 구비해야 합니다.', '※ Must prepare Litter Box 🚽 & Food Bowl 🥣 before adopting a cat.'));
        left.append(title, note);

        const adoptedList = officeCatState.adoptedCats || [];
        if (adoptedList.length > 0 && !REMOTE) {
          const anyActive = adoptedList.some((t) => isCatActive(t));
          const masterBtn = elem('button', 'shop-batch-toggle-btn', anyActive ? T('💤 고양이 전체 휴식', '💤 Rest All Cats') : T('🐾 고양이 전체 활동', '🐾 Activate All Cats'));
          masterBtn.type = 'button';
          masterBtn.title = anyActive ? T('모든 고양이를 쉬게 하여 사무실을 비웁니다', 'Send all cats to rest') : T('모든 고양이를 다시 사무실로 불러옵니다', 'Call all cats back to office');
          masterBtn.addEventListener('click', () => {
            if (anyActive) {
              officeCatState.disabledCats = [...adoptedList];
              showToast(T('💤 모든 고양이가 휴식 모드로 들어갔습니다.', '💤 All cats are resting.'), '💤');
              playRetroSound('click');
            } else {
              officeCatState.disabledCats = [];
              store.set('showCats', true);
              showToast(T('🐾 모든 고양이가 사무실로 돌아왔습니다! 💕', '🐾 All cats returned to office! 💕'), '🐱');
              playRetroSound('cat');
            }
            saveOfficeCatState();
            if (!REMOTE) shareToApp();
            renderShopModal();
            refreshSettings();
          });
          header.append(left, masterBtn);
        } else {
          header.append(left);
        }
      } else {
        const left = elem('div', 'shop-section-title-wrap');
        const title = elem('div', '', T('🛋️ 오피스 가구 & 휴게 시설', '🛋️ Office Decor & Lounge'));
        const note = elem('div', 'shop-section-note', T('사무실을 아늑하고 생산적인 공간으로 꾸며보세요. (자유롭게 배치/보관 가능)', 'Make your office cozy and productive. (Freely place or store items)'));
        left.append(title, note);

        const decorOwned = owned.filter((id) => !SHOP_ITEMS.find((it) => it.id === id)?.catType);
        if (decorOwned.length > 0 && !REMOTE) {
          const btnGroup = elem('div', 'shop-preset-wrap');

          const btnOffice = elem('button', 'shop-preset-btn', T('🏢 오피스 세트', '🏢 Office Preset'));
          btnOffice.type = 'button';
          btnOffice.title = T('일반 사무실 인테리어(커피머신·자판기·소파 등) 위주로 깔끔하게 배치합니다', 'Place standard office decor');
          btnOffice.addEventListener('click', () => {
            const catPlay = ['cat_wheel', 'cat_tunnel', 'cat_tower', 'cat_box', 'cat_scratch_post'];
            setDisabledFurniture(decorOwned.filter((id) => catPlay.includes(id)));
            store.set('showFurniture', true);
            showToast(T('🏢 오피스 세트로 테마를 변경했습니다.', '🏢 Switched to Office preset.'), '🏢');
            playRetroSound('buy');
            renderShopModal();
            refreshSettings();
          });

          const btnCat = elem('button', 'shop-preset-btn', T('🐱 냥이 카페 세트', '🐱 Cat Cafe Preset'));
          btnCat.type = 'button';
          btnCat.title = T('고양이 놀이기구와 휴식 가구 위주로 아늑하게 배치합니다', 'Place cat playground & lounge');
          btnCat.addEventListener('click', () => {
            const officeHeavy = ['arcade_cabinet', 'server_rack', 'neon_sign', 'aquarium', 'tech_bookshelf', 'turntable'];
            setDisabledFurniture(decorOwned.filter((id) => officeHeavy.includes(id)));
            store.set('showFurniture', true);
            showToast(T('🐱 냥이 카페 세트로 테마를 변경했습니다.', '🐱 Switched to Cat Cafe preset.'), '🐱');
            playRetroSound('cat');
            renderShopModal();
            refreshSettings();
          });

          const btnAll = elem('button', 'shop-preset-btn', T('✨ 풀 세트', '✨ Place All'));
          btnAll.type = 'button';
          btnAll.title = T('보유한 모든 가구를 사무실에 가득 배치합니다', 'Place all owned furniture');
          btnAll.addEventListener('click', () => {
            setDisabledFurniture([]);
            store.set('showFurniture', true);
            showToast(T('✨ 모든 가구를 배치했습니다!', '✨ All furniture placed!'), '✨');
            playRetroSound('buy');
            renderShopModal();
            refreshSettings();
          });

          const btnMinimal = elem('button', 'shop-preset-btn', T('📦 미니멀 (모두 비우기)', '📦 Store All'));
          btnMinimal.type = 'button';
          btnMinimal.title = T('모든 가구를 보관함에 넣어 책상만 남깁니다', 'Store all into inventory');
          btnMinimal.addEventListener('click', () => {
            setDisabledFurniture(decorOwned);
            showToast(T('📦 모든 가구를 보관함에 정리했습니다.', '📦 All furniture stored.'), '📦');
            playRetroSound('click');
            renderShopModal();
            refreshSettings();
          });

          btnGroup.append(btnOffice, btnCat, btnAll, btnMinimal);
          header.append(left, btnGroup);
        } else {
          header.append(left);
        }
      }
      shopGridEl.append(header);
    }

    const isCat = !!item.catType;
    const isAdopted = isCat && (officeCatState.adoptedCats || []).includes(item.catType);
    const isOwned = !isCat && owned.includes(item.id);
    const hasReqs = !item.reqItems || item.reqItems.every((r) => owned.includes(r));
    const canAfford = coins >= item.price;

    const card = elem('div', `shop-card ${isOwned || isAdopted ? 'owned' : ''} ${!isAdopted && !hasReqs ? 'locked' : ''}`);

    const top = elem('div', 'shop-card-top');
    let icon;
    if (isCat && item.catType && CAT_BREEDS[item.catType]) {
      icon = elem('div', 'shop-card-icon shop-card-cat-icon');
      icon.append(createCatPixelIcon(item.catType));
    } else {
      icon = elem('div', 'shop-card-icon', item.icon);
    }
    const info = elem('div', 'shop-card-info');

    if (isCat && !isAdopted) {
      if (!hasReqs) {
        const pill = elem('div', 'shop-req-pill', T('⚠️ 필수조건: 화장실 🚽 & 식기 🥣 필요', '⚠️ Needs: Litter Box 🚽 & Food Bowl 🥣'));
        info.append(pill);
      } else {
        const pill = elem('div', 'shop-ready-pill', T('✨ 🍼 아깽이로 입양 준비 완료!', '✨ Ready to Adopt as 🍼 Kitten!'));
        info.append(pill);
      }
    }

    const name = elem('div', 'shop-card-name', T(item.name, item.enName));
    const desc = elem('div', 'shop-card-desc', T(item.desc, item.enDesc));
    info.append(name, desc);

    if (isCat && isAdopted) {
      const stage = getCatGrowthStage(item.catType);
      const stageName = getCatGrowthStageName(stage);
      const days = getCatAgeDays(item.catType);
      const stagePill = elem('div', 'shop-stage-pill');
      stagePill.title = T('클릭 시 성장 단계를 직접 변경할 수 있습니다 (아깽이 ⇄ 캣초딩 ⇄ 성묘)', 'Click to switch growth stage directly');
      let stageDetail = '';
      if (stage === 'baby') {
        stageDetail = T(` (Day ${days} · 60일차에 ⚡ 캣초딩)`, ` (Day ${days} · 60d to ⚡ Junior)`);
      } else if (stage === 'junior') {
        stageDetail = T(` (Day ${days} · 120일차에 👑 성묘)`, ` (Day ${days} · 120d to 👑 Adult)`);
      } else {
        stageDetail = T(` (Day ${days} · 완성형 🐾)`, ` (Day ${days} · Complete 🐾)`);
      }
      stagePill.innerHTML = `<span>${stageName}${stageDetail}</span> <span class="shop-stage-cycle-icon">🔄</span>`;
      if (!REMOTE) {
        stagePill.addEventListener('click', (e) => {
          e.stopPropagation();
          const nextStage = stage === 'baby' ? 'junior' : stage === 'junior' ? 'adult' : 'baby';
          setCatGrowthStage(item.catType, nextStage);
        });
      }
      info.append(stagePill);
    }

    top.append(icon, info);

    const foot = elem('div', 'shop-card-foot');
    const price = elem('div', 'shop-price', item.price > 0 ? T(`🪙 ${item.price} 코인`, `🪙 ${item.price} coins`) : T('무료 (기본 제공)', 'Free (Default)'));
    const btn = elem('button', `shop-btn ${isOwned || isAdopted ? 'owned' : ''}`);
    btn.type = 'button';

    if (isAdopted) {
      const active = isCatActive(item.catType);
      card.classList.toggle('placed', active);
      card.classList.toggle('stored', !active);
      btn.classList.toggle('placed', active);
      btn.classList.toggle('stored', !active);
      if (REMOTE) {
        setPixelContent(btn, active ? T('🐾 활동 중', '🐾 Active') : T('💤 휴식 중', '💤 Resting'));
        btn.disabled = true;
      } else {
        if (active) {
          setPixelContent(btn, T('🐾 활동 중 (휴식하기)', '🐾 Active (Rest)'));
          btn.title = T('클릭 시 고양이가 방에서 휴식을 취합니다 (사무실 숨김)', 'Click to let cat rest (hide from office)');
        } else {
          setPixelContent(btn, T('💤 휴식 중 (활동하기)', '💤 Resting (Activate)'));
          btn.title = T('클릭 시 고양이가 다시 사무실로 나와 활동합니다', 'Click to let cat roam office');
        }
        btn.disabled = false;
        btn.addEventListener('click', () => {
          toggleCatActive(item.catType, !active);
        });
      }
    } else if (item.catGroup === 'theme') {
      const currentTheme = store.get('officeTheme', 'default');
      const themeId = item.id.replace('theme_', '');
      if (isOwned) {
        if (currentTheme === themeId) {
          setPixelContent(btn, T('✅ 적용 중', '✅ Active'));
          btn.disabled = true;
        } else {
          setPixelContent(btn, T('🎨 테마 적용', '🎨 Apply'));
          btn.disabled = false;
          btn.addEventListener('click', () => setOfficeTheme(themeId));
        }
      } else {
        btn.textContent = canAfford ? T('테마 구매', 'Buy Theme') : T('코인 부족', 'Need Coins');
        btn.disabled = !canAfford;
        btn.addEventListener('click', () => buyFurniture(item.id));
      }
    } else if (item.catGroup === 'treat') {
      const treats = store.get('officeTreats', { churu: 0, catnip: 0 });
      const treatType = item.id.replace('cat_', '');
      const count = treats[treatType] || 0;
      price.textContent = T(`🪙 ${item.price} 코인 (보유: ${count}개)`, `🪙 ${item.price} coins (you have ${count})`);
      if (count > 0) {
        setPixelContent(btn, T(`😋 급여하기 (${count}개)`, `Feed (${count})`));
        btn.disabled = false;
        btn.addEventListener('click', () => feedCatTreat(treatType));
      } else {
        btn.textContent = canAfford ? T('간식 구매', 'Buy Treat') : T('코인 부족', 'Need Coins');
        btn.disabled = !canAfford;
        btn.addEventListener('click', () => {
          if (spendCoins(item.price)) {
            treats[treatType] = (treats[treatType] || 0) + 1;
            store.set('officeTreats', treats);
            playRetroSound('buy');
            showToast(T(`🛍️ "${item.name}"을(를) 구매했습니다!`, `Purchased "${item.enName}"!`), '🛍️');
            renderShopModal();
          }
        });
      }
    } else if (isOwned) {
      const placed = isFurniturePlaced(item.id);
      card.classList.toggle('placed', placed);
      card.classList.toggle('stored', !placed);
      btn.classList.toggle('placed', placed);
      btn.classList.toggle('stored', !placed);
      if (REMOTE) {
        setPixelContent(btn, placed ? T('🛋️ 배치 중', '🛋️ Placed') : T('📦 보관함', '📦 Stored'));
        btn.disabled = true;
      } else {
        if (placed) {
          setTwoLine(btn, T('🛋️ 배치 중 (보관하기)', '🛋️ Placed (Store)'));
          btn.title = T('클릭 시 가구를 보관함에 넣습니다 (사무실에서 치움)', 'Click to store in inventory (hide from office)');
        } else {
          setTwoLine(btn, T('📦 보관함 (배치하기)', '📦 Stored (Place)'));
          btn.title = T('클릭 시 가구를 사무실에 다시 배치합니다', 'Click to place in office');
        }
        btn.disabled = false;
        btn.addEventListener('click', () => {
          toggleFurniturePlaced(item.id, !placed);
        });
      }
    } else if (REMOTE) {
      btn.textContent = T('PC에서 구매 가능', 'Buy on PC');
      btn.disabled = true;
    } else if (isCat && !hasReqs) {
      setPixelContent(btn, T('🔒 화장실·식기 필요', '🔒 Needs Essentials'));
      btn.disabled = true;
      btn.title = T('고양이를 맞이하려면 먼저 [모래 화장실 🚽]과 [식기 & 물그릇 🥣]을 구매해주세요!', 'Please buy the Litter Box and Food Bowl first!');
    } else {
      btn.textContent = canAfford ? (isCat ? T('🍼 아깽이 분양받기', 'Adopt 🍼 Kitten') : T('구매하기', 'Buy')) : T('코인 부족', 'Need Coins');
      btn.disabled = !canAfford;
      btn.addEventListener('click', () => {
        buyFurniture(item.id);
      });
    }

    if (isCat && isAdopted) {
      const currentPrimary = getPrimaryCatType();
      const isPrimary = (currentPrimary === item.catType) && isCompanionCatEnabled();
      const btnPrimary = elem('button', `shop-action-btn btn-primary-cat ${isPrimary ? 'active' : ''}`);
      btnPrimary.type = 'button';
      if (isPrimary) {
        setPixelContent(btnPrimary, T('⭐ 대표 고양이 (적용 중)', '⭐ Companion (Active)'));
        btnPrimary.title = T('현재 미니위젯과 산책 모드에 함께하는 대표 고양이입니다', 'Currently set as primary companion cat');
        btnPrimary.disabled = true;
      } else {
        setPixelContent(btnPrimary, T('☆ 대표 지정', '☆ Set Companion'));
        btnPrimary.title = T('이 고양이를 미니위젯과 산책 모드의 대표 고양이로 지정합니다', 'Set this cat as companion cat for MiniWidget & Walk');
        btnPrimary.disabled = false;
        btnPrimary.addEventListener('click', (e) => {
          e.stopPropagation();
          setPrimaryCatType(item.catType);
          const cName = getCatName(item.catType);
          showToast(T(`⭐ 「${cName}」이(가) 대표 고양이로 지정되었습니다! 미니위젯과 산책 모드에 함께합니다.`, `⭐ "${cName}" set as companion cat for MiniWidget & Walk!`), '⭐');
          playRetroSound('cat');
          renderShopModal();
          refreshSettings();
        });
      }
      const btnGroup = elem('div', 'shop-btn-group');
      btnGroup.append(btnPrimary, btn);
      foot.append(price, btnGroup);
    } else {
      foot.append(price, btn);
    }
    card.append(top, foot);
    shopGridEl.append(card);
  }
}


// ── 📅 일일 업무 & 연속 출석 시스템 (v1.9.4) ──
const dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const getTodayDateStr = () => dayStr(new Date());

const DAILY_QUESTS = [
  { id: 'daily_prompt', icon: '💬', title: T('AI에게 일 1번 시키기 (터미널에서 시켜도 돼요)', 'Give 1 instruction (the terminal counts too)'), target: 1, reward: 20 },
  { id: 'daily_cat', icon: '🐱', title: T('고양이와 2번 놀기 (쓰다듬기·밥·간식)', 'Spend time with the cat 2 times (pet, feed, treat)'), target: 2, reward: 20 },
  { id: 'daily_furniture', icon: '🛋️', title: T('사무실 가구 1번 쓰기 (커피·자판기·오락기 등)', 'Use office furniture 1 time (coffee, vending, arcade…)'), target: 1, reward: 20 },
];
const DAILY_BONUS = 30;
const streakCoins = (n) => 10 + Math.min(n, 5) * 5;

/** 오늘 것(없으면 새로). 휴대폰은 PC 가 보낸 것. quests: [{ id, current, claimed }] */
function getDailyQuests() {
  const today = getTodayDateStr();
  const saved = REMOTE ? remoteShare?.daily : store.get('dailyQuestsData', null);
  if (saved?.date === today && Array.isArray(saved.quests)) return saved;
  return { date: today, bonusClaimed: false, quests: DAILY_QUESTS.map((q) => ({ id: q.id, current: 0, claimed: false })) };
}

function recordDailyQuestProgress(id) {
  if (REMOTE) return;   // 휴대폰에서 시킨 일은 PC 기록에 남아 거기서 센다
  const day = getDailyQuests(), q = day.quests.find((x) => x.id === id), def = DAILY_QUESTS.find((x) => x.id === id);
  if (!q || q.current >= def.target) return;
  q.current++;
  store.set('dailyQuestsData', day);
  payDailyQuests();
  shareToApp();
  if (achieveModalEl && !achieveModalEl.hidden && achieveCurTab === 'daily') renderAchieveModal();
}

/** 채운 미션의 코인을 바로 준다(받기 단추 없음). */
function payDailyQuests() {
  const day = getDailyQuests();
  const got = DAILY_QUESTS.filter((d) => day.quests.some((q) => q.id === d.id && q.current >= d.target && !q.claimed));
  const all = !day.bonusClaimed && DAILY_QUESTS.every((d) => day.quests.some((q) => q.id === d.id && q.current >= d.target));
  if (!got.length && !all) return;
  for (const q of day.quests) if (got.some((d) => d.id === q.id)) q.claimed = true;
  if (all) day.bonusClaimed = true;
  store.set('dailyQuestsData', day);
  const coins = got.reduce((n, d) => n + d.reward, 0) + (all ? DAILY_BONUS : 0);
  addCoins(coins, T('일일 미션', 'Daily quest'));
  playRetroSound('done');
  showToast(all ? T(`🎯 오늘의 미션을 모두 마쳤어요 (+${coins}🪙)`, `🎯 All of today's quests done (+${coins}🪙)`)
    : T(`📋 오늘의 미션 달성: ${got[0].title} (+${coins}🪙)`, `📋 Quest done: ${got[0].title} (+${coins}🪙)`), all ? '🎯' : '📋');
}

/** 기록에서 오늘 일을 시킨 것이 보이면 출근과 미션을 저절로 챙긴다. */
function settleDay(snap) {
  const today = getTodayDateStr();
  if (dayStr(new Date(snap.now || Date.now())) !== today) return;   // 자정에 어제 소식이 오늘 것으로 세이지 않게
  if (snap.sessions.some((s) => s.today?.prompts > 0)) recordDailyQuestProgress('daily_prompt');
  payDailyQuests();   // 예전 판에서 채우고 "받기"를 안 누른 것
  const st = snap.streak;
  if (st?.last !== today || store.get('userStreak', {}).lastDate === today) return;
  store.set('userStreak', { lastDate: today });
  const coins = streakCoins(st.count);
  addCoins(coins, T('출근 보너스', 'Attendance bonus'));
  playRetroSound('coin');
  showToast(T(`🔥 ${st.count}일 연속 출근! (+${coins}🪙)`, `🔥 ${st.count}-day streak! (+${coins}🪙)`), '🔥');
}

function renderAchieveModal() {
  if (!achieveModalEl || achieveModalEl.hidden) return;
  const sumEl = $('acSummary');
  const tabBadges = $('acTabBadges');
  const tabRanks = $('acTabRanks');
  const secBadges = $('acSecBadges');
  const secRanks = $('acSecRanks');

  const tabDaily = $('acTabDaily');
  const secDaily = $('acSecDaily');
  tabBadges?.classList.toggle('active', achieveCurTab === 'badges');
  tabRanks?.classList.toggle('active', achieveCurTab === 'ranks');
  tabDaily?.classList.toggle('active', achieveCurTab === 'daily');
  if (secBadges) secBadges.hidden = achieveCurTab !== 'badges';
  if (secRanks) secRanks.hidden = achieveCurTab !== 'ranks';
  if (secDaily) secDaily.hidden = achieveCurTab !== 'daily';

  const sessions = data.sessions || [];

  // 전체 업적 현황 통계
  let totalAchievedCount = 0;
  for (const ach of ALL_ACHIEVEMENTS) {
    if (isAchieved(ach, sessions)) {
      totalAchievedCount++;
    }
  }
  const pct = Math.round((totalAchievedCount / ALL_ACHIEVEMENTS.length) * 100);
  if (sumEl) {
    sumEl.textContent = T(
      `도전 과제 ${ALL_ACHIEVEMENTS.length}개 중 ${totalAchievedCount}개 달성 (${pct}%)`,
      `Challenges: ${totalAchievedCount}/${ALL_ACHIEVEMENTS.length} Completed (${pct}%)`
    );
  }

  // 1. 도전 과제 도감 탭
  if (secBadges && achieveCurTab === 'badges') {
    secBadges.replaceChildren();

    // 상단 툴바: 카테고리 필터 + 완료한 업적 숨기기 토글
    const toolbar = elem('div', 'ac-toolbar');
    const catBar = elem('div', 'ac-cats');
    const nOf = (cat) => ALL_ACHIEVEMENTS.filter((a) => a.cat === cat).length;
    const cats = [
      { id: 'all', name: T(`🌟 전체 (${ALL_ACHIEVEMENTS.length})`, `🌟 All (${ALL_ACHIEVEMENTS.length})`) },
      { id: 'onboarding', name: T(`🏢 오피스 기초 (${nOf('onboarding')})`, `🏢 Office Basics (${nOf('onboarding')})`) },
      { id: 'development', name: T(`⚡ 실전 개발 (${nOf('development')})`, `⚡ Dev & Tools (${nOf('development')})`) },
      { id: 'mastery', name: T(`👑 마스터리 & 오피스 (${nOf('mastery')})`, `👑 Mastery & Office (${nOf('mastery')})`) },
    ];
    cats.forEach((c) => {
      const cBtn = elem('button', `ac-cat-btn ${achieveCurCat === c.id ? 'active' : ''}`, c.name);
      cBtn.type = 'button';
      cBtn.addEventListener('click', () => {
        achieveCurCat = c.id;
        renderAchieveModal();
      });
      catBar.append(cBtn);
    });

    const hideWrap = elem('label', 'ac-hide-wrap');
    hideWrap.title = T('달성 완료한 과제를 목록에서 숨깁니다', 'Hide completed challenges');
    const hideCb = document.createElement('input');
    hideCb.type = 'checkbox';
    hideCb.id = 'acHideDone';
    hideCb.checked = !!achieveHideDone;
    hideCb.addEventListener('change', (e) => {
      achieveHideDone = !!e.target.checked;
      store.set('ac_hide_done', achieveHideDone);
      renderAchieveModal();
    });
    const hideTxt = elem('span', 'ac-hide-txt', T('완료한 업적 숨기기', 'Hide completed'));
    hideWrap.append(hideCb, hideTxt);

    toolbar.append(catBar, hideWrap);
    secBadges.append(toolbar);

    let filtered = achieveCurCat === 'all'
      ? ALL_ACHIEVEMENTS
      : ALL_ACHIEVEMENTS.filter((a) => a.cat === achieveCurCat);

    if (achieveHideDone) {
      filtered = filtered.filter((a) => !isAchieved(a, sessions));
    }

    const grid = elem('div', 'ac-grid');
    if (filtered.length === 0) {
      const empty = elem('div', 'ac-empty-msg');
      empty.textContent = achieveHideDone
        ? T('🎉 해당 항목의 모든 도전 과제를 달성했습니다! 멋진 성과입니다!', '🎉 All challenges in this category have been completed! Awesome!')
        : T('도전 과제가 없습니다.', 'No challenges found.');
      grid.append(empty);
    } else {
      for (const ach of filtered) {
        const unlockedSessions = sessions.filter((s) => {
          if (ach.check.length === 0) return ach.check();
          return ach.check(s, getSessionStats(s));
        });
        const isUnlocked = isAchieved(ach, sessions);

        const card = elem('div', `ac-card ${isUnlocked ? 'unlocked' : 'locked'}`);

        const head = elem('div', 'ac-card-head');
        const titleWrap = elem('div', 'ac-card-title-wrap');
        const name = elem('span', 'ac-card-name', `${ach.icon} ${T(ach.name, ach.en)}`);
        const catBadge = elem('span', 'ac-card-cat',
          ach.cat === 'onboarding' ? T('🏢 기초 온보딩', '🏢 Onboarding') :
          ach.cat === 'development' ? T('⚡ 실전 개발', '⚡ Development') :
          T('👑 승진 마스터', '👑 Mastery')
        );
        titleWrap.append(name, catBadge);

        const metaWrap = elem('div', 'ac-card-meta-wrap');
        const expBadge = elem('span', 'ac-card-exp', `+${ACH_COINS}🪙`);
        const status = elem(
          'span',
          'ac-card-status',
          isUnlocked ? T('달성 완료 ✓', 'Completed ✓') : T('도전 중 🔒', 'Locked 🔒')
        );
        metaWrap.append(expBadge, status);
        head.append(titleWrap, metaWrap);

        const desc = elem('div', 'ac-card-desc', T(ach.desc, ach.enDesc));

        const guideBox = elem('div', 'ac-card-guide');
        const guideTxt = elem('span', 'ac-card-guide-txt', `💡 ${T('달성 방법: ', 'How to achieve: ')}${T(ach.guide, ach.enGuide)}`);
        guideBox.append(guideTxt);

        if (!isUnlocked && ach.action) {
          const actBtn = elem('button', 'ac-card-action-btn', T('👉 바로가기', '👉 Go'));
          actBtn.type = 'button';
          actBtn.title = T('해당 기능으로 바로 이동하여 도전합니다', 'Jump directly to this feature');
          actBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            ach.action();
          });
          guideBox.append(actBtn);
        }

        const who = elem('div', 'ac-card-who');
        if (isUnlocked) {
          if (unlockedSessions.length > 0) {
            who.textContent = T(
              `🎖️ 달성 직원: ${unlockedSessions.map((s) => displayName(s)).join(', ')}`,
              `🎖️ Achieved by: ${unlockedSessions.map((s) => displayName(s)).join(', ')}`
            );
          } else {
            who.textContent = T('🎖️ 도전 과제 달성 완료! (오피스 전체 적용)', '🎖️ Challenge Completed! (Applied team-wide)');
          }
        } else {
          who.textContent = T(
            '🔒 아직 달성하지 못한 과제입니다. 안내된 방법을 따라 도전해 보세요!',
            '🔒 Not yet achieved. Follow the guide above to complete it!'
          );
        }

        card.append(head, desc, guideBox, who);
        grid.append(card);
      }
    }
    secBadges.append(grid);
  }


  // 3. 📅 일일 업무 & 연속 출석 탭
  if (secDaily && achieveCurTab === 'daily') {
    secDaily.replaceChildren();
    const wrap = elem('div', 'ac-daily-wrap');

    const st = data.streak, worked = st?.last === getTodayDateStr();
    const streakCard = elem('div', 'ac-streak-card');
    const sInfo = elem('div', 'ac-streak-info');
    const sTexts = elem('div', 'ac-streak-texts');
    sTexts.append(
      elem('div', 'ac-streak-title', !st ? T('출근 기록을 세는 중…', 'Counting your days…')
        : st.count ? T(`${st.count}일 연속 출근 중`, `${st.count}-day streak`) : T('일을 시키면 출근이 시작돼요', 'Give an instruction to start a streak')),
      elem('div', 'ac-streak-sub', T(`${st?.best ? `가장 길었던 연속 출근 ${st.best}일 · ` : ''}일을 시킨 날마다 저절로 출근 · 주말은 쉬어도 이어져요`,
        `${st?.best ? `Longest ${st.best} days · ` : ''}Counted on every day you give work · Weekends off don't break it`)));
    sInfo.append(elem('div', 'ac-streak-flame', '🔥'), sTexts);
    streakCard.append(sInfo, elem('div', 'ac-streak-bonus-badge', worked ? T('✅ 오늘 출근', '✅ Here today') : T('오늘은 아직', 'Not yet today')));
    wrap.append(streakCard);

    const coin = (n, got) => elem('div', `ac-quest-coin ${got ? 'got' : ''}`, got ? T(`+${n}🪙 받음`, `+${n}🪙 received`) : `+${n}🪙`);
    if (REMOTE && !(remoteShare && 'daily' in remoteShare)) {
      wrap.append(elem('div', 'wb-empty', T('오늘의 미션은 PC 앱을 새 버전으로 바꾸면 보여요', 'Update the PC app to see today’s quests here')));
    } else {
      const day = getDailyQuests();
      const qList = elem('div', 'ac-quests-list');
      for (const d of DAILY_QUESTS) {
        const q = day.quests.find((x) => x.id === d.id) || { current: 0 };
        const item = elem('div', `ac-quest-item ${q.claimed ? 'done' : ''}`);
        const left = elem('div', 'ac-quest-left');
        const details = elem('div', 'ac-quest-details');
        const barWrap = elem('div', 'ac-quest-bar-wrap');
        const barBg = elem('div', 'ac-quest-bar-bg');
        const barFill = elem('div', 'ac-quest-bar-fill');
        barFill.style.width = `${Math.min(100, Math.round((q.current / d.target) * 100))}%`;
        barBg.append(barFill);
        barWrap.append(barBg, elem('div', 'ac-quest-bar-txt', `${q.current}/${d.target}`));
        details.append(elem('div', 'ac-quest-title', d.title), barWrap);
        left.append(elem('div', 'ac-quest-icon', d.icon), details);
        item.append(left, coin(d.reward, q.claimed));
        qList.append(item);
      }
      const allBanner = elem('div', 'ac-all-done-banner');
      allBanner.append(elem('div', '', T('🎯 셋 다 마치면 보너스', '🎯 Bonus for all three')), coin(DAILY_BONUS, day.bonusClaimed));
      wrap.append(qList, allBanner);
    }

    secDaily.append(wrap);
  }

  // 2. 직원 직급 랭킹 탭 (명예의 전당)
  if (secRanks && achieveCurTab === 'ranks') {
    secRanks.replaceChildren();
    const list = elem('div', 'ac-lead-list');
    const sorted = [...sessions].sort((a, b) => calcSessionExp(b) - calcSessionExp(a));

    if (sorted.length === 0) {
      const emp = elem('div', 'wb-empty');
      emp.textContent = T('아직 출근한 직원이 없습니다.', 'No employees active yet.');
      secRanks.append(emp);
      return;
    }

    sorted.forEach((s, idx) => {
      const rk = calcSessionRank(s);
      const badges = calcSessionBadges(s).filter((b) => b.unlocked);

      const item = elem('div', 'ac-lead-item');

      const rankText = idx < 3 ? `${['🥇', '🥈', '🥉'][idx]} ${T(`${idx + 1}위`, `#${idx + 1}`)}` : `#${idx + 1}`;
      const rankEl = elem('div', 'ac-lead-rank', rankText);

      const info = elem('div', 'ac-lead-info');
      const titleRow = elem('div', 'ac-lead-title-row');
      const badge = elem('span', 'rank-badge', `Lv.${rk.lv}`);
      const rTitle = elem('span', 'rank-title', rk.name);
      const name = elem('span', 'ac-lead-name', displayName(s));
      const team = s.team ? elem('span', 'team-tag', s.team) : null;
      titleRow.append(badge, rTitle, name);
      if (team) titleRow.append(team);

      const barWrap = elem('div', 'ac-lead-bar-wrap');
      const bar = elem('div', 'ac-lead-bar');
      const fill = elem('div', 'ac-lead-bar-fill');
      fill.style.width = `${rk.pct}%`;
      bar.append(fill);
      const expText = elem('span', 'ac-lead-exp', `${rk.exp} EXP`);
      barWrap.append(bar, expText);

      const badgeWrap = elem('div', 'ac-lead-badges');
      if (badges.length > 0) {
        for (const b of badges) {
          const bPin = elem('span', 'rank-badge-item unlocked', `${b.icon} ${b.name}`);
          bPin.title = b.tip;
          badgeWrap.append(bPin);
        }
      } else {
        const noBadge = elem('span', 'dim', T('(보유 업적 없음)', '(No badges yet)'));
        noBadge.style.fontSize = '10.5px';
        badgeWrap.append(noBadge);
      }

      info.append(titleRow, barWrap, badgeWrap);

      const btn = elem('button', 'ac-lead-btn', T('👉 이동', '👉 Go'));
      btn.title = T('이 직원의 상세 화면으로 이동합니다', 'Jump to this employee');
      btn.addEventListener('click', () => {
        closeAchieveModal();
        selectSession(s.id);
      });

      item.append(rankEl, info, btn);
      list.append(item);
    });
    secRanks.append(list);
  }
}

function initAchieveModal() {
  if (!achieveModalEl) return;
  $('acClose')?.addEventListener('click', closeAchieveModal);
  achieveModalEl.addEventListener('click', (e) => {
    if (e.target === achieveModalEl) closeAchieveModal();
  });
  $('acTabBadges')?.addEventListener('click', () => {
    achieveCurTab = 'badges';
    renderAchieveModal();
  });
  $('acTabRanks')?.addEventListener('click', () => {
    achieveCurTab = 'ranks';
    renderAchieveModal();
  });
}

function cancelQueuedSay(sid) {
  if (!sid) return;
  answeredDone.delete(sid);
  const msg = T('🗑️ 대기 중이던 지시를 취소했어요', '🗑️ Cancelled queued instruction');
  if (DEMO) {
    const r = remoteState?.s?.[sid];
    if (r?.said?.state === 'queued') delete r.said;
    petNote = { sid, at: Date.now(), text: msg };
    remoteNote = { sid, at: Date.now(), text: msg };
    renderPet();
    if (selectedId) renderPanel();
    return;
  }
  if (REMOTE) {
    postInbox({ k: 'cancel', sid }).then((ok) => {
      remoteNote = { sid, at: Date.now(), text: ok ? msg : lastPostError };
      renderPanel();
    });
    return;
  }
  send({ cmd: 'pet-cancel-say', sid });
  petNote = { sid, at: Date.now(), text: msg };
  remoteNote = { sid, at: Date.now(), text: msg };
  renderPet();
  if (selectedId) renderPanel();
}

function sendPetSay() {
  const s = resolvePetSession();
  const text = petInputEl ? petInputEl.value.trim() : '';
  if (!s || !text) return;
  petInputEl.value = '';
  if (text.startsWith('/')) {
    wakeTerminal(s.id, text);
    petNote = { sid: s.id, at: Date.now(), text: T(`📋 슬래시 명령(${text})은 터미널 전용입니다! 터미널로 이동됨 (Ctrl+V 후 Enter)`, `📋 Slash command (${text}) is terminal-only! Switched to terminal (Ctrl+V then Enter)`) };
    renderPet();
    return;
  }
  if (DEMO) {
    if (!remoteState) remoteState = { installed: true, away: false, s: {} };
    if (!remoteState.s) remoteState.s = {};
    const cur = remoteState.s[s.id] || { listen: true };
    cur.said = { text: text.slice(0, 1000), t: Date.now(), state: 'delivered' };
    remoteState.s[s.id] = cur;
    s.prompt = text.slice(0, 200);
    petNote = { sid: s.id, at: Date.now(), text: T(`✅ "${text.slice(0, 28)}" 지시를 전했어요`, `✅ Sent "${text.slice(0, 28)}"`) };
    renderPet();
    if (selectedId) renderPanel();
    return;
  }
  send({ cmd: 'pet-say', sid: s.id, text: text.slice(0, 1000) });
  recordDailyQuestProgress('daily_prompt');
  playRetroSound('send');
  if (isVirtualSession(s)) {
    s.text = text.slice(0, 100);
    s.lastSay = { text, t: Date.now() };
    if (remoteState && remoteState.s) {
      remoteState.s[s.id] = {
        said: { text: text.slice(0, 1000), t: Date.now(), state: 'delivered' }
      };
    }
    const msg = T(`✅ "${text.slice(0, 24)}" 지시를 전달했어요!`, `✅ Sent "${text.slice(0, 24)}"`);
    petNote = { sid: s.id, at: Date.now(), text: msg };
    remoteNote = { sid: s.id, at: Date.now(), text: msg };
    renderPet();
    if (selectedId) renderPanel();
    return;
  }
  const r = remoteOf(s.id);
  const listening = r && r.listen;
  const connected = DEMO || claudeConnected();
  petNote = {
    sid: s.id,
    at: Date.now(),
    text: listening
      ? T('🚀 지시를 보냈어요…', '🚀 Instruction sent…')
      : (connected
        ? T('⏳ 지시 등록 완료 (작업 완료 후 자동 전달)', '⏳ Queued (delivered after current task)')
        : T('🔕 Claude Code 연결 필요 (⚙️ 설정 확인)', '🔕 Connect Claude Code in Settings'))
  };
  renderPet();
  if (selectedId) renderPanel();
  if (!connected && !store.get('skipConnectGuide', false)) {
    openConnectGuide(s.id);
  }
}

function renderPet() {
  if (!WIDGET_WINDOW && !(DEMO && petOn())) return;
  if (appMode === 'office' && petMode === 'shimeji') {
    petMode = 'normal';
    store.set('petMode', 'normal');
  }
  ensurePetDom();

  const badgeEl = petEl ? petEl.querySelector('.pet-badge') : null;
  if (badgeEl) badgeEl.remove();

  if (petPinBtn) {
    const isPinned = petTopmostOn();
    petPinBtn.classList.toggle('pinned', isPinned);
    petPinBtn.title = isPinned
      ? T('항상 위 고정됨 (클릭 시 고정 해제하여 다른 창 뒤에 숨김)', 'Always on top (click to unpin and allow hiding behind windows)')
      : T('항상 위 고정 해제됨 (클릭 시 항상 위로 고정)', 'Not on top (click to pin always on top)');
  }

  const pref = petSessionPref();
  const s = resolvePetSession();
  const compact = (appMode === 'office') ? false : petCompactOn();
  const noBg = (appMode === 'office') ? false : petNoBgOn();

  // 세션 선택 드롭다운 갱신: 바 안에는 깔끔하게 직원 이름만 넣고, 상태는 하단 상태 바에 표시
  // 드롭다운 포커스/열림 중이거나 목록 변경이 없을 때는 DOM을 보존하여 클릭 씹힘 및 딜레이 방지
  if (!petSelIsOpen && document.activeElement !== petSelEl) {
    const autoLabel = s && !pref
      ? T(`🌟 자동 · ${displayName(s)}`, `🌟 Auto · ${displayName(s)}`)
      : T('🌟 자동 (확인 필요·최근 순)', '🌟 Auto (waiting / recent)');
    const targetVal = pref && data.sessions.some((x) => x.id === pref) ? pref : '';
    const optsKey = [autoLabel, targetVal, ...data.sessions.map((x) => `${x.id}:${x.icon}:${displayName(x)}:${remoteOf(x.id)?.listen ? 1 : 0}`)].join(';');
    if (petSelEl._optsKey !== optsKey) {
      const opts = [new Option(autoLabel, '')];
      for (const item of data.sessions) {
        const listening = remoteOf(item.id)?.listen;
        opts.push(new Option(`${item.icon} ${displayName(item)}${listening ? ' · 📡' : ''}`, item.id));
      }
      petSelEl.replaceChildren(...opts);
      petSelEl._optsKey = optsKey;
    }
    if (petSelEl.value !== targetVal) {
      petSelEl.value = targetVal;
    }
  }

  petBgBtn.classList.toggle('on', !noBg);
  petBgBtn.title = noBg
    ? T('배경 보이기 (구석 방·창문·화분·카펫 표시)', 'Show background (corner room, window, plant, rug)')
    : T('배경 숨기기 (직원·의자·책상·컴퓨터만 보기)', 'Hide background (show only employee, chair, desk, and computer)');

  const isShimeji = petMode === 'shimeji';
  petFoldBtn.classList.toggle('on', !compact);
  petFoldBtn.title = compact ? T('지시·답변 칸 펼치기', 'Expand instruction & reply bar') : T('지시·답변 칸 접기(캐릭터만 작게 보기)', 'Collapse instruction & reply bar');
  petFoldBtn.hidden = isShimeji;
  if (petModeBtn) {
    setPixelContent(petModeBtn, '🔄');
  }

  if (petMode === 'island') {
    petEl.classList.add('pet-island');
    if (petAlertEl) petAlertEl.hidden = true;
    renderPetIsland(s);
    if (petIslandEl) petIslandEl.hidden = false;
    syncPetHeight();
    return;
  }
  petEl.classList.remove('pet-island');
  if (petIslandEl) {
    petIslandEl.hidden = true;

  }
  petEl.classList.toggle('pet-shimeji', petMode === 'shimeji');

  if (!s) {
    if (petMode === 'shimeji') {
      petEl.classList.add('pet-shimeji', 'nobg');
      petEmptyEl.hidden = true;
      petStageEl.hidden = false;
      petAlertEl.hidden = true;
      petAsksEl.replaceChildren();
      petFeedEl.hidden = true;
      petCmdWrap.hidden = true;
      syncPetHeight();
      return;
    }
    petEl.classList.remove('compact', 'nobg');
    petAlertEl.hidden = true;
    petStageEl.hidden = true;
    petAsksEl.replaceChildren();
    petFeedEl.hidden = true;
    petCmdWrap.hidden = true;
    petEmptyEl.hidden = false;
    petEmptyEl.textContent = T('🏢 아직 출근한 직원이 없어요.\nClaude Code에서 대화를 시작하면 여기에 나타납니다.',
      '🏢 Nobody is at work yet.\nStart a conversation in Claude Code and they will appear here.');
    syncPetHeight();
    return;
  }

  petEmptyEl.hidden = true;
  petStageEl.hidden = false;
  const a = actOf(s);
  if (petStopBtn) petStopBtn.hidden = !((handsBusy(s) || a.wait) && s.act !== 'away' && s.act !== 'failed');
  petStageEl.classList.toggle('wait', !!a.wait);
  petStageEl.classList.toggle('nobg', noBg);
  petEl.classList.toggle('nobg', noBg);

  // 다른 직원이 승인·질문 답변을 기다리고 있으면 상단에 원클릭 전환 배지를 띄운다
  const otherWaiting = data.sessions.filter((x) => x.id !== s.id && x.act !== 'away' && (actOf(x).wait || (activeAsksOf(x).length > 0)));
  if (otherWaiting.length > 0) {
    petAlertTargetId = otherWaiting[0].id;
    petAlertEl.hidden = false;
    const firstNm = displayName(otherWaiting[0]);
    const extra = otherWaiting.length > 1 ? T(` 외 ${otherWaiting.length - 1}명`, ` +${otherWaiting.length - 1}`) : '';
    petAlertEl.replaceChildren(
      elem('span', '', T(`✋ ${firstNm}${extra} 확인 대기 중`, `✋ ${firstNm}${extra} waiting`)),
      elem('span', 'go', T('전환 ▸', 'Switch ▸'))
    );
  } else {
    petAlertTargetId = '';
    petAlertEl.hidden = true;
  }

  const nmSpan = elem('span', 'nm-txt', displayName(s));
  const teamSpan = elem('span', 'team-tag', teamLabel(s.team));
  petBarNm.replaceChildren(nmSpan, teamSpan);
  const dur = s.since && !s.noNews ? ' · ' + fmtDur(now() - s.since) : '';
  petBarSt.textContent = `${a.label}${dur}`;
  petBarSt.style.color = a.tone;

  // 승인 요청 카드 (접혀 있어도 승인 요청이 오면 바로 보여 준다)
  const r = remoteOf(s.id) || {};
  const asks = activeAsksOf(s);
  petEl.classList.toggle('compact', compact && asks.length === 0);

  const keep = new Set(asks.map((x) => x.id));
  for (const [id, el] of petAskEls) if (!keep.has(id) || el.dataset.sid !== s.id) { el.remove(); petAskEls.delete(id); }
  for (const ask of asks) {
    let el = petAskEls.get(ask.id);
    if (!el) { el = makePetAsk(s.id, ask); petAskEls.set(ask.id, el); }
    if (el.parentNode !== petAsksEl) petAsksEl.append(el);
    el.querySelector('.age').textContent = ' · ' + fmtAgo(now() - ask.t);
    for (const b of el.querySelectorAll('button')) b.disabled = petAnswered.has(ask.id);
  }
  for (const [id, at] of petAnswered) if (Date.now() - at > 120000) petAnswered.delete(id);

  // 마지막 답변 또는 마지막 지시 요약 (접기 모드이거나 산책 모드일 때는 둘 다 완전히 숨김)
  if (compact || isShimeji) {
    petFeedEl.hidden = true;
    petCmdWrap.hidden = true;
  } else {
    petCmdWrap.hidden = false;
    const useStop = r.reply && r.reply.text && (!s.reply || (r.reply.t || 0) >= (s.last || 0));
    if (useStop) {
      petFeedEl.hidden = false;
      petFeedHd.textContent = T(`💬 마지막 답 · ${fmtTime(r.reply.t)}`, `💬 Last answer · ${fmtTime(r.reply.t)}`);
      petFeedTx.textContent = plainMd(r.reply.text);
      petFeedTx.classList.remove('empty-hint');
    } else if (s.reply) {
      petFeedEl.hidden = false;
      petFeedHd.textContent = T(`💬 마지막 답 · ${fmtTime(s.last)}`, `💬 Last answer · ${fmtTime(s.last)}`);
      petFeedTx.textContent = plainMd(s.reply);
      petFeedTx.classList.remove('empty-hint');
    } else if (s.prompt) {
      petFeedEl.hidden = false;
      petFeedHd.textContent = T('📨 마지막 지시', '📨 Last prompt');
      petFeedTx.textContent = s.prompt;
      petFeedTx.classList.remove('empty-hint');
    } else {
      if (WIDGET_WINDOW) {
        petFeedEl.hidden = false;
        petFeedHd.textContent = T('💬 마지막 답', '💬 Last answer');
        petFeedTx.textContent = T('아직 완료된 답변이 없습니다.\n지시를 입력하면 결과가 여기에 표시됩니다.', 'No answers yet.\nSend an instruction to see the reply here.');
        petFeedTx.classList.add('empty-hint');
      } else {
        petFeedEl.hidden = true;
        petFeedTx.classList.remove('empty-hint');
      }
    }

    const isVirtualAi = isVirtualSession(s);
    const connected = DEMO || isVirtualAi || claudeConnected();
    petInputEl.disabled = !connected;
    petSendBtn.disabled = !connected;
    const isQueued = connected && r.said && r.said.state === 'queued';
    petCancelBtn.hidden = !isQueued;
    if (petWakeBtn) petWakeBtn.hidden = isVirtualAi || !(isQueued && !r.listen);
    if (petGuideBtn) petGuideBtn.hidden = isVirtualAi || !(isQueued && !r.listen);
    if (!connected) {
      petNoteEl.textContent = T('🔕 지시·승인을 쓰려면 메인 설정(⚙️)에서 [Claude Code 연결]을 켜 주세요.',
        '🔕 Connect to Claude Code in ⚙️ Settings to send instructions or approve.');
    } else if (petNote && petNote.sid === s.id && Date.now() - petNote.at < 25000) {
      if (r.said && r.said.t > petNote.at) petNote = null;
      petNoteEl.textContent = petNote ? petNote.text : saidText(r.said, handsBusy(s) || asks.length > 0, isVirtualAi);
    } else if (r.said) {
      petNoteEl.textContent = saidText(r.said, handsBusy(s) || asks.length > 0, isVirtualAi);
    } else {
      petNoteEl.textContent = isVirtualAi
        ? T('✨ 실시간 연동 중 — 지시를 보내면 AI가 확인해요', '✨ Connected — instructions will be received by AI')
        : (r.listen
          ? T('📡 대기 중 — 바로 이 대화에 지시를 던질 수 있어요', '📡 Ready — send an instruction to continue this conversation')
          : handsBusy(s)
            ? T('💻 작업 중 — 보내면 지금 작업이 끝나는 대로 전달돼요', '💻 Working — delivered right after the current work ends')
            : T('⏳ 대기 연결 전 — 터미널에서 한 번 응답을 마치면 바로 연결돼요', '⏳ Not listening yet — finishes connecting after next reply in terminal'));
    }
  }

  drawPetFrame(performance.now());
  syncPetHeight();
}

/**
 * 미니위젯의 모든 내용(헤더, 캔버스, 승인/질문 카드, 마지막 답변, 지시 입력칸)이
 * 잘림 없이 표시되는데 필요한 총 세로 높이를 정확히 계산한다.
 */
function calcPetRequiredHeight() {
  if (!petEl || !WIDGET_WINDOW || petMode === 'island' || petMode === 'shimeji') return 0;
  try {
  const isCompact = petEl.classList.contains('compact');
  const isNoBg = petEl.classList.contains('nobg');
  const headEl = petHeadEl || (petEl ? petEl.querySelector('.pet-head') : null);
  const headH = (!isCompact && !isNoBg && headEl && !headEl.hidden) ? (headEl.offsetHeight || 34) : 0;
  const alertH = (petAlertEl && !petAlertEl.hidden) ? (petAlertEl.offsetHeight || 28) : 0;
  const stageH = (petStageEl && !petStageEl.hidden) ? (petStageEl.offsetHeight || 160) : 0;
  const emptyH = (petEmptyEl && !petEmptyEl.hidden) ? (petEmptyEl.offsetHeight || 40) : 0;
  let asksH = 0;
  if (petAsksEl && !petAsksEl.hidden && petAsksEl.children.length > 0) {
    for (const child of petAsksEl.children) {
      asksH += (child.scrollHeight || child.offsetHeight || 0) + 6;
    }
  }
  let feedH = 0;
  if (petFeedEl && !petFeedEl.hidden && !isCompact) {
    const feedHd = petFeedEl.querySelector('.hd');
    const feedTx = petFeedEl.querySelector('.tx');
    const hdH = feedHd ? (feedHd.offsetHeight || 16) : 16;
    const txH = feedTx ? Math.min(120, Math.max(32, feedTx.scrollHeight || feedTx.offsetHeight || 32)) : 36;
    feedH = hdH + txH + 8;
  }
  let cmdH = 0;
  if (petCmdWrap && !petCmdWrap.hidden && !isCompact) {
    cmdH = petCmdWrap.scrollHeight || petCmdWrap.offsetHeight || 56;
  }
  const basePad = 22;
  return Math.ceil(headH + alertH + stageH + emptyH + asksH + feedH + cmdH + basePad);
  } catch (err) { return 0; }
}

let lastSyncedPetH = 0;
function syncPetHeight() {
  if (!WIDGET_WINDOW) return;
  try {
  const guideOpen = connectGuideEl && !connectGuideEl.hidden;
  if (guideOpen) {
    const box = connectGuideEl.querySelector('.cg-box');
    const h = box ? Math.ceil(box.getBoundingClientRect().height) + 16 : 460;
    send({ cmd: 'pet-size', height: h, hasAsks: false });
    return;
  }
  if (petMode === 'island' || petMode === 'shimeji') return;
  const s = resolvePetSession();
  const asks = activeAsksOf(s);
  const hasAsks = asks.length > 0;
  const reqH = calcPetRequiredHeight();
  if (reqH <= 0) return;
  if (Math.abs(reqH - lastSyncedPetH) >= 4 || (hasAsks !== !!syncPetHeight._lastHasAsks)) {
    lastSyncedPetH = reqH;
    syncPetHeight._lastHasAsks = hasAsks;
    send({ cmd: 'pet-size', height: reqH, hasAsks });
  }
  } catch (err) { }
}

/** 바탕화면 구석의 작은 방(또는 배경 숨김 시 직원·의자·책상·컴퓨터만)을 그린다. */
function drawPetFrame(ts) {
  if (!petCanvasEl || !petCtx || appMode === 'office') return;
  let s = resolvePetSession();
  if (!s && petMode === 'shimeji') {
    s = { id: '__idle__', name: T('출근 대기', 'Standing by'), act: 'idle', icon: '🧑‍💻', text: T('산책 중...', 'Walking...') };
  } else if (!s) {
    return;
  }

  const isShimeji = petMode === 'shimeji';
  const noBg = petNoBgOn();
  const dprNow = window.devicePixelRatio || 1;
  const cssWidth = Math.max(160, petStageEl.clientWidth || (petEl ? petEl.clientWidth : 300));
  const cssHeight = Math.max(48, petStageEl.clientHeight || (petEl ? petEl.clientHeight : 100));

  // 산책 모드(shimeji): 손톱 크기로 너무 작아지지 않고, 적당하고 귀여운 마스코트 스케일(2.65 ~ 3.45)을 보장
  let targetScale = 3.45;
  const ws = typeof getWidgetSize === 'function' ? getWidgetSize() : 'large';
  if (ws === 'small') targetScale = 2.65;
  else if (ws === 'medium') targetScale = 3.05;

  const PW = isShimeji ? Math.max(90, Math.round(cssWidth / targetScale)) : 94;
  const scale = cssWidth / PW;
  const k = Math.max(2, Math.round(scale * dprNow));
  const PH = isShimeji ? Math.max(38, Math.round(cssHeight / scale)) : 64;

  if (petArt.width !== PW || petArt.height !== PH) { petArt.width = PW; petArt.height = PH; }
  if (petCanvasEl.width !== PW * k || petCanvasEl.height !== PH * k) {
    petCanvasEl.width = PW * k;
    petCanvasEl.height = PH * k;
    petCanvasEl.style.height = cssHeight + 'px';
    syncPetHeight();
  }

  if (art.width < PW || art.height < PH) { art.width = Math.max(art.width, PW); art.height = Math.max(art.height, PH); }
  g.clearRect(0, 0, PW, PH);

  if (isShimeji) {
    petEl.classList.add('pet-shimeji');
    g.clearRect(0, 0, PW, PH);

    // 🐾 여유롭고 차분한 산책 State Machine
    // 프레임레이트(60Hz, 144Hz 등)에 구애받지 않고 deltaTime(dt) 기반의 안정적인 자연 속도 유지
    const dt = shimejiLastTs > 0 ? Math.min(0.05, (ts - shimejiLastTs) / 1000) : 0.016;
    shimejiLastTs = ts;

    const walkSpeed = 13.5; // 초당 13.5px (급하게 서두르지 않고 차분하고 평온하게 걷는 편안한 속도)

    if (shimejiState === 'walk' || shimejiState === 'walk_coffee') {
      shimejiX += shimejiVx * walkSpeed * dt;

      // 벽(가장자리) 부근 도달 시 무조건 벽에 부딪쳐 튕기지 않고 자연스럽게 멈춰서기
      if (shimejiX < 6) {
        shimejiX = 6;
        shimejiVx = 1;
        const edgeRnd = Math.random();
        if (edgeRnd < 0.35) shimejiState = 'look';
        else if (edgeRnd < 0.60) shimejiState = 'wave';
        else if (edgeRnd < 0.80) shimejiState = 'think';
        else shimejiState = 'sit';
        shimejiNextSwitch = ts + 2500 + Math.random() * 2000;
      } else if (shimejiX > PW - 16) {
        shimejiX = PW - 16;
        shimejiVx = -1;
        const edgeRnd = Math.random();
        if (edgeRnd < 0.35) shimejiState = 'look';
        else if (edgeRnd < 0.60) shimejiState = 'wave';
        else if (edgeRnd < 0.80) shimejiState = 'think';
        else shimejiState = 'sit';
        shimejiNextSwitch = ts + 2500 + Math.random() * 2000;
      }

      // 걷다가 중간에 자연스럽게 멈춰서거나 다양한 행동으로 전환 (벽에 가기 전 중간에서도 자주 멈춤!)
      if (ts > shimejiNextSwitch) {
        const hasCompanion = isCompanionCatEnabled() && getPrimaryCatType() !== 'none';
        const rnd = Math.random();
        if (hasCompanion && rnd < 0.24) {
          // 24%: 가던 길 멈추고 고양이 쪽으로 몸을 돌려 다정하게 쓰다듬어주기
          shimejiState = 'pet_cat';
          shimejiVx = (shimejiCatX >= shimejiX) ? 1 : -1;
          shimejiNextSwitch = ts + 3800 + Math.random() * 1800;
        } else if (rnd < 0.40) {
          shimejiState = 'look';    // 16%: 서서 주변 둘러보기
          shimejiNextSwitch = ts + 2500 + Math.random() * 2000;
        } else if (rnd < 0.54) {
          shimejiState = 'sip';     // 14%: 따뜻한 커피 한 모금
          shimejiNextSwitch = ts + 3500 + Math.random() * 2000;
        } else if (rnd < 0.68) {
          shimejiState = 'wave';    // 14%: 사용자 쪽을 바라보며 반갑게 손 흔들기
          shimejiNextSwitch = ts + 2500 + Math.random() * 1500;
        } else if (rnd < 0.80) {
          shimejiState = 'think';   // 12%: 턱을 괴고 골똘히 생각/궁리하기 (전구 💡)
          shimejiNextSwitch = ts + 2800 + Math.random() * 1800;
        } else if (rnd < 0.90) {
          shimejiState = 'hum';     // 10%: 리듬 타며 콧노래 흥얼거리기 (음표 🎵)
          shimejiNextSwitch = ts + 3000 + Math.random() * 2000;
        } else if (rnd < 0.96) {
          shimejiState = 'sit';     // 6%: 바닥에 편안히 앉아 쉬기
          shimejiNextSwitch = ts + 4500 + Math.random() * 2500;
        } else {
          shimejiState = 'stretch'; // 4%: 기지개 켜기
          shimejiNextSwitch = ts + 2500 + Math.random() * 1500;
        }
      }
    } else if (shimejiState === 'jump') {
      shimejiY += shimejiVy;
      shimejiVy += 0.28;
      if (shimejiY >= 0) {
        shimejiY = 0;
        shimejiVy = 0;
        // 점프 착지 후 기분 좋게 콧노래나 둘러보기
        shimejiState = Math.random() < 0.5 ? 'hum' : 'idle';
        shimejiNextSwitch = ts + 2200 + Math.random() * 1600;
      }
    } else { // stationary: idle, look, sip, sit, stretch, pet_cat, wave, think, hum
      if (ts > shimejiNextSwitch) {
        const hasCompanion = isCompanionCatEnabled() && getPrimaryCatType() !== 'none';

        // ⭐ 핵심: 정지 행동이 끝났을 때 매번 바로 걷는 것이 아니라,
        // 35% 확률로 다른 정지 행동으로 자연스럽게 연속 전환(행동 체이닝)!
        // (예: 둘러보다가 손 흔들기, 생각하다가 점프하기, 앉아있다가 고양이 쓰다듬기 등)
        const chainRnd = Math.random();
        if (chainRnd < 0.35) {
          if (hasCompanion && Math.random() < 0.35 && shimejiState !== 'pet_cat') {
            shimejiState = 'pet_cat';
            shimejiVx = (shimejiCatX >= shimejiX) ? 1 : -1;
            shimejiNextSwitch = ts + 3800 + Math.random() * 1800;
          } else if (shimejiState === 'think' && Math.random() < 0.40) {
            // 생각하다가 번뜩 좋은 생각이 나서 깡총 점프!
            shimejiState = 'jump';
            shimejiVy = -2.6;
            shimejiNextSwitch = ts + 1800;
          } else {
            const nextActs = ['wave', 'hum', 'sip', 'look', 'think'].filter(a => a !== shimejiState);
            shimejiState = nextActs[Math.floor(Math.random() * nextActs.length)];
            shimejiNextSwitch = ts + 2600 + Math.random() * 2000;
          }
        } else {
          // 65%: 다시 산책 시작 (일반 산책 vs 커피 들고 산책)
          shimejiState = Math.random() < 0.35 ? 'walk_coffee' : 'walk';

          // 방향 선택: 너무 끝에 몰려있으면 안쪽으로, 중간이면 자유롭게 50:50 방향 결정
          if (shimejiX < 24) {
            shimejiVx = 1;
          } else if (shimejiX > PW - 32) {
            shimejiVx = -1;
          } else {
            // 중간에 있을 때는 50% 확률로 방향 반전하여 한쪽으로만 끝까지 가지 않음!
            if (Math.random() < 0.50) shimejiVx = -shimejiVx;
          }

          // ⭐ 걷는 시간을 1.8초 ~ 4.2초 (약 25~55px)로 짧게 주어 중간에서도 자주 멈추게 함!
          // 가끔씩만(20%) 4.2~6.0초 동안 여유롭게 거닐기
          if (Math.random() < 0.80) {
            shimejiNextSwitch = ts + 1800 + Math.random() * 2400; // 짧은 마실/서성거리기
          } else {
            shimejiNextSwitch = ts + 4200 + Math.random() * 1800; // 여유로운 산책
          }
        }
      }
    }

    const L = looks(s.id);
    const sy = Math.max(4, (PH - 25) + Math.round(shimejiY));
    drawShimejiPerson(Math.round(shimejiX), sy, L, shimejiVx, ts, s, shimejiState);

    if (isCompanionCatEnabled()) {
      const primaryCat = getPrimaryCatType();
      if (primaryCat !== 'none' && CAT_BREEDS[primaryCat]) {
        drawShimejiCompanionCat(ts, dt, PW, PH, sy, shimejiX, shimejiVx, shimejiState, primaryCat);
      }
    }

    petCtx.setTransform(1, 0, 0, 1, 0, 0);
    petCtx.imageSmoothingEnabled = false;
    petCtx.clearRect(0, 0, petCanvasEl.width, petCanvasEl.height);
    petCtx.drawImage(art, 0, 0, PW, PH, 0, 0, PW * k, PH * k);

    petCtx.setTransform((PW * k) / cssWidth, 0, 0, (PH * k) / cssHeight, 0, 0);
    const cx = (shimejiX + 6) * scale;
    const ay = (sy - 2) * scale;

    if (currentDevMeme && ts < devMemeExpires) {
      drawPetBubble(petCtx, cx, ay, currentDevMeme, BUBBLE.thought, ts, cssWidth);
    } else {
      const a = actOf(s);
      // 산책 중에는 졸음(zzz) 말풍선을 숨겨 활기차게 걷는 모습 유지
      if (a.bubble !== 'none' && a.bubble !== 'zzz') {
        const elapsed = now() - (s.since || s.last || 0);
        const hasCustomMsg = s.text && s.text.trim() !== '' && s.text !== T('대기 중', 'Standing by') && s.text !== '대기 중' && s.text !== T('대기', 'Idle');
        if (s.act === 'idle' && (!hasCustomMsg || elapsed >= 8000)) {
          // 대기 8초 경과 후 말풍선 닫기
        } else {
          let text = `${s.icon} ${s.text}`;
          if (a.bubble === 'thought') text += '.'.repeat(1 + tick(ts, 450, 3));
          drawPetBubble(petCtx, cx, ay, text, BUBBLE[a.bubble] || BUBBLE.normal, ts, cssWidth);
        }
      }
    }
    return;
  }
  petEl.classList.remove('pet-shimeji');

  let deskObj;
  if (noBg) {
    // 배경 숨김: 마우스 오버 시 상단 조작 바가 나타나도 [생각 중...] 등 말풍선을 가리지 않도록
    // desk.y = 6 으로 배치하여 상단 툴바와 말풍선 사이에 깔끔한 여백을 확보
    const hasInterns = (s.interns || []).length > 0;
    deskObj = { s, x: hasInterns ? 20 : 14, y: 6 };
    drawDesk(deskObj, ts);
  } else {
    // 구석 방 배경: 벽·창문·시계·화분·마루·팀 카펫 + 직원·의자·책상·컴퓨터
    // desk.y = 8 로 두어 위쪽 말풍선 여백이 과하지 않으면서 책상 다리(y+53=61) 아래에도 바닥 여백(3px)을 확보
    const wallH = 29;
    R(0, 0, PW, wallH, PAL.wall);
    for (let x = 0; x < PW; x += 10) R(x, 0, 1, wallH - 8, PAL.wallStripe);
    R(0, wallH - 8, PW, 6, PAL.wainscot);
    R(0, wallH - 8, PW, 1, PAL.wainscotHi);
    R(0, wallH - 2, PW, 2, PAL.base);
    R(0, 0, 4, PH, PAL.wainscot);
    R(4, 0, 1, PH, PAL.wainscotHi);

    R(5, wallH, PW - 5, PH - wallH, PAL.floorA);
    for (let y = wallH, row = 0; y < PH; y += 7, row++) {
      if (row % 2) R(5, y + 1, PW - 5, 6, PAL.floorB);
      R(5, y, PW - 5, 1, PAL.floorLine);
    }

    const d = new Date();
    const sky = skyAt(d.getHours() + d.getMinutes() / 60);
    drawWindow(52, 2, sky, ts, 0);
    drawClock(10, 3, d);
    drawPlant(7, wallH - 12);

    const rug = teamColor(s.team);
    R(15, wallH + 3, 72, 29, shade(rug, 0.78));
    R(16, wallH + 4, 70, 27, rug);

    deskObj = { s, x: 20, y: 8 };
    drawDesk(deskObj, ts);
  }

  // 🐱 대표 고양이: 모니터 위 식빵 굽기, 배 깔고 내려다보기, 마우스 앞발 잡기 등
  if (isCompanionCatEnabled()) {
    const primaryCat = getPrimaryCatType();
    if (primaryCat !== 'none' && CAT_BREEDS[primaryCat]) {
      drawMiniWidgetMonitorCat(deskObj.x + 36, deskObj.y + 18, primaryCat, ts);
    }
  }

  // 메인 캔버스(petCanvasEl)로 정수 배율 복사
  petCtx.setTransform(1, 0, 0, 1, 0, 0);
  petCtx.imageSmoothingEnabled = false;
  petCtx.clearRect(0, 0, petCanvasEl.width, petCanvasEl.height);
  petCtx.drawImage(art, 0, 0, PW, PH, 0, 0, PW * k, PH * k);

  drawPetCompanionHearts(petCtx, scale, ts);
  if (isDispatchedEmployee(s)) {
    drawPetDispatchedBadge(petCtx, deskObj, scale);
  }

  // 말풍선(선명한 해상도로 위에 그리기, 꼬리가 직원 머리를 가리키도록)
  const a = actOf(s);
  const isMemeActive = currentDevMeme && ts < devMemeExpires;
  if (isMemeActive || a.bubble !== 'none') {
    const h = headAnchor(deskObj, a.pose);
    const cx = h.x * scale, ay = h.y * scale;
    petCtx.setTransform((PW * k) / cssWidth, 0, 0, (PH * k) / cssHeight, 0, 0);
    if (isMemeActive) {
      drawPetBubble(petCtx, cx, ay, currentDevMeme, BUBBLE.thought, ts, cssWidth);
    } else if (a.bubble === 'zzz') {
      // 컴퓨터 책상에 앉아 있을 때는 zzz 말풍선과 부유 애니메이션을 모두 노출
      let text = `${s.icon} ${s.text}`;
      drawPetBubble(petCtx, cx, ay, text, BUBBLE.thought, ts, cssWidth);
      drawPetZzz(petCtx, cx, ay, ts);
      petCtx.globalAlpha = 1;
    } else {
      const elapsed = now() - (s.since || s.last || 0);
      const hasCustomMsg = s.text && s.text.trim() !== '' && s.text !== T('대기 중', 'Standing by') && s.text !== '대기 중' && s.text !== T('대기', 'Idle');
      if (s.act === 'idle' && (!hasCustomMsg || elapsed >= 8000)) {
        // 대기 8초 경과 후 말풍선 닫기
      } else {
        let text = `${s.icon} ${s.text}`;
        if (a.bubble === 'thought') text += '.'.repeat(1 + tick(ts, 450, 3));
        drawPetBubble(petCtx, cx, ay, text, BUBBLE[a.bubble] || BUBBLE.normal, ts, cssWidth);
      }
    }
  }
}

function drawPetBubble(c, cx, anchorY, text, st, t, maxW) {
  const fb = typeof widgetSize !== 'undefined' && widgetSize === 'small' ? 9.5
           : typeof widgetSize !== 'undefined' && widgetSize === 'medium' ? 10.5
           : 11.5;
  c.font = `600 ${fb}px ${FONT}`;
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  const padX = 7, lineH = Math.round(fb * 1.35);
  const maxLineW = Math.max(80, maxW - 20);

  let lines = [];
  if (c.measureText(text).width <= maxLineW) {
    lines = [text];
  } else {
    // 2줄 줄바꿈 지원: 띄어쓰기 기준으로 1차 시도, 없거나 너무 길면 글자 단위 분할
    const words = text.split(' ');
    let line1 = '', line2 = '';
    let usedWords = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line1 ? line1 + ' ' + words[i] : words[i];
      if (c.measureText(test).width <= maxLineW) {
        line1 = test;
        usedWords++;
      } else {
        break;
      }
    }
    if (usedWords === 0) {
      const chars = Array.from(text);
      for (const ch of chars) {
        if (c.measureText(line1 + ch).width <= maxLineW) {
          line1 += ch;
        } else {
          break;
        }
      }
      line2 = text.slice(line1.length).trim();
    } else {
      line2 = words.slice(usedWords).join(' ');
    }

    if (line2) {
      if (c.measureText(line2).width > maxLineW) {
        const chars = Array.from(line2);
        while (chars.length > 3 && c.measureText(chars.join('') + '…').width > maxLineW) chars.pop();
        line2 = chars.join('') + '…';
      }
      lines = [line1, line2];
    } else {
      lines = [line1];
    }
  }

  const maxWInLines = Math.max(...lines.map(l => Math.ceil(c.measureText(l).width)));
  const w = Math.min(maxLineW + padX * 2, maxWInLines + padX * 2);
  const h = lines.length * lineH + 6;
  const lift = st.pulse ? Math.round(Math.abs(Math.sin(t / 220)) * 2) : 0;
  const x = clamp(Math.round(cx - w / 2), 5, Math.max(5, maxW - w - 5));
  const y = Math.max(2, Math.round(anchorY - h - 6 - lift));

  c.lineWidth = 1.8;
  c.strokeStyle = st.border;
  c.fillStyle = st.bg;
  pixelBox(c, x, y, Math.round(w), Math.round(h), 2);
  c.fill();
  c.stroke();

  // 말풍선 꼬리(생각 방울 또는 삼각형 꼬리)
  const tx = clamp(Math.round(cx), x + 8, x + w - 8);
  pixelTail(c, tx, y + Math.round(h), st.thought);

  c.fillStyle = st.fg;
  for (let i = 0; i < lines.length; i++) {
    const ly = y + 3 + (i + 0.5) * lineH;
    c.fillText(lines[i], x + padX, ly);
  }
}

function drawPetZzz(c, cx, y, t) {
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  for (let i = 0; i < 3; i++) {
    const p = (t / 1500 + i / 3) % 1;
    c.globalAlpha = 1 - p;
    c.fillStyle = '#a78bfa';
    c.font = `800 ${10 + i * 2}px ${FONT}`;
    c.fillText('z', cx + 3 + p * 8 + i * 4, y - 2 - p * 16 - i * 3);
  }
  c.globalAlpha = 1;
}
setInterval(() => {
  // 아이스브레이킹(개발자 밈) 주기 확인 (위젯/메인화면 상태 무관하게 상시 확인)
  checkDevMemeTimer();

  if (widgetOn()) renderWidget();
  else if (!selectedId || panelEl.hidden || drawerFolded) return;
  else {
    const s = data.sessions.find((x) => x.id === selectedId);
    if (s) $('pLast').textContent = lastLine(s);
  }
}, 3000);   // "N분 전" 갱신 및 아이스브레이킹 밈 주기 확인

/** 책상이 하나도 없을 때 왜 비었는지 알려 준다. */
function refreshEmpty(shown) {
  emptyEl.hidden = shown > 0;
  if (shown > 0) return;
  const [big, msg, dim] =
    REMOTE && remoteError && data.sessions.length === 0 ? [T('📱 PC와 아직 이어지지 않았어요', '📱 Not connected to the PC yet'), remoteError, '']
    : data.sessions.length === 0 ? [T('🏢 아직 출근한 직원이 없어요', '🏢 Nobody has come to work yet'),
      T('Claude Code에서 대화를 시작하면 책상에 직원이 나타납니다.', 'Start a conversation in Claude Code and an employee appears at a desk.'),
      T(`최근 ${windowLabel()} 안에 대화한 세션을 봅니다(⚙️ 설정 → 표시 기간).`, `Shows sessions active in the last ${windowLabel()} (⚙️ Settings → Display period).`)]
    : searchQuery.trim() ? [T(`🔍 '${searchQuery.trim()}' 검색 결과가 없어요`, `🔍 No matches for '${searchQuery.trim()}'`),
      T('다른 검색어를 입력하거나 Esc를 눌러 검색을 닫아 보세요.', 'Try another keyword or press Esc to clear the search.'), '']
    : waitOnly ? [T('🙌 기다리는 직원이 없어요', '🙌 Nobody is waiting'), T('모두 알아서 일하거나 쉬는 중입니다.', 'Everyone is working or resting on their own.'),
      T("⚙️ 설정 → 직원 표시 → '✋ 기다리는 직원만 보기'를 끄면 모두 보입니다.", "Turn off ⚙️ Settings → Employees → '✋ Only show who's waiting' to see everyone.")]
    : pickMode === 'manual' && pickedCount() === 0 ? [T('🗂️ 보일 직원을 아직 고르지 않았어요', '🗂️ No employees picked yet'),
      T('⚙️ 설정 → 직원 표시에서 체크하면 책상에 앉습니다.', 'Check them in ⚙️ Settings → Employees to seat them.'), T('고르는 방식: 직접 고르기', 'How to pick: Choose manually')]
    : [T('🚪 모두 퇴근했어요', '🚪 Everyone has gone home'),
      T("⚙️ 설정에서 '퇴근한 직원 보이기'를 켜면 빈 책상이 보입니다.", "Turn on 'Show employees who went home' in ⚙️ Settings to see their empty desks."), ''];
  $('emptyBig').textContent = big;
  $('emptyMsg').textContent = msg;
  $('emptyDim').textContent = dim;
}

function refreshButtons() {
  btnAway.classList.toggle('off', !showAway);
  btnAway.title = showAway ? T('퇴근한 직원 숨기기', 'Hide employees who went home') : T('퇴근한 직원 보이기', 'Show employees who went home');
  btnPin.classList.toggle('on', pinned);
  btnPin.title = pinned ? T('항상 위에 표시 끄기', 'Turn off always on top') : T('항상 위에 표시', 'Always on top');
}

// HUD 버튼과 설정 패널이 같은 함수를 써서 어느 쪽에서 바꿔도 양쪽 표시가 맞는다
function setShowAway(v) {
  showAway = v;
  store.set('showAway', v);
  refreshButtons();
  refreshHud();
  refreshSettings();
}

function setPinned(v) {
  pinned = v;
  store.set('pinned', v);
  send({ cmd: 'topmost', value: v });
  refreshButtons();
  refreshSettings();
  if (v) markQuest('pin_window');
}

function setOfficeName(v) {
  officeName = v.trim();
  store.set('officeName', officeName);
  refreshHud();   // 창 제목
  shareToApp();
  if (officeName && officeName !== DEFAULT_OFFICE) markQuest('rename_company');
}

function setWindowHours(v) {
  windowHours = v;
  store.set('windowHours', v);
  send({ cmd: 'window', hours: v });   // 바뀐 기간은 다음 스냅샷부터 반영된다
  refreshHud();
  refreshSettings();
}

function setMaxShown(v) {
  maxShown = Math.min(SHOWN_MAX, Math.max(SHOWN_MIN, v));
  store.set('maxShown', maxShown);
  pickNoteUntil = 0;   // 예전 인원 기준 안내가 남지 않게
  refreshHud();
  refreshSettings();
}

function setPickMode(v) {
  // 처음 직접 고르기로 바꿀 때는 지금 보이는 직원을 체크해 둔다(빈 사무실에서 시작하지 않게)
  if (v === 'manual' && pickedCount() === 0) visibleSessions().forEach((s) => pickedIds.add(s.id));
  pickMode = v;
  store.set('pickMode', v);
  pickNoteUntil = 0;
  savePicked();
  refreshHud();
  refreshSettings();
}

const savePicked = () => store.set('picked', [...pickedIds].slice(-200));   // 지난 세션 ID가 끝없이 쌓이지 않게

let pickNoteUntil = 0;   // "최대 N명만" 안내를 보여 주는 동안(밀리초 시각)

function togglePick(id, checked) {
  if (checked && pickedCount() >= maxShown) {
    // 막고 안내만 한다. 체크 상태는 아래 refreshSettings 가 pickedIds 대로 되돌린다
    pickNoteUntil = Date.now() + 4000;
    setTimeout(refreshSettings, 4100);
  } else {
    pickNoteUntil = 0;   // 제대로 고쳤으면 막혔다는 안내는 바로 내린다
    if (checked) pickedIds.add(id);
    else pickedIds.delete(id);
    savePicked();
    refreshHud();
  }
  refreshSettings();
}

// 훅 연결·해제는 전역 설정을 바꾸는 일이라 앱(C#)이 확인 창을 띄운 뒤 처리하고, 결과는 다음 스냅샷(data.hooks)으로 온다
const toggleHooks = () => send({ cmd: 'hooks' });

btnAway.addEventListener('click', () => setShowAway(!showAway));
if (btnPet) btnPet.addEventListener('click', () => setPet(!petOn()));
btnWidget.addEventListener('click', () => setWidget(!widgetOn()));
btnToday.addEventListener('click', () => {   // 📊 오늘의 근무 일지 — 다시 누르면 닫기
  const open = selectedId === REPORT_ID && !panelEl.hidden;
  if (!open && !settingsEl.hidden) setSettingsOpen(false);
  selectedId = open ? null : REPORT_ID;
  drawerFolded = false;
  renderPanel();
  if (!open) markQuest('view_worklog');
});
if (btnAchieve) {
  btnAchieve.addEventListener('click', () => {
    if (achieveModalEl && !achieveModalEl.hidden) {
      closeAchieveModal();
    } else {
      openAchieveModal();
    }
  });
}
if (btnShop) btnShop.addEventListener('click', openShopModal);

// 📢 브로드캐스트 모달 이벤트 바인딩
if (btnBroadcast) btnBroadcast.addEventListener('click', openBroadcastModal);
if (bcCloseBtn) bcCloseBtn.addEventListener('click', closeBroadcastModal);
if (bcSendBtn) bcSendBtn.addEventListener('click', sendBroadcast);
if (bcPromptInput) {
  bcPromptInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendBroadcast(); } });
  bcPromptInput.addEventListener('input', () => { if (bcSent && bcPromptInput.value) { bcSent = null; bcSay(''); renderBroadcast(); } });   // 새로 쓰기 시작하면 지난 결과는 치운다
  $('bcQuick').addEventListener('click', () => toggleQuick($('bcQuick'), bcPromptInput, (text) => {   // 여러 명에게 가므로 바로 보내지 않고 칸에 넣는다
    bcPromptInput.value = text;
    bcPromptInput.dispatchEvent(new Event('input'));
    bcPromptInput.focus();
  }, '', true));
}

// 🌙 야간 당직 모달 이벤트 바인딩
if (btnNightShift) btnNightShift.addEventListener('click', openNightShiftModal);
if (nsCloseBtn) nsCloseBtn.addEventListener('click', closeNightShiftModal);
if (nsToggleBtn) nsToggleBtn.addEventListener('click', toggleNightShift);
if (nsCopyBtn) nsCopyBtn.addEventListener('click', copyNightShiftReport);

if (btnCoins) btnCoins.addEventListener('click', openShopModal);
$('btnShopQuick')?.addEventListener('click', openShopModal);
$('btnWrapped')?.addEventListener('click', openWrappedModal);
$('wrappedClose')?.addEventListener('click', closeWrappedModal);
$('arcadeClose')?.addEventListener('click', closeArcadeModal);
$('arcadeStartBtn')?.addEventListener('click', startArcadeGame);
$('arcadeCanvas')?.addEventListener('click', onArcadeCanvasClick);
$('acTabDaily')?.addEventListener('click', () => {
  achieveCurTab = 'daily';
  renderAchieveModal();
});
if (shopCloseBtn) shopCloseBtn.addEventListener('click', closeShopModal);
const shopCoinBadgeEl = $('shopCoinsTotal')?.parentElement;
if (shopCoinBadgeEl) {
  shopCoinBadgeEl.style.cursor = 'default';
  shopCoinBadgeEl.removeAttribute('title');
}
btnPin.addEventListener('click', () => setPinned(!pinned));
if (btnHook) btnHook.addEventListener('click', toggleHooks);

// ⋯ 상단 HUD 더보기 메뉴 제어
const btnMore = $('btnMore'), hudMoreMenuEl = $('hudMoreMenu');
if (btnMore && hudMoreMenuEl) {
  btnMore.addEventListener('click', (e) => {
    e.stopPropagation();
    hudMoreMenuEl.hidden = !hudMoreMenuEl.hidden;
    btnMore.classList.toggle('on', !hudMoreMenuEl.hidden);
  });
  document.addEventListener('click', (e) => {
    if (!hudMoreMenuEl.hidden && !hudMoreMenuEl.contains(e.target) && e.target !== btnMore) {
      hudMoreMenuEl.hidden = true;
      btnMore.classList.remove('on');
    }
  });
  hudMoreMenuEl.querySelectorAll('.more-item').forEach((b) => {
    b.addEventListener('click', () => {
      hudMoreMenuEl.hidden = true;
      btnMore.classList.remove('on');
    });
  });
}

// Claude Code 연결 = 상태 알림(data.hooks)과 휴대폰 지시·승인(remoteState.installed)을 한 번에 넣고 뺀다(앱이 확인 창을 띄운다)
const claudeConnected = () => !!data.hooks && data.hooks.state !== 'off' && !!remoteState?.installed;

function hookStatus() {
  const h = data.hooks;
  if (!h) return { text: T('확인 중…', 'Checking…'), tone: 'var(--dim)' };
  if (h.state === 'error') return { text: '⚠️ ' + (h.error || T('알림을 받지 못하는 중', 'Not receiving')), tone: '#ffb347' };
  if (h.state === 'off') return { text: T('🔕 연결 안 됨 — Claude가 승인을 기다리는지 짐작만 해요', '🔕 Not connected — whether Claude is waiting is only guessed'), tone: 'var(--dim)' };
  if (!remoteState?.installed) return { text: T('⚠️ 휴대폰 지시·승인까지 받으려면 [다시 연결]', '⚠️ Click [Reconnect] to also take phone instructions and approvals'), tone: '#ffb347' };
  return { text: T('🔔 연결됨', '🔔 Connected') + (h.last ? T(` · 마지막 알림 ${fmtTime(h.last)}`, ` · last notice ${fmtTime(h.last)}`) : T(' · 아직 받은 알림 없음', ' · nothing received yet')), tone: '#7dffa0' };
}

/** 상단 🔕 버튼: 연결이 안 됐거나 덜 됐을 때만 보인다(누르면 연결). 다 연결되면 숨긴다. */
function refreshHookButton() {
  if (!btnHook) return;
  const h = data.hooks;
  btnHook.hidden = !h || REMOTE || (h.state === 'on' && !!remoteState?.installed);   // 연결은 PC에서만
  if (btnHook.hidden) return;
  btnHook.classList.toggle('off', h.state === 'off');
  btnHook.classList.toggle('warn', h.state === 'error');
  btnHook.textContent = h.state === 'error' ? '⚠️' : '🔕';
  btnHook.title = hookStatus().text + T('\n클릭: Claude Code와 연결', '\nClick: connect to Claude Code');
}

// ───────────────────────────── 휴대폰 연결(앱 쪽 설정) ─────────────────────────────
// 앱(C#)이 {type:"cloud"} 로 상태를 알려 준다: configured, enabled, state(off·starting·on·error), error, notice, last, local, phoneEdit, url(QR 주소)
// 휴대폰 연결은 무료 서버(모두가 함께 쓰는 Firebase — 내 PC·휴대폰만 아는 키로 잠가서 보내므로 서버도 남도 못 읽음)를 거친다. 따로 설정할 것은 없다.

let cloud = null;
let cloudQrShown = false;      // QR에는 해독 키가 들어 있어 누를 때만 보인다

function onCloud(msg) {
  cloud = msg;
  refreshSettings();
  if (msg && (msg.enabled || msg.state === 'on')) markQuest('mobile_register');
}

// 앱 쪽 설정(app.json·시작 프로그램 등록·알림·새 버전) — 앱이 {type:"app", ...} 로 알려 준다
let appSettings = null;

function onApp(msg) {
  appSettings = msg;
  if (msg.widgetSize && msg.widgetSize !== widgetSize) {
    setWidgetSize(msg.widgetSize, true);
  }
  if (msg.appMode && msg.appMode !== appMode) {
    setAppMode(msg.appMode, true);
  }
  const targetPetMode = msg.petIsland ? 'island' : (msg.petWalk ? 'shimeji' : 'normal');
  if (targetPetMode !== petMode && (!WIDGET_WINDOW || !params.has('island') || msg.petIsland !== true)) {
    setPetDisplayMode(targetPetMode, true);
  }
  btnSettings.classList.toggle('dot', !!msg.update?.newer);   // 새 버전이 나오면 ⚙️ 에 점
  if (!WIDGET_WINDOW && !SETTINGS_WINDOW && !!msg.widget !== document.body.classList.contains('widget')) applyWidget();
  applyPetState();
  if (WIDGET_WINDOW || (DEMO && petOn())) renderPet();
  if (selectedId) renderPanel();
  refreshSettings();
}

/** 앱이 저장한 뒤 실제 값을 {type:"app"} 로 다시 알려 준다(못 바꿨으면 스위치가 되돌아간다). */
const setAppSetting = (key, value) => send({ cmd: 'app-setting', key, value });
const appReady = () => !DEMO && !!appSettings;
const openUrl = (url) => send({ cmd: 'open-url', url });   // 앱이 바깥 브라우저로 연다(정해 둔 주소만)

function cloudStatus() {
  const c = cloud;
  if (!c) return { text: T('확인 중…', 'Checking…'), tone: 'var(--dim)' };
  if (!c.enabled) return c.notice ? { text: c.notice, tone: '#ffb347' } : { text: T('꺼짐', 'Off'), tone: 'var(--dim)' };
  const note = c.notice ? ` · ${c.notice}` : '';   // 예: 무료 서버로 옮겼으니 QR을 다시 찍으라는 안내
  if (c.state === 'error') return { text: '⚠️ ' + (c.error || T('보내지 못하는 중', 'Not sending')) + note, tone: '#ffb347' };
  if (c.state === 'on') return { text: T(`✅ 연결됨 · 마지막 ${fmtTime(c.last)}`, `✅ Connected · last ${fmtTime(c.last)}`) + note, tone: '#7dffa0' };
  return { text: T('연결 중…', 'Connecting…') + note, tone: 'var(--dim)' };
}

const DONE_CHOICES = [[5, T('5분', '5 min')], [10, T('10분', '10 min')], [30, T('30분', '30 min')], [60, T('1시간', '1 hour')]];
const doneLabel = () => (DONE_CHOICES.find(([m]) => m === appSettings?.notifyDoneMinutes)
  || [0, T(`${appSettings?.notifyDoneMinutes ?? 10}분`, `${appSettings?.notifyDoneMinutes ?? 10} min`)])[1];

function updateStatus() {
  const u = appSettings?.update;
  if (!u) return { text: T('확인 중…', 'Checking…'), tone: 'var(--dim)' };
  const ins = u.install || {};   // 앱 안 업데이트 진행: downloading(퍼센트) → installing → (새 버전으로 다시 켜짐) / error
  if (ins.state === 'downloading') return { text: T(`⬇️ 새 버전 받는 중 ${ins.percent}%`, `⬇️ Downloading ${ins.percent}%`), tone: '#a9c8ff' };
  if (ins.state === 'installing') return { text: T('🔧 확인하고 바꾸는 중… 곧 다시 켜집니다', '🔧 Verifying and installing… restarting soon'), tone: '#a9c8ff' };
  if (ins.state === 'error') return { text: `⚠️ ${ins.error || T('업데이트하지 못했습니다', 'Update failed')}`, tone: '#ffb347' };
  if (u.newer) return { text: T(`🎉 새 버전 ${u.latest} 이 나왔어요`, `🎉 Version ${u.latest} is out`), tone: '#7dffa0' };
  if (u.error) return { text: `⚠️ ${u.error}`, tone: '#ffb347' };
  if (u.latest) return { text: T(`최신 버전입니다 · 확인 ${fmtTime(u.checkedAt)}`, `Up to date · checked ${fmtTime(u.checkedAt)}`), tone: 'var(--dim)' };
  return { text: u.checkedAt ? T('아직 공개된 버전이 없어요', 'No release yet') : T('아직 확인 전(켠 뒤 30초쯤)', 'Not checked yet (about 30 s after start)'), tone: 'var(--dim)' };
}

// ───────────────────────────── 설정 패널 ─────────────────────────────
// 항목을 늘릴 때는 SETTINGS 에 한 줄 추가하면 화면은 저절로 그려진다.
// 설정은 가운데 팝업 — 묶음(section)마다 tab(SETTINGS_TABS 의 id)과 소제목(title, 없으면 소제목 없이)을 정한다. 같은 탭의 묶음은 SETTINGS 순서대로.
//   toggle : get() / set(v)                       — 켜고 끄는 스위치
//   number : get() / set(v) / min / max / unit    — − 값 + 조절
//   choice : get() / set(v) / options[[값, 글]]   — 여러 개 중 하나(이름 아래 한 줄로)
//   action : label() / run() / status()           — 버튼(앱이 확인 창을 띄우는 일 등)과 지금 상태 글
//   text   : get() / set(v) / placeholder / max   — 글 입력칸(치는 대로 저장)
//   picker :                                      — 직원 체크 목록(직접 고르기)
//   hours  : getStart/setStart/getEnd/setEnd      — 시작~끝 시각(방해 금지 시간대)
//   cloudqr:                                      — 휴대폰 연결 QR(주소 복사·키 새로 만들기)
//   공통   : name, desc(글 또는 함수), shown()이 false 면 숨김, enabled()가 false 면 잠금(toggle·action)
//            pcOnly: true — PC 앱에서만 바꿀 수 있는 것(휴대폰 보기에서는 빼고 그린다)
// 화면에서만 쓰는 값은 store(localStorage)에 두고, 앱(C#)이 알아야 하는 값은 host.postMessage 로 넘긴다.

const SETTINGS = [
  // 🏢 1. 화면 & 테마 (Display & Theme)
  {
    tab: 'display',
    items: [
      { type: 'choice', name: T('화면 동작 모드', 'Operation Mode'), pcOnly: true,
        desc: T('사무실 환경에 맞는 화면 모드를 선택합니다. 오피스 모드는 캐릭터/가구 등 게임 요소를 제외한 깔끔한 비즈니스 대시보드로 동작합니다.', 'Choose operation mode. Office Mode provides a clean business dashboard without game graphics.'),
        options: [['basic', T('기본 모드 (픽셀 오피스)', 'Basic Mode (Pixel Office)')], ['office', T('오피스 모드 (비즈니스 대시보드)', 'Office Mode (Business Dashboard)')]],
        get: () => getAppMode(),
        set: (v) => { setAppMode(v); refreshSettings(); } },
      { type: 'text', name: T('사무실 이름', 'Office name'), desc: T('벽 간판과 창 제목(작업표시줄)에 씁니다. 비우면 기본 이름입니다.', 'Shown on the wall sign and the window title (taskbar). Leave empty for the default.'), pcOnly: true,
        placeholder: DEFAULT_OFFICE, max: 30, get: () => officeName, set: setOfficeName },
      { type: 'choice', name: '화면 언어 / Language', pcOnly: true,
        desc: T('화면·말풍선·알림을 이 언어로 보여 줍니다. 휴대폰 화면도 PC를 따라갑니다.', 'Screen, speech bubbles and notifications use this language. The phone follows the PC.'),
        options: [['ko', '한국어'], ['en', 'English']], get: () => LANG, set: setLanguage },
      { type: 'choice', name: T('프로그램 아이콘', 'App Icon'), pcOnly: true,
        desc: T('창·작업표시줄·알림 영역(트레이)에 표시할 프로그램 기본 아이콘을 선택합니다. 변경 시 프로그램을 재시작합니다.',
          'Choose the application icon for the window, taskbar, and tray. The app will restart to apply.'),
        options: [
          ['a', T('아이콘 A (기본)', 'Icon A (Default)')],
          ['b', T('아이콘 B', 'Icon B')],
          ['c', T('아이콘 C', 'Icon C')],
        ],
        get: () => appSettings?.appIcon || 'a',
        set: (v) => {
          const cur = appSettings?.appIcon || 'a';
          if (v === cur) return;
          const labels = {
            a: T('아이콘 A', 'Icon A'),
            b: T('아이콘 B', 'Icon B'),
            c: T('아이콘 C', 'Icon C'),
          };
          const name = labels[v] || v;
          const ok = confirm(T(
            `아이콘을 '${name}'(으)로 변경하시겠습니까?\r\n\r\n아이콘을 적용하려면 프로그램을 다시 시작해야 합니다. 지금 재실행하시겠습니까?`,
            `Change icon to '${name}'?\r\n\r\nThe application needs to restart to apply the new icon. Restart now?`
          ));
          if (!ok) {
            refreshSettings();
            return;
          }
          send({ cmd: 'change-app-icon', icon: v });
        },
        enabled: appReady },
    ],
  },
  {
    tab: 'display', title: T('화면 보기 & 조명', 'Display & Lighting'),
    items: [
      { type: 'choice', name: T('아이콘 표시 방식', 'Icon Display Style'),
        desc: T('상태 아이콘·버튼·말풍선의 아이콘 표시 방식을 선택합니다. (픽셀 도트 아트 / 시스템 이모지)', 'Choose icon display style for status, buttons, and bubbles. (Pixel art or system emojis)'),
        options: [
          ['pixel', T('픽셀', 'Pixel')],
          ['emoji', T('이모지', 'Emoji')],
        ],
        get: () => getIconStyle(),
        set: (v) => { setIconStyle(v); refreshSettings(); } },
      { type: 'choice', name: T('사무실 크기', 'Office size'),
        desc: T('화면에 맞춘 크기에서 작게·크게 바꿉니다. 크게 하면 넘치는 만큼 아래로 스크롤합니다.', 'Smaller or larger than fit-to-window. When larger, scroll down for the rest.'),
        options: [[-2, T('더 작게', 'Smallest')], [-1, T('작게', 'Smaller')], [0, T('맞춤', 'Fit')], [1, T('크게', 'Larger')], [2, T('더 크게', 'Largest')]],
        get: () => zoom, set: (v) => { setOfficeZoom(v); } },
      { type: 'toggle', name: T('휴게실 · 회의실', 'Lounge & meeting room'),
        shown: () => getAppMode() !== 'office',
        desc: T('1분 넘게 쉬는 직원은 휴게실로, 인턴에게 일을 맡긴 직원은 회의실로 걸어갑니다. 직원이 많아 자리가 모자라면 방을 숨깁니다.',
          'Employees idle for over a minute walk to the lounge, and those with interns at work walk to the meeting room. Hidden when there is no space.'),
        get: roomsOn, set: (v) => { store.set('rooms', v); } },
      { type: 'choice', name: T('사무실 조명 (낮/밤)', 'Office Lighting'),
        shown: () => getAppMode() !== 'office',
        desc: T('실제 시간 연동 또는 원하는 감성의 오피스 조명 분위기를 선택합니다.', 'Choose ambient lighting mode (Auto synced with PC clock, day, dusk, night shift).'),
        options: [
          ['auto', T('자동 (현재 시각 연동)', 'Auto (Sync clock)')],
          ['day', T('낮 (상쾌한 낮)', 'Day')],
          ['dusk', T('노을 (따스한 저녁)', 'Dusk')],
          ['night', T('야근 (차분한 야경 조명)', 'Night Shift')],
        ],
        get: () => store.get('light_mode', 'auto'),
        set: (v) => { store.set('light_mode', v); refreshSettings(); } },
      { type: 'toggle',
        name: T('📺 레트로 CRT 스캔라인', '📺 Retro CRT Scanlines'),
        shown: () => getAppMode() !== 'office',
        desc: T('픽셀 그래픽 화면 위에 고전 브라운관(CRT) 모니터의 주사선 질감을 입힙니다. (GPU 가속 CSS 오버레이로 성능 부하 0%)',
          'Applies retro CRT monitor scanline texture over pixel graphics. (Zero performance cost via GPU-accelerated CSS)'),
        get: () => getScanlineEnabled(),
        set: (v) => { setScanline(v); } },
      { type: 'choice',
        name: T('스캔라인 스타일', 'Scanline Style'),
        shown: () => getAppMode() !== 'office' && getScanlineEnabled(),
        desc: T('원하는 감성의 레트로 브라운관 주사선 질감과 농도를 선택합니다.',
          'Choose the desired retro CRT scanline pitch, glow and depth.'),
        options: [
          ['soft', T('은은한 CRT (2px, 추천)', 'Soft CRT (2px, Recommended)')],
          ['arcade', T('아케이드 레트로 (3px)', 'Arcade Retro (3px)')],
          ['phosphor', T('RGB 형광 글로우', 'Phosphor RGB Glow')],
          ['heavy', T('딥 레트로 (4px)', 'Deep Retro (4px)')],
        ],
        get: () => getScanlineStyle(),
        set: (v) => { setScanline(true, v); } },
      { type: 'toggle', name: T('작게 보기(목록)', 'Compact view (list)'),
        desc: () => (REMOTE ? T('사무실 그림 대신 직원·상태를 한 줄씩 보여 줍니다. 상단 📋 버튼과 같습니다.', 'Shows one line per employee instead of the office picture. Same as the 📋 button.')
          : T('창을 작게 줄이고 직원·상태만 한 줄씩 보여 줍니다(맨 위에 떠 있음). 상단 📋 버튼과 같고, 크기·위치는 보통 창과 따로 기억합니다.',
            'Shrinks the window to one line per employee (stays on top). Same as the 📋 button, and its size and position are remembered separately.')),
        get: widgetOn, set: setWidget, enabled: () => LOCAL_WIDGET || appReady() },
    ],
  },

  // 🪟 2. 바탕화면 위젯 (Desktop Widget)
  {
    tab: 'widget',
    items: [
      { type: 'petcfg', pcOnly: true, enabled: () => LOCAL_PET || appReady() },
      {
        type: 'toggle',
        name: T('↕️ 내용 맞춤 높이 자동 조절', '↕️ Auto-fit height to content'),
        pcOnly: true,
        desc: T('승인·질문 카드나 답변 내용에 맞춰 미니위젯 높이를 자동으로 늘리고 줄입니다. 바탕화면 하단 모서리를 고정한 채 위쪽으로만 확장되어 작업표시줄이나 화면 바깥으로 벗어나지 않습니다.',
          'Automatically expands and shrinks the mini-widget height to fit question cards and replies. Anchored at the bottom edge so it grows upward without overflowing the screen.'),
        get: petAutoFitHeightOn,
        set: (v) => { setPetAutoFitHeight(v); refreshSettings(); }
      },
      {
        type: 'choice',
        name: T('위젯 크기', 'Widget size'),
        pcOnly: true,
        desc: T('바탕화면 미니위젯의 크기와 픽셀 그래픽 규모를 선택합니다 (픽셀 그래픽이 다소 크고 부담스러울 때 보통 또는 작게로 축소).',
          'Adjusts the size and pixel graphic scale of the desktop mini-widget (reduce to Medium or Small if the graphic feels too large).'),
        options: [
          ['large', T('크게 (기본)', 'Large (Default)')],
          ['medium', T('보통', 'Medium')],
          ['small', T('작게', 'Small')],
        ],
        get: () => getWidgetSize(),
        set: (v) => { setWidgetSize(v); refreshSettings(); }
      },
      {
        type: 'choice',
        name: T('💡 아이스브레이킹 개발자 밈 주기', '💡 Icebreaker Dev Memes Interval'),
        pcOnly: true,
        shown: () => getAppMode() !== 'office',
        desc: T('코딩 중 가벼운 활력을 위해 주기적으로 개발자 유머와 명언을 말풍선으로 띄웁니다 (미니위젯 상단 💡 버튼으로 즉시 보기 가능).',
          'Pops up developer humor and quotes periodically to break the ice (also available instantly via 💡 in MiniWidget).'),
        options: [
          [0, T('끔 (직접 💡 클릭할 때만)', 'Off (manual click only)')],
          [30, T('30분마다', 'Every 30 minutes')],
          [60, T('1시간마다', 'Every 1 hour')],
          [120, T('2시간마다', 'Every 2 hours')],
          [180, T('3시간마다', 'Every 3 hours')],
          [240, T('4시간마다', 'Every 4 hours')],
        ],
        get: () => {
          let v = Number(store.get('memeInterval', 60));
          if (v > 0 && v < 30) {
            v = 60;
            store.set('memeInterval', 60);
          }
          return v;
        },
        set: (v) => {
          store.set('memeInterval', Number(v));
          store.set('lastMemeAt', Date.now());
          refreshSettings();
        }
      },
      {
        type: 'toggle',
        name: T('💡 아이스브레이킹 효과음', '💡 Icebreaker Sound Effect'),
        pcOnly: true,
        shown: () => getAppMode() !== 'office',
        desc: T('개발자 밈이 팝업될 때 재생되는 효과음을 켜거나 끕니다.', 'Play a sound effect when a developer meme pops up.'),
        get: () => store.get('memeSound', true) !== false,
        set: (v) => { store.set('memeSound', v); refreshSettings(); }
      },
    ],
  },

  // 🎵 3. 코딩 BGM (Coding BGM)
  {
    tab: 'music',
    items: [
      {
        type: 'toggle',
        name: T('🎵 코딩 BGM (내장 OST / YouTube)', '🎵 Coding BGM (Built-in / YouTube)'),
        desc: () => (lofiBgmState.source === 'youtube'
          ? T('현재 [YouTube 코딩음악] 모드입니다. 켜거나 끕니다.', 'Connected to [YouTube Coding Music]. Toggle on/off.')
          : T('현재 [내장 Lo-Fi 5곡] 모드입니다. 켜거나 끕니다.', 'Connected to [Built-in Lo-Fi 5 Tracks]. Toggle on/off.')),
        get: () => lofiBgmState.enabled,
        set: (v) => setBgmPlaying(v)
      },
      {
        type: 'toggle',
        name: T('🎛️ 메인화면 BGM 플레이바 표시', '🎛️ Show BGM Player Bar on Main Screen'),
        desc: T('메인 사무실 하단 우측에 플로팅 BGM 플레이바(재생·정지·볼륨·플레이리스트·알약 접기)를 띄웁니다.',
                'Shows a floating BGM player bar (play/pause, volume, playlist popover, compact pill) at the bottom-right of the main office.'),
        get: () => lofiBgmState.showMainBar,
        set: (v) => setBgmShowMainBar(v)
      },
      { type: 'lofi_mixer' }
    ],
  },

  // 👥 4. 직원 & 팀 (Staff & Teams)
  {
    tab: 'staff',
    items: [
      { type: 'action', name: T('❓ 세션이 안 보여요 (도움말/Q&A)', '❓ Session not appearing? (FAQ)'), pcOnly: false,
        desc: T('Claude 데스크톱(MCP), Claude Code 터미널 세션이 사무실에 나타나지 않거나 사라졌을 때 점검 사항을 확인합니다.',
                'Troubleshooting checklist and Q&A when Claude Desktop (MCP) or Claude Code sessions do not appear in the office.'),
        label: () => T('Q&A 보기', 'View FAQ'),
        run: openSessionFaqModal },
      { type: 'choice', name: T('표시 기간', 'Display period'), pcOnly: true,
        desc: () => T(`마지막 대화가 ${windowLabel()} 안에 있는 세션만 사무실에 들입니다(파일 수정 시각이 아니라 실제 대화 시각 기준). 3시간 넘게 조용하면 퇴근(🚪)으로 보입니다.`,
          `Only sessions whose last message is within ${windowLabel()} come to the office (by actual message time, not file edit time). After 3 quiet hours they go home (🚪).`),
        options: WINDOW_CHOICES, get: () => windowHours, set: setWindowHours },
      { type: 'choice', name: T('직원 성별', 'Employee Gender'),
        desc: T('새 세션 추가 시 기본 성별 및 전체 직원의 성별을 설정합니다. (선택 시 모든 직원의 성별이 일괄 적용됩니다)',
          'Default gender for new sessions and all employees. (Changing will apply to all employees)'),
        options: [
          ['random', T('🎲 랜덤 (기본)', '🎲 Random (Default)')],
          ['male', T('👦 남자', '👦 Male')],
          ['female', T('👧 여자', '👧 Female')],
        ],
        get: () => store.get('staff_gender', 'random'),
        set: (v) => {
          const prev = store.get('staff_gender', 'random');
          if (v === prev) return;
          const targetName = v === 'male' ? T('남자', 'Male') : v === 'female' ? T('여자', 'Female') : T('랜덤', 'Random');
          const msg = T(
            `모든 직원의 성별을 '${targetName}'(으)로 일괄 변경하시겠습니까?
기존에 설정된 모든 세션의 성별과 모습이 재설정됩니다.`,
            `Change gender of all employees to '${targetName}'?
All current session employee genders and looks will be reset.`
          );
          if (!confirm(msg)) {
            refreshSettings();
            return;
          }
          store.set('staff_gender', v);
          const allIds = new Set([
            ...(data.sessions || []).map((s) => s.id),
            ...Object.keys(notes)
          ]);
          for (const id of allIds) {
            let g;
            if (v === 'male') g = 'm';
            else if (v === 'female') g = 'f';
            else g = Math.random() < 0.5 ? 'm' : 'f';
            notes[id] = { ...noteOf(id), gender: g, t: Date.now() };
          }
          lookCache.clear();
          store.set('notes', notes);
          shareToApp();
          send({ cmd: 'gender-update', gender: v });
          refreshSettings();
          refreshHud();
          if (selectedId) renderPanel();
          if (petOn()) renderPet();
          if (appMode === 'office') renderCleanOffice();
          showToast(T(`모든 직원의 성별이 '${targetName}'(으)로 변경되었습니다.`, `All employee genders updated to '${targetName}'.`), '👥');
        } },
      { type: 'toggle', name: T('퇴근한 직원 보이기', 'Show employees who went home'), desc: T('퇴근(🚪)한 직원의 빈 책상도 사무실에 남겨 둡니다. 상단 🚪 버튼과 같습니다.', 'Keeps the empty desks of employees who went home (🚪). Same as the 🚪 button at the top.'),
        get: () => showAway, set: setShowAway },
      { type: 'toggle', name: T('✋ 기다리는 직원만 보기', "✋ Only show who's waiting"),
        desc: T('승인·질문을 기다리는 직원만 책상에 앉힙니다. 직원이 많을 때 휴대폰에서 확인하기 좋습니다.', 'Seats only employees waiting for an approval or an answer. Handy on a phone when there are many.'),
        get: () => waitOnly, set: (v) => { waitOnly = v; store.set('waitOnly', v); layoutKey = ''; refreshHud(); refreshSettings(); } },
      { type: 'number', name: T('보일 인원', 'Max employees'), desc: T('책상에 앉힐 최대 인원입니다. 넘쳐서 숨겨진 직원은 상단 요약에 🙈로 개수가 표시됩니다.', 'The most employees seated at desks. Any hidden beyond this are counted as 🙈 in the top bar.'),
        min: SHOWN_MIN, max: SHOWN_MAX, unit: T('명', ''), get: () => maxShown, set: setMaxShown },
      { type: 'choice', name: T('고르는 방식', 'How to pick'),
        desc: () => (pickMode === 'manual'
          ? T('체크한 직원만 앉힙니다. 새로 출근한 직원은 아래 목록에서 체크해야 보입니다.', 'Seats only checked employees. New arrivals show up once you check them below.')
          : T(`최근에 일한 순서로 최대 ${maxShown}명을 앉힙니다. 책상 자리는 출근 순서대로 유지됩니다.`, `Seats up to ${maxShown} most recently active. Desk seats stay in arrival order.`)),
        options: [['recent', T('최근 사용순', 'Most recent')], ['manual', T('직접 고르기', 'Choose manually')]],
        get: () => pickMode, set: setPickMode },
      { type: 'picker', shown: () => pickMode === 'manual' },
    ],
  },
  {
    tab: 'staff', title: T('팀 관리', 'Teams'),
    items: [
      { type: 'teams', pcOnly: true },
    ],
  },
  {
    tab: 'staff', title: T('연동 AI 직원 & 가상 팀 현황', 'Connected AI Staff & Teams'),
    items: [
      { type: 'ai_staff_status' },
    ],
  },

  // 🛋️ 5. 인테리어 & 펫 (Interior & Pets)
  {
    tab: 'interior',
    items: [
      { type: 'toggle', name: T('🐾 고양이 표시', 'Show Cats'),
        shown: () => getAppMode() !== 'office',
        desc: T('입양한 고양이들을 사무실에 표시합니다. 끄면 고양이들이 방에서 휴식을 취하며 사무실을 비웁니다.', 'Shows adopted cats in the office. Turn off to let all cats rest and clear the office.'),
        get: isCatsEnabledGlobal,
        set: (v) => { store.set('showCats', v); refreshSettings(); } },
      { type: 'choice', name: T('⭐ 대표 고양이 (미니위젯 & 산책)', '⭐ Primary Cat (MiniWidget & Walk)'),
        shown: () => getAppMode() !== 'office',
        desc: T('미니위젯의 모니터 위와 바닥 산책 모드에 함께 동반할 대표 고양이를 지정합니다. (모니터 위 식빵 굽기, 배 깔고 내려다보기, 마우스 사냥 앞발질, 미니미 쫓아다니기)',
          'Select the primary cat to appear on top of the MiniWidget monitor and accompany in Walk Mode. (Loafing, belly look-down, mouse paw swipe, and following minime)'),
        options: [
          ['cheese', T('🧀 치즈태비 「나비」', '🧀 Cheese Tabby "Nabi"')],
          ['tuxedo', T('🎩 턱시도 「까망이」', '🎩 Tuxedo "Kkamang"')],
          ['calico', T('🌸 삼색이 「미미」', '🌸 Calico "Mimi"')],
          ['white', T('☁️ 터키시앙고라 「구름이」', '☁️ Turkish Angora "Gureum"')],
          ['mackerel', T('🐟 고등어태비 「호야」', '🐟 Mackerel Tabby "Hoya"')],
          ['russian_blue', T('💎 러시안블루 「라떼」', '💎 Russian Blue "Latte"')],
          ['none', T('❌ 동반 안 함 (끄기)', '❌ None (Turn off)')],
        ],
        get: getPrimaryCatType,
        set: (v) => { setPrimaryCatType(v); refreshSettings(); if (petOn()) drawPetFrame(performance.now()); } },
      { type: 'toggle', name: T('🛋️ 인테리어 가구 배치', 'Place Furniture'),
        shown: () => getAppMode() !== 'office',
        desc: T('구매한 인테리어 가구와 소품을 사무실에 배치합니다. 끄면 모든 가구를 보관함에 넣어 미니멀한 사무실로 만듭니다.', 'Places purchased furniture in the office. Turn off to store all furniture for a minimal office.'),
        get: isFurnitureEnabledGlobal,
        set: (v) => { store.set('showFurniture', v); refreshSettings(); } },
      { type: 'action', name: T('🛋️ 가구 & 고양이 상점 / 보관함', '🛋️ Furniture & Cat Shop / Storage'),
        shown: () => getAppMode() !== 'office',
        desc: T('가구와 고양이의 개별 배치/보관을 설정하거나 코인으로 새 소품을 구매합니다.', 'Manage placement/storage of individual furniture & cats, or buy new items with coins.'),
        label: () => T('상점 및 보관함 열기', 'Open Shop & Storage'), run: () => openShopModal() },
    ],
  },

  // 🔔 6. 알림 & 휴대폰 (Alerts & Mobile)
  {
    tab: 'notify', title: T('PC 알림 & 효과음', 'PC Notifications & Sound'),
    items: [
      { type: 'toggle', name: T('✋ 기다릴 때 알림', '✋ Notify when waiting'), pcOnly: true,
        desc: T('직원이 승인이나 질문을 기다리기 시작하거나 오류로 멈추면 Windows 알림을 띄웁니다. 물어보며 일을 마쳤는데 3분 동안 답이 없을 때도 알립니다. 이 창을 보고 있을 때는 띄우지 않고, 알림을 누르면 해당 직원이 바로 열립니다.',
          "Shows a Windows notification when an employee starts waiting for an approval or an answer, or stops with an error. Also when they finish with a question and get no answer for 3 minutes. Not while you're looking at the window; clicking it opens that employee."),
        get: () => !!appSettings?.notifyWaiting, set: (v) => setAppSetting('notifyWaiting', v), enabled: appReady },
      { type: 'toggle', name: T('오래 걸린 일이 끝나면 알림', 'Notify when a long task ends'), pcOnly: true,
        desc: () => T(`${doneLabel()} 넘게 일하던 직원이 응답을 마치고 쉬기 시작하면 알립니다.`, `Notifies when an employee who worked over ${doneLabel()} finishes and starts resting.`),
        get: () => !!appSettings?.notifyDone, set: (v) => setAppSetting('notifyDone', v), enabled: appReady },
      { type: 'choice', name: T('오래 걸린 일 기준', 'What counts as long'), pcOnly: true, shown: () => !!appSettings?.notifyDone,
        desc: T('지시를 받은 뒤 응답을 마칠 때까지 이 시간 이상 걸렸을 때만 완료 알림을 띄웁니다.', 'Only notifies when a task took at least this long from prompt to finish.'),
        options: DONE_CHOICES, get: () => appSettings?.notifyDoneMinutes, set: (v) => setAppSetting('notifyDoneMinutes', v) },
      { type: 'toggle', name: T('오래 기다리면 다시 알림', 'Remind me again'), pcOnly: true, shown: () => !!appSettings?.notifyWaiting,
        desc: () => T(`승인·질문·오류를 ${appSettings?.notifyAgainMinutes ?? 10}분 넘게 그대로 두면 다시 알립니다(최대 3번).`,
          `Notifies again when an approval, question or error is left for over ${appSettings?.notifyAgainMinutes ?? 10} minutes (up to 3 times).`),
        get: () => !!appSettings?.notifyAgain, set: (v) => setAppSetting('notifyAgain', v), enabled: appReady },
      { type: 'toggle', name: T('마친 일도 다시 알림', 'Remind me about finished work'), pcOnly: true,
        desc: T('마친 일을 결재함에서 확인하지 않고 두면 한 번 알립니다. 다른 창에서 답을 읽고 넘어가는 일이 많으면 꺼 두세요.',
          'Notifies once when finished work is left unreviewed in the inbox. Keep it off if you usually read answers in another window.'),
        get: () => !!appSettings?.notifyAgainDone, set: (v) => setAppSetting('notifyAgainDone', v), enabled: appReady },
      { type: 'choice', name: T('다시 알리는 간격', 'Reminder interval'), pcOnly: true,
        shown: () => (!!appSettings?.notifyWaiting && !!appSettings?.notifyAgain) || !!appSettings?.notifyAgainDone,
        desc: T('이 시간 넘게 그대로 두면 다시 알립니다.', 'Reminds you after this long.'),
        options: DONE_CHOICES, get: () => appSettings?.notifyAgainMinutes, set: (v) => setAppSetting('notifyAgainMinutes', v) },
      { type: 'toggle', name: T('레트로 알림음', 'Retro sound'), pcOnly: true, desc: T('승인 요청이나 작업 완료 시 귀여운 8비트 차임벨을 재생합니다.', 'Plays a cute 8-bit retro chime on approvals and completions.'),
        get: () => !!appSettings?.notifySound, set: (v) => setAppSetting('notifySound', v), enabled: appReady },
      { type: 'action', name: T('효과음 미리듣기', 'Preview sound'), pcOnly: true, shown: () => !!appSettings?.notifySound,
        desc: T('승인 요청·작업 완료 시 재생되는 8비트 효과음을 들어봅니다.', 'Listen to the 8-bit sound effects for approvals and finished work.'),
        label: () => T('▶ 들어보기', '▶ Play'), run: () => playRetroSound('test', true), enabled: appReady },
      { type: 'toggle', name: T('방해 금지 시간대', 'Quiet hours'), pcOnly: true,
        desc: () => (appSettings?.quietEnabled
          ? T(`${appSettings.quietStart}시부터 ${appSettings.quietEnd}시까지는 PC 알림을 띄우지 않습니다.`, `No notifications from ${appSettings.quietStart}:00 to ${appSettings.quietEnd}:00.`)
          : T('정한 시간대(예: 밤~아침)에는 PC 알림을 띄우지 않습니다.', 'No notifications during the hours you set (e.g. at night).')),
        get: () => !!appSettings?.quietEnabled, set: (v) => setAppSetting('quietEnabled', v), enabled: appReady },
      { type: 'hours', pcOnly: true, shown: () => !!appSettings?.quietEnabled,
        getStart: () => appSettings?.quietStart ?? 22, setStart: (v) => setAppSetting('quietStart', v),
        getEnd: () => appSettings?.quietEnd ?? 8, setEnd: (v) => setAppSetting('quietEnd', v), enabled: appReady },
      { type: 'action', name: T('알림 시험', 'Test notification'), pcOnly: true, desc: T('지금 샘플 알림을 하나 띄워 봅니다(창을 보고 있어도 표시됨).', 'Shows a sample notification now (even while the window is open).'),
        label: () => T('띄워 보기', 'Try it'), run: () => send({ cmd: 'notify-test' }), enabled: () => appReady() && !!appSettings.tray },
    ],
  },
  {
    tab: 'phone', title: T('휴대폰 원격 연결', 'Mobile Connection'),
    items: [
      { type: 'action', name: T('휴대폰 연결', 'Phone connection'), pcOnly: true,
        desc: T('밖에서도 휴대폰으로 사무실을 보고, 자리를 비웠을 때 승인하거나 다음 지시를 보냅니다. [켜기] 후 QR만 한 번 찍으면 되며 로그인·계정이 필요 없습니다. 🔒 무료 서버(화면: GitHub · 전달: Google Firebase)를 거치지만 내 PC와 내 휴대폰만 아는 열쇠로 암호화해 서버도 다른 사람도 볼 수 없고, 대화 원본은 전송하지 않습니다.',
          "See the office on your phone, and instruct and approve while you're away. Turn it on and scan the QR — no sign-in, no setup. 🔒 It goes through a free server (page: GitHub · delivery: Google Firebase), but it's locked with a key only your PC and your phone have, so neither the server nor anyone else can read it. Conversations are never sent."),
        label: () => (cloud?.enabled ? T('끄기', 'Turn off') : T('켜기', 'Turn on')),
        enabled: () => !DEMO && !!cloud?.configured,
        run: () => send({ cmd: 'cloud-enable', value: !cloud.enabled }),
        status: cloudStatus },
      { type: 'cloudqr', pcOnly: true, shown: () => !DEMO && !!cloud?.enabled },
    ],
  },
  {
    tab: 'phone', title: T('자리를 비웠을 때 (원격 지시·승인)', "While you're away"),
    items: [
      { type: 'action', name: T('Claude Code 연결이 필요해요', 'Connect to Claude Code first'), pcOnly: true, shown: () => !DEMO && !!remoteState && !remoteState.installed,
        desc: T('자리를 비운 동안 휴대폰에서 지시·승인을 하려면 먼저 Claude Code와 연결해야 합니다(⚙️ → 🖥️ 시스템의 연결과 같음).', 'To instruct and approve from the phone, connect to Claude Code (same button as ⚙️ → 🖥️ System).'),
        label: () => T('연결하기', 'Connect'), enabled: () => !DEMO && !!data.hooks, run: toggleHooks },
      { type: 'choice', name: T('입력이 없으면 자리 비움', 'Away when idle'), pcOnly: true, shown: () => !!remoteState?.installed,
        desc: T('자리 비움(🏃) 중일 때 승인 요청과 지시를 휴대폰으로 주고받습니다. 마우스·키보드를 이 시간 동안 안 쓰면 저절로 켜지고, 돌아와 움직이면 꺼집니다. 이 시간이 되기 전이라도 PC를 30초 넘게 안 쓰는 동안 휴대폰 화면을 열거나 지시를 보내면 바로 켜집니다.',
          "While Away, the phone's instructions and approvals are taken. It turns on after this long without mouse or keyboard input and off when you're back (even while hidden in the tray). Even sooner, once the PC has been idle for 30 s, opening the phone page or sending from the phone turns it on."),
        options: [[0, T('끔', 'Off')], [1, T('1분', '1 min')], [3, T('3분', '3 min')], [5, T('5분', '5 min')], [10, T('10분', '10 min')]],
        get: () => appSettings?.remoteAwayIdleMinutes ?? 3, set: (v) => setAppSetting('remoteAwayIdleMinutes', v), status: remoteStatus },
      { type: 'toggle', name: T('화면을 잠그면 자리 비움', 'Away while the screen is locked'), pcOnly: true, shown: () => !!remoteState?.installed,
        desc: T('Windows 화면을 잠그면(⊞+L) 대기 시간 없이 즉시 자리 비움을 켜고, 잠금을 풀면 끕니다. 자리를 뜨자마자 오는 승인 요청도 놓치지 않고 휴대폰으로 받고 싶을 때 유용합니다.',
          'Locking Windows (⊞+L) turns Away on right away, and unlocking turns it off — for when even approval requests right after you leave should go to the phone.'),
        get: () => !!appSettings?.remoteAwayOnLock, set: (v) => setAppSetting('remoteAwayOnLock', v), enabled: appReady },
    ],
  },
  {
    tab: 'phone', title: T('휴대폰 고급 설정', 'Mobile Advanced'),
    items: [
      { type: 'toggle', name: T('휴대폰에서 별명·메모 고치기', 'Edit nicknames & memos on the phone'), pcOnly: true, shown: () => !DEMO && !!cloud?.configured,
        desc: T('휴대폰의 직원 상세 화면에서 별명이나 메모를 고치면 몇 초 안에 PC에도 그대로 반영됩니다(같은 열쇠로 암호화).', "Nicknames and memos edited in the phone's employee details reach the PC within seconds (locked with the same key)."),
        get: () => !!cloud?.phoneEdit, set: (v) => send({ cmd: 'cloud-phone-edit', value: v }), enabled: () => !DEMO && !!cloud },
    ],
  },

  // ⚡ 7. AI & MCP 연동 (AI & Integrations)
  {
    tab: 'integration', title: T('AI 플랫폼 & MCP 연동 허브', 'AI Platforms & MCP Integration Hub'),
    items: [
      {
        type: 'ai_hub',
      },
      { type: 'action', name: T('❓ 세션이 안 보여요 (문제 해결 & Q&A)', '❓ Session missing? (Troubleshoot & FAQ)'), pcOnly: false,
        desc: T('Claude 데스크톱 MCP 도구 출근 확인, Claude Code 첫 질문 전송, 표시 기간 설정 등 세션이 보이지 않는 원인별 해결책을 안내합니다.',
                'Guide to resolve missing sessions: Claude Desktop MCP tool reporting, first prompt requirement, display window settings, etc.'),
        label: () => T('Q&A 보기', 'View FAQ'),
        run: openSessionFaqModal },
      { type: 'action', name: T('Claude Code 연결', 'Connect to Claude Code'), pcOnly: true,
        desc: T('Claude가 승인을 기다리거나 질문하면 직원이 즉시 손을 들고, 세션을 닫으면 바로 퇴근합니다. 휴대폰 지시·승인도 이 연결을 통해 동작합니다. Claude Code 설정(~/.claude/settings.json)에 연결 줄을 추가하므로 확인 창이 먼저 뜹니다(끊으면 추가한 줄만 제거).',
          'Employees raise a hand the moment Claude waits for an approval or asks a question, and go home as soon as a session closes. Phone instructions and approvals come through this too. It adds a few lines to the Claude Code settings file, so you confirm first (disconnecting removes only those lines).'),
        label: () => (claudeConnected() ? T('연결 끊기', 'Disconnect') : data.hooks && data.hooks.state !== 'off' ? T('다시 연결', 'Reconnect') : T('연결하기', 'Connect')),
        enabled: () => !DEMO && !!data.hooks,
        run: toggleHooks, status: hookStatus },
    ],
  },
  {
    tab: 'system', title: T('세션 이동 & 실행 환경', 'Session Navigation & Environment'),
    items: [
      { type: 'choice', name: T('세션 클릭 시 이동 대상', 'Session click target'), pcOnly: true,
        desc: T('직원 상세 화면이나 미니위젯에서 [작업 창으로 이동] 클릭 시 열어줄 프로그램을 선택합니다. 자동 감지는 세션 실행 위치(VS Code, Claude 데스크톱 앱, 터미널)를 분석해 해당 창으로 자동 이동합니다.',
          'Choose which application to open when clicking Jump/Focus. Auto-detect analyzes the session execution environment (VS Code, Claude Desktop, or Terminal) to switch automatically.'),
        options: [
          ['auto', T('자동 감지 (권장)', 'Auto-detect (Recommended)')],
          ['vscode', T('VS Code', 'VS Code')],
          ['desktop', T('Claude 데스크톱 앱', 'Claude app')],
          ['terminal', T('기본 터미널', 'Default Terminal')],
        ],
        get: () => appSettings?.sessionTarget || 'auto',
        set: (v) => setAppSetting('sessionTarget', v),
        enabled: appReady },
    ],
  },
  {
    tab: 'system', title: T('창 및 시작 프로그램', 'Window & Startup'),
    items: [
      { type: 'toggle', name: T('항상 위에 표시', 'Always on top'), desc: T('다른 창에 가려지지 않게 늘 맨 위에 띄웁니다. 상단 📌 버튼과 같습니다.', 'Keeps the window above other windows. Same as the 📌 button at the top.'), pcOnly: true,
        get: () => pinned, set: setPinned },
      { type: 'toggle', name: T('시작 시 알림 영역에 숨기기', 'Start hidden in the tray'), pcOnly: true,
        desc: T('다음 실행부터 창을 바로 띄우지 않고 작업표시줄 오른쪽 알림 영역(🧑‍💻)에 숨긴 채 시작합니다. 아이콘을 누르면 창이 열리고, 숨어 있는 동안에도 감시와 휴대폰 연결은 계속 돌아갑니다.',
          'From the next launch, starts hidden in the notification area (🧑‍💻) without opening the window. Click the icon to open it. Monitoring and the phone connection keep running.'),
        get: () => !!appSettings?.startMinimized,
        set: (v) => setAppSetting('startMinimized', v),
        enabled: () => !DEMO && !!appSettings },
      { type: 'toggle', name: T('닫기(✕)를 눌러도 숨기기', 'Close (✕) hides instead of quitting'), pcOnly: true,
        desc: T('창 오른쪽 위 ✕를 눌러도 끄지 않고 알림 영역(🧑‍💻)으로 숨깁니다(휴대폰 연결도 유지). 완전히 끝내려면 🧑‍💻 아이콘을 오른쪽 클릭해 [끝내기]를 누르세요.',
          '✕ only hides the window and the app keeps running in the notification area (🧑‍💻), phone connection too. To quit, right-click the 🧑‍💻 icon → Exit.'),
        get: () => !!appSettings?.closeToTray,
        set: (v) => setAppSetting('closeToTray', v),
        enabled: () => !DEMO && !!appSettings },
      { type: 'toggle', name: T('Windows 시작할 때 자동 실행', 'Run at Windows startup'), pcOnly: true,
        desc: () => T('Windows에 로그인할 때 알림 영역(🧑‍💻)에 숨긴 채로 저절로 켜집니다(이 계정의 시작 프로그램에 등록).',
          "Starts hidden in the notification area (🧑‍💻) when you sign in to Windows (registered in this user's startup apps).")
          + (appSettings?.autoStartElsewhere ? T(' ⚠️ 지금은 다른 폴더의 Claude Office가 등록돼 있어요 — 껐다 켜면 이 위치로 바뀝니다.',
            ' ⚠️ A Claude Office in another folder is registered now — turn this off and on to switch to this one.') : ''),
        get: () => !!appSettings?.autoStart,
        set: (v) => setAppSetting('autoStart', v),
        enabled: () => !DEMO && !!appSettings },
    ],
  },
  {
    tab: 'system', title: T('버전 및 업데이트', 'Version & Update'),
    items: [
      { type: 'action', name: T('버전', 'Version'), pcOnly: true,
        desc: () => T(`현재 버전 v${appSettings?.version || '?'} — 새 버전이 나오면 [업데이트] 버튼으로 앱 안에서 바로 받아 설치합니다(GitHub 릴리스, SHA-256 무결성 확인).`,
          `Current version v${appSettings?.version || '?'} — when a new version is out, [Update] downloads and installs it (GitHub Releases, SHA-256 checked).`),
        label: () => (appSettings?.update?.newer ? (appSettings.update.canInstall ? T('업데이트', 'Update') : T('받으러 가기', 'Download')) : T('지금 확인', 'Check now')),
        run: () => (!appSettings.update?.newer ? send({ cmd: 'update-check' })
          : appSettings.update.canInstall ? send({ cmd: 'update-install' })
          : openUrl(appSettings.update.url)),
        enabled: () => appReady() && !['downloading', 'installing'].includes(appSettings.update?.install?.state), status: updateStatus },
      { type: 'toggle', name: T('새 버전 알림', 'New version alerts'), pcOnly: true,
        desc: T('설정한 주기마다(그리고 설정을 열 때) GitHub에 새 릴리스가 있는지 확인하고, 새 버전당 한 번 알려 드립니다(전송 정보: 앱 버전뿐).',
          'Asks GitHub on the set schedule (and when you open Settings) whether a new version is out and tells you once (only the app version is sent).'),
        get: () => !!appSettings?.updateCheck, set: (v) => setAppSetting('updateCheck', v), enabled: appReady },
      { type: 'choice', name: T('업데이트 확인 주기', 'Update check interval'), pcOnly: true, shown: () => !!appSettings?.updateCheck,
        desc: T('새 버전이 나왔는지 백그라운드에서 자동으로 확인할 주기를 선택합니다.', 'Choose how often to check for updates in the background.'),
        options: [
          [1, T('1시간 (기본)', '1 hour (Default)')],
          [5, T('5시간', '5 hours')],
          [12, T('12시간', '12 hours')],
        ],
        get: () => appSettings?.updateIntervalHours ?? 1,
        set: (v) => setAppSetting('updateIntervalHours', v),
        enabled: appReady },
    ],
  },
  {
    tab: 'system', title: T('데이터 및 초기화', 'Data & Reset'),
    items: [
      { type: 'action', name: T('별명·메모 내보내기', 'Export nicknames & memos'), pcOnly: true,
        desc: T('직원에 붙여 둔 별명·메모와 사무실 이름을 JSON 파일 하나로 백업합니다(다른 PC로 옮길 때도 사용).', 'Saves nicknames, memos and the office name to one file (to move to another PC or back up).'),
        label: () => T('내보내기', 'Export'), run: () => send({ cmd: 'share-export' }), enabled: appReady },
      { type: 'action', name: T('별명·메모 가져오기', 'Import nicknames & memos'), pcOnly: true,
        desc: T('백업해 둔 JSON 파일을 읽어 지금 목록과 합칩니다. 이 PC에 없거나 파일 쪽이 더 최근에 수정된 항목만 반영됩니다.', 'Reads an exported file and merges it. Only entries missing here or edited later in the file are applied.'),
        label: () => T('가져오기', 'Import'), run: () => send({ cmd: 'share-import' }), enabled: appReady },
      { type: 'action', name: T('데이터 폴더', 'Data folder'), pcOnly: true,
        desc: T('설정(app.json), 별명·메모 사본(share.json), 휴대폰 연결 열쇠(cloud.json), 동작 기록(*.log)이 저장된 폴더를 탐색기로 엽니다. ⚠️ cloud.json 에는 암호 키가 들어 있으니 외부에 공유하지 마세요.',
          'Opens the folder with settings (app.json), nicknames & memos (share.json), phone key (cloud.json) and logs (*.log). ⚠️ Never share cloud.json with anyone.'),
        label: () => T('열기', 'Open'), run: () => send({ cmd: 'open-data-dir' }), enabled: appReady },
      { type: 'action', name: T('설정 초기화', 'Reset settings'), pcOnly: true,
        desc: T('직원 표시·창·알림 설정을 기본값으로 되돌립니다. 직접 적은 별명·메모·사무실 이름·팀 설정과 모은 코인·업적, 화면 언어, 휴대폰·Claude Code 연결, 자동 실행은 유지됩니다.',
          'Restores employee display, window and notification settings to defaults. Nicknames, memos, office and team names, coins, achievements, language, phone connection, Claude Code connection and startup stay.'),
        label: () => T('초기화', 'Reset'), run: () => send({ cmd: 'reset-settings' }), enabled: appReady },
    ],
  },
  {
    tab: 'system', title: T('문제 해결', 'Troubleshooting'),
    items: [
      { type: 'action', name: T('문제 보고', 'Report a problem'), pcOnly: true,
        desc: T('GitHub 이슈 작성 페이지를 엽니다. 앱 버전·Windows·WebView2 버전만 양식에 채워지며 대화 기록은 일절 포함되지 않습니다.',
          'Opens a new GitHub issue with only version, Windows and WebView2 info filled in (no conversation content).'),
        label: () => T('GitHub에 쓰기', 'Write on GitHub'), run: () => send({ cmd: 'report-issue' }), enabled: () => !DEMO },
    ],
  },
];

/** 화면 언어 바꾸기: 앱이 저장하고 새 언어로 화면을 다시 연다. 견본은 앱이 저장하지 않으므로 주소(?lang=)만 바꿔 다시 연다. */
function setLanguage(v) {
  if (v === LANG) return;
  if (DEMO) {
    const p = new URLSearchParams(location.search);
    p.set('lang', v);
    location.search = p.toString();
  } else setAppSetting('language', v);
}

// ───────────────────────────── 답의 서식 ─────────────────────────────
// Claude 의 답은 마크다운이다(실제 답의 2/3가 굵게·목록, 1/3이 표를 쓴다). 글자는 모두 textContent 로만 넣는다.

/** 한 줄 안의 `코드`, **굵게**, [글](주소), 그냥 적은 주소. q: 찾는 말(표시한다). data-ref: 누르면 열 것(linkRefs). */
function mdInline(el, text, q) {
  const re = /`([^`]+)`|\*\*(?=\S)(.+?)\*\*|!?\[([^\]]+)\]\(((?:[^()]|\([^()]*\))+)\)|https?:\/\/[^\s<>()[\]"'`|*\u0080-\uffff]*[^\s<>()[\]"'`|*\u0080-\uffff.,;:!?]/g;
  let i = 0;
  for (let m; (m = re.exec(text)); i = re.lastIndex) {
    markText(el, text.slice(i, m.index), q);
    const x = elem(m[1] ? 'code' : m[2] ? 'b' : 'span');
    if (m[2]) mdInline(x, m[2], q);
    else if (m[3]) { mdInline(x, m[3], q); for (const y of x.querySelectorAll('[data-ref]')) delete y.dataset.ref; }
    else markText(x, m[1] || m[0], q);
    if (m[4]) x.title = m[4];
    const ref = m[2] ? '' : m[4] || m[1] || m[0];
    if (/^https?:\/\/|[\\/.]/.test(ref) && ref.length <= 400) x.dataset.ref = ref;
    el.append(x);
  }
  markText(el, text.slice(i), q);
}

const MD_ROW = /^\s*\|.*\|\s*$/, MD_RULE = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
const mdCells = (line) => line.trim().slice(1, -1).replace(/\\\|/g, '\u0001').split('|').map((c) => c.replace(/\u0001/g, '|').trim());

/** 답에 적힌 것 하나를 누를 수 있게 한다. 웹 주소는 브라우저로, 파일은 탐색기에서 짚어 준다. */
function openable(x, sid) {
  if (x.classList.contains('md-go')) return;
  const ref = x.dataset.ref, web = /^https?:\/\//.test(ref);
  x.classList.add('md-go');
  x.tabIndex = 0;
  x.setAttribute('role', 'link');
  x.title = web ? ref : T(`탐색기에서 보기: ${ref}`, `Show in Explorer: ${ref}`);
  const go = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (REMOTE) window.open(ref, '_blank', 'noopener,noreferrer');
    else send({ cmd: 'open-said', id: sid, ref });
  };
  x.addEventListener('click', go);
  x.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
}

/** 웹 주소는 바로, 파일은 이 PC 에 정말 있는지 앱에 물어보고 있는 것만. */
const realRefs = new Set();   // "세션\n적힌 글"
function linkRefs(root, sid) {
  if (DEMO || !sid) return;
  const ask = new Set();
  for (const x of root.querySelectorAll('[data-ref]')) {
    x.dataset.sid = sid;
    if (/^https?:\/\//.test(x.dataset.ref) || realRefs.has(`${sid}\n${x.dataset.ref}`)) openable(x, sid);
    else if (!REMOTE && host) ask.add(x.dataset.ref);
  }
  if (ask.size) send({ cmd: 'refs', id: sid, refs: [...ask].slice(-300) });
}
function onRefs(m) {
  for (const r of m.refs) realRefs.add(`${m.id}\n${r}`);
  for (const x of document.querySelectorAll('.md [data-ref]')) if (x.dataset.sid === m.id && realRefs.has(`${m.id}\n${x.dataset.ref}`)) openable(x, m.id);
}

/** 답을 서식대로 그린다. 같은 글이면 그대로 둔다(읽던 자리가 튀지 않게). sid: 주면 적힌 파일·주소를 누를 수 있다. */
function setMd(el, raw, q = '', sid = '') {
  if (el.mdRaw === raw && el.mdFind === q && el.mdSid === sid) return;
  el.mdRaw = raw; el.mdFind = q; el.mdSid = sid;
  el.classList.add('md');
  const out = [], lines = raw.replace(/\r\n?/g, '\n').split('\n');
  let text = null, item = false;   // 이어 쓰는 문단, 그것이 목록 줄인지
  const block = (cls, line) => { const x = elem('div', cls); mdInline(x, line, q); out.push(x); text = null; return x; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if (!line.trim()) { text = null; continue; }
    if ((m = /^\s*(```+|~~~+)/.exec(line))) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith(m[1])) code.push(lines[i]);
      const pre = elem('pre', 'md-code');
      markText(pre, code.join('\n'), q);
      out.push(pre); text = null;
    } else if (MD_ROW.test(line) && MD_RULE.test(lines[i + 1] || '')) {
      const wrap = elem('div', 'md-table'), table = elem('table'), row = (l, tag) => {
        const tr = elem('tr');
        for (const c of mdCells(l)) { const x = elem(tag); mdInline(x, c, q); tr.append(x); }
        table.append(tr);
      };
      row(line, 'th');
      for (i += 2; i < lines.length && MD_ROW.test(lines[i]); i++) row(lines[i], 'td');
      i--;
      wrap.append(table); out.push(wrap); text = null;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(elem('div', 'md-hr')); text = null; }
    else if ((m = /^\s{0,3}#{1,6}\s+(.+)$/.exec(line))) block('md-h', m[1]);
    else if ((m = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(line))) {
      const li = elem('div', 'md-li');
      text = elem('span'); item = true;
      li.style.paddingLeft = `${Math.min(3, Math.floor(m[1].length / 2)) * 12}px`;
      li.append(elem('i', '', /\d/.test(m[2]) ? m[2] : '•'), text);
      mdInline(text, m[3], q);
      out.push(li);
    } else if ((m = /^\s*>\s?(.*)$/.exec(line))) block('md-q', m[1]);
    else if (text && (!item || /^\s/.test(line))) { text.append('\n'); mdInline(text, item ? line.trim() : line, q); }
    else { text = block('md-p', line); item = false; }
  }
  el.replaceChildren(...out);
  if (sid) linkRefs(el, sid);
}

/** 서식 기호를 뺀 글 — 몇 줄만 보여 주는 곳(결재함, 도움말, 브리핑)에. */
const plainMd = (t) => (t || '').split(/\r?\n/).filter((l) => !MD_RULE.test(l) && !/^\s*(```|~~~)/.test(l))
  .map((l) => (MD_ROW.test(l) ? mdCells(l).join(' · ') : l.replace(/^\s{0,3}#{1,6}\s+/, '')).replace(/\*\*(?=\S)(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/!?\[([^\]]+)\]\((?:[^()]|\([^()]*\))+\)/g, '$1'))
  .join('\n').replace(/\n{2,}/g, '\n').trim();

function elem(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) {
    if (typeof text === 'string') {
      setPixelContent(e, text);
    } else {
      e.textContent = text;
    }
  }
  return e;
}

/**
 * "출근 중 (대기 중)" 처럼 "앞 (뒤)" 꼴 이름표를 두 줄로 — 윗줄 "출근 중", 아랫줄 "(대기 중)", 줄마다 가운데(office.css .lines2).
 * 좁은 버튼·배지에서 줄이 아무 데서나 바뀌어 "(대기 / 중)" 처럼 흐트러지지 않게. 괄호 꼴이 아니면 한 줄 그대로.
 */
function setTwoLine(el, text) {
  const m = /^(.+?)\s+(\([^()]+\))$/.exec(String(text ?? ''));
  if (!m) {
    setPixelContent(el, String(text ?? ''));
    return el;
  }
  el.textContent = '';
  const box = elem('span', 'lines2');
  box.append(elem('span', 'l1', m[1]), elem('span', 'l2', m[2]));
  el.append(box);
  return el;
}

// 형식마다 조작부를 줄에 붙이고 "값을 다시 그리는 함수"를 돌려준다.
// 줄은 한 번만 만들고 이후엔 값만 고친다(스냅샷마다 다시 만들면 누르는 도중에 버튼이 바뀌어 클릭이 사라진다).
const RENDER = {
  toggle(it, row) {
    const sw = elem('button', 'switch');
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-label', it.name);
    sw.setAttribute('aria-checked', String(!!it.get()));
    sw.addEventListener('click', () => {
      const next = !it.get();
      sw.setAttribute('aria-checked', String(next));
      try {
        it.set(next);
      } catch (err) {
        console.warn('Toggle set error:', err);
      }
      if (typeof refreshSettings === 'function') refreshSettings();
    });
    row.append(sw);
    return (locked) => {
      sw.disabled = locked;
      sw.setAttribute('aria-checked', String(!!it.get()));
    };
  },

  action(it, row) {
    const b = elem('button', 'act');
    b.addEventListener('click', () => it.run());
    row.append(b);
    return (locked) => {
      b.disabled = locked;
      b.textContent = it.label();
    };
  },

  number(it, row) {
    const box = elem('div', 'stepper');
    const minus = elem('button', '', '−'), val = elem('span', 'val'), plus = elem('button', '', '+');
    minus.setAttribute('aria-label', T(`${it.name} 줄이기`, `Decrease ${it.name}`));
    plus.setAttribute('aria-label', T(`${it.name} 늘리기`, `Increase ${it.name}`));
    minus.addEventListener('click', () => it.set(it.get() - 1));
    plus.addEventListener('click', () => it.set(it.get() + 1));
    box.append(minus, val, plus);
    row.append(box);
    return () => {
      const v = it.get();
      val.textContent = `${v}${it.unit || ''}`;
      minus.disabled = v <= it.min;
      plus.disabled = v >= it.max;
    };
  },

  lofi_mixer(it, row) {
    row.classList.add('stack');
    const wrap = elem('div', 'bgm-studio-wrap');

    // 0. 소스 전환 세그먼트 탭
    const tabWrap = elem('div', 'bgm-studio-tabs');
    const tabInternal = elem('button', 'bgm-studio-tab');
    tabInternal.type = 'button';
    tabInternal.innerHTML = '🎹 ' + T('내장 Lo-Fi 스튜디오', 'Built-in Lo-Fi') + ' <span class="bgm-tab-cnt">5</span>';
    const tabYoutube = elem('button', 'bgm-studio-tab yt');
    tabYoutube.type = 'button';
    tabYoutube.innerHTML = '📺 ' + T('YouTube 코딩음악', 'YouTube Coding') + ' <span class="bgm-tab-cnt">10</span>';
    tabInternal.addEventListener('click', () => setBgmSource('internal'));
    tabYoutube.addEventListener('click', () => setBgmSource('youtube'));
    tabWrap.append(tabInternal, tabYoutube);

    // 1. 통합 Now Playing 히어로 카드
    const heroCard = elem('div', 'bgm-hero-card');
    const heroTop = elem('div', 'bgm-hero-top');
    const heroLeft = elem('div', 'bgm-hero-left');
    const heroVinyl = elem('div', 'bgm-vinyl hero-size paused');
    heroVinyl.innerHTML = '<div class="bgm-vinyl-core"></div>';
    const heroMeta = elem('div', 'bgm-hero-meta');
    const heroStatusRow = elem('div', 'bgm-hero-status-row');
    const heroChip = elem('span', 'bgm-status-chip', '⏸ PAUSED');
    const heroGenre = elem('span', 'bgm-hero-genre');
    heroStatusRow.append(heroChip, heroGenre);
    const heroTitle = elem('div', 'bgm-hero-title');
    const heroSub = elem('div', 'bgm-hero-sub');
    heroMeta.append(heroStatusRow, heroTitle, heroSub);
    heroLeft.append(heroVinyl, heroMeta);

    const heroCtrls = elem('div', 'bgm-hero-controls');
    const heroPrev = elem('button', 'bgm-hero-step-btn', '⏮');
    heroPrev.type = 'button'; heroPrev.title = T('이전 곡', 'Previous');
    const heroPlay = elem('button', 'bgm-hero-play-btn');
    heroPlay.type = 'button';
    const heroNext = elem('button', 'bgm-hero-step-btn', '⏭');
    heroNext.type = 'button'; heroNext.title = T('다음 곡', 'Next');

    heroPrev.addEventListener('click', () => stepBgmTrack(-1));
    heroPlay.addEventListener('click', () => setBgmPlaying(!lofiBgmState.enabled));
    heroNext.addEventListener('click', () => stepBgmTrack(1));
    heroCtrls.append(heroPrev, heroPlay, heroNext);
    heroTop.append(heroLeft, heroCtrls);

    const heroBottom = elem('div', 'bgm-hero-bottom');
    const heroProgWrap = elem('div', 'bgm-hero-prog-wrap');
    const heroCurTime = elem('span', 'bgm-bar-time', '00:00');
    const heroProgTrack = elem('div', 'bgm-prog-track');
    const heroProgFill = elem('div', 'bgm-prog-fill');
    heroProgTrack.append(heroProgFill);
    const heroTotTime = elem('span', 'bgm-bar-time', '04:00');
    heroProgWrap.append(heroCurTime, heroProgTrack, heroTotTime);

    const heroVolWrap = elem('div', 'bgm-hero-vol-wrap');
    const heroMute = elem('button', 'bgm-icon-btn', '🔊');
    heroMute.type = 'button'; heroMute.title = T('음소거', 'Mute');
    const heroVol = document.createElement('input');
    heroVol.type = 'range'; heroVol.min = '0'; heroVol.max = '100'; heroVol.className = 'bgm-vol-slider';
    const heroVolPct = elem('span', 'bgm-vol-pct', '70%');
    heroMute.addEventListener('click', () => toggleBgmMute());
    heroVol.addEventListener('input', (e) => setBgmVolume(e.target.value));
    heroVolWrap.append(heroMute, heroVol, heroVolPct);

    heroBottom.append(heroProgWrap, heroVolWrap);
    heroCard.append(heroTop, heroBottom);

    // 2. 4대 악기 스템 믹서 (내장 Lo-Fi 전용)
    const stemSec = elem('div', 'lofi-stem-sec');
    const stemHead = elem('div', 'lofi-sec-title', T('🎛️ 실시간 악기 레이어 믹서 (온/오프)', '🎛️ Live Instrument Stems'));
    const stemGrid = elem('div', 'lofi-stem-grid');
    const stemDefs = [
      { key: 'chords', icon: '🎹', name: T('코드 (화음)', 'Chords') },
      { key: 'melody', icon: '✨', name: T('멜로디', 'Melody') },
      { key: 'bass', icon: '🎸', name: T('베이스', 'Bass') },
      { key: 'drums', icon: '🥁', name: T('심벌 & 드럼', 'Drums') }
    ];
    const stemBtns = [];
    stemDefs.forEach((stem) => {
      const sBtn = elem('button', 'lofi-stem-btn');
      sBtn.type = 'button';
      sBtn.innerHTML = `<span class="stem-dot"></span> <span class="stem-ic">${stem.icon}</span> <span class="stem-nm">${stem.name}</span>`;
      sBtn.addEventListener('click', () => toggleLofiLayer(stem.key));
      stemGrid.append(sBtn);
      stemBtns.push({ sBtn, key: stem.key });
    });
    stemSec.append(stemHead, stemGrid);

    // 3. 플레이리스트 섹션 (내장 5곡 / YouTube 3선)
    const listSec = elem('div', 'lofi-track-sec');
    const listHead = elem('div', 'lofi-sec-title', T('🎶 플레이리스트 (✓체크: 순차 재생 포함 · 클릭: 즉시 재생)', '🎶 Playlist (✓: loop toggle · Click: play now)'));
    const internalListEl = elem('div', 'bgm-playlist-list');
    const ytListEl = elem('div', 'bgm-playlist-list');

    const internalRows = LOFI_TRACKS.map((tr) => {
      const itemEl = elem('div', 'bgm-track-row');
      const chk = elem('button', 'bgm-row-chk checked', '✓');
      chk.type = 'button';
      chk.addEventListener('click', (e) => { e.stopPropagation(); toggleLofiActiveTrack(tr.id); });
      const idxEl = elem('div', 'bgm-row-idx', String(tr.id));
      const infoEl = elem('div', 'bgm-row-info');
      const tEl = elem('div', 'bgm-row-title', T(tr.name, tr.enName));
      const subEl = elem('div', 'bgm-row-sub');
      subEl.innerHTML = `<span class="bgm-row-chip">${tr.genre || 'Lo-Fi'}</span><span class="bgm-row-dur">${tr.tempo || 75} BPM</span>`;
      infoEl.append(tEl, subEl);
      const durEl = elem('span', 'bgm-row-dur', '04:00');
      const stEl = elem('span', 'bgm-row-state', '▶');
      itemEl.append(chk, idxEl, infoEl, durEl, stEl);
      itemEl.addEventListener('click', () => selectLofiTrack(tr.id, true));
      internalListEl.append(itemEl);
      return { itemEl, chk, idxEl, stEl, trackId: tr.id };
    });

    const ytRows = YOUTUBE_TRACKS.map((yTr) => {
      const itemEl = elem('div', 'bgm-track-row yt');
      const chk = elem('button', 'bgm-row-chk checked', '✓');
      chk.type = 'button';
      chk.addEventListener('click', (e) => { e.stopPropagation(); toggleYtActiveTrack(yTr.id); });
      const idxEl = elem('div', 'bgm-row-idx', String(yTr.id));
      const infoEl = elem('div', 'bgm-row-info');
      const tEl = elem('div', 'bgm-row-title', T(yTr.title, yTr.enTitle));
      const subEl = elem('div', 'bgm-row-sub');
      subEl.innerHTML = `<span class="bgm-row-chip">${yTr.badge || yTr.author}</span>`;
      infoEl.append(tEl, subEl);
      const durEl = elem('span', 'bgm-row-dur', yTr.duration || 'LIVE');
      const stEl = elem('span', 'bgm-row-state', '▶');
      itemEl.append(chk, idxEl, infoEl, durEl, stEl);
      itemEl.addEventListener('click', () => selectYtTrack(yTr.id, true));
      ytListEl.append(itemEl);
      return { itemEl, chk, idxEl, stEl, trackId: yTr.id };
    });

    const ytSlot = elem('div', 'bgm-yt-preview-slot', '📺 ' + T('YouTube 플레이어 로딩 중... (모바일에서 자동 재생이 막히면 화면을 한 번 터치하세요)', 'Loading YouTube Player... (Tap video once if mobile browser blocks autoplay)'));
    ytPreviewSlotEl = ytSlot;
    listSec.append(ytSlot, listHead, internalListEl, ytListEl);
    wrap.append(tabWrap, heroCard, stemSec, listSec);
    row.append(wrap);

    const eqHtml = '<span class="bgm-eq"><i></i><i></i><i></i></span>';

    const updateUi = () => {
      const isYt = lofiBgmState.source === 'youtube';
      const activeNow = lofiBgmState.enabled;
      const effVol = lofiBgmState.muted ? 0 : Math.max(0, Math.min(100, lofiBgmState.volume));

      tabInternal.classList.toggle('active', !isYt);
      tabYoutube.classList.toggle('active', isYt);
      stemSec.hidden = isYt;
      internalListEl.hidden = isYt;
      ytListEl.hidden = !isYt;
      ytSlot.hidden = !isYt;
      if (isYt && !SETTINGS_WINDOW && !WIDGET_WINDOW) {
        ensureYtContainer();
        requestAnimationFrame(syncYtIframePosition);
      }

      heroVinyl.classList.toggle('paused', !activeNow);
      heroChip.classList.toggle('playing', activeNow);
      heroChip.textContent = activeNow ? '● PLAYING' : '⏸ PAUSED';
      heroPlay.textContent = activeNow ? ('⏸ ' + T('일시정지', 'Pause')) : ('▶ ' + T('재생하기', 'Play'));
      heroMute.textContent = effVol === 0 ? '🔇' : effVol < 40 ? '🔉' : '🔊';
      heroVol.value = String(effVol);
      heroVolPct.textContent = effVol + '%';

      if (!isYt) {
        const curTr = getCurLofiTrack();
        const active = lofiBgmState.activeTracks || [1, 2, 3, 4, 5];
        const totalSec = Math.floor(((curTr.totalBars || 72) * (curTr.barDuration || 3333)) / 1000);
        const curSec = Math.min(totalSec, Math.floor((lofiBgmState.barIndex * (curTr.barDuration || 3333)) / 1000));
        const pct = totalSec > 0 ? Math.min(100, Math.round((curSec / totalSec) * 100)) : 0;
        const barData = getTrackBar(curTr, lofiBgmState.barIndex);
        const secKo = barData?.secName || '';
        const secName = T(secKo, /\(([\w &-]+)\)$/.exec(secKo)?.[1] || '');

        heroGenre.textContent = `${curTr.genre || 'Lo-Fi'} · ${curTr.tempo || 75} BPM`;
        heroTitle.textContent = T(curTr.name, curTr.enName);
        heroSub.textContent = (secName ? secName + ' · ' : '') + active.length + T('곡 순차 재생', ' tracks loop');
        heroCurTime.textContent = `${String(Math.floor(curSec / 60)).padStart(2, '0')}:${String(curSec % 60).padStart(2, '0')}`;
        heroTotTime.textContent = `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
        heroProgFill.style.width = pct + '%';

        stemBtns.forEach(({ sBtn, key }) => sBtn.classList.toggle('active', !!lofiBgmState.layers[key]));
        internalRows.forEach(({ itemEl, chk, idxEl, stEl, trackId }) => {
          const isAct = active.includes(trackId);
          const isCur = lofiBgmState.curTrackId === trackId;
          const isPlay = activeNow && isCur;
          itemEl.classList.toggle('active', isCur);
          itemEl.classList.toggle('excluded', !isAct);
          chk.classList.toggle('checked', isAct);
          chk.textContent = isAct ? '✓' : '';
          idxEl.innerHTML = isPlay ? eqHtml : String(trackId);
          stEl.classList.toggle('playing', isPlay);
          stEl.textContent = isPlay ? T('재생 중', 'Playing') : '▶';
        });
      } else {
        const curYt = getCurYtTrack();
        const ytActive = lofiBgmState.activeYtTracks || ALL_YT_TRACK_IDS;
        heroGenre.textContent = `${curYt.badge || curYt.author} · YouTube`;
        heroTitle.textContent = T(curYt.title, curYt.enTitle);
        heroSub.textContent = `${curYt.author} · ${ytActive.length}${T('곡 순차 재생', ' tracks loop')}`;
        heroCurTime.textContent = activeNow ? 'LIVE' : '00:00';
        heroTotTime.textContent = curYt.duration || 'LIVE';
        heroProgFill.style.width = activeNow ? '100%' : '0%';

        ytRows.forEach(({ itemEl, chk, idxEl, stEl, trackId }) => {
          const isAct = ytActive.includes(trackId);
          const isCur = lofiBgmState.curYtTrackId === trackId;
          const isPlay = activeNow && isCur;
          itemEl.classList.toggle('active', isCur);
          itemEl.classList.toggle('excluded', !isAct);
          chk.classList.toggle('checked', isAct);
          chk.textContent = isAct ? '✓' : '';
          idxEl.innerHTML = isPlay ? eqHtml : String(trackId);
          stEl.classList.toggle('playing', isPlay);
          stEl.textContent = isPlay ? T('재생 중', 'Playing') : '▶';
        });
      }
    };

    lofiUiUpdateCallbacks = [updateUi];
    updateUi();
    return () => updateUi();
  },

  choice(it, row) {
    row.classList.add('stack');
    const isWrap = it.wrap || (it.options && it.options.length > 4);
    const seg = elem('div', 'seg' + (isWrap ? ' seg-wrap' : ''));
    const buttons = it.options.map(([value, label]) => {
      const b = setTwoLine(elem('button', ''), label);   // "야근 (차분한 야경 조명)" → 두 줄
      b.addEventListener('click', () => it.set(value));
      seg.append(b);
      return [value, b];
    });
    row.append(seg);
    return () => {
      const v = it.get();
      for (const [value, b] of buttons) b.setAttribute('aria-pressed', String(value === v));
    };
  },

  text(it, row) {
    row.classList.add('stack');
    const input = elem('input', 'field');
    input.type = 'text';
    input.maxLength = it.max || 40;
    input.placeholder = it.placeholder || '';
    input.spellcheck = false;
    input.addEventListener('input', () => it.set(input.value));
    row.append(input);
    return () => {
      if (document.activeElement !== input) input.value = it.get();   // 쓰는 도중엔 덮어쓰지 않는다
    };
  },

  // 팀(작업 폴더)마다 표시 이름·카펫 색·순서. 팀 목록·색·순서가 바뀔 때만 다시 만든다(이름 칸에 쓰는 도중 사라지지 않게)
  teams(it, row) {
    row.classList.add('stack');
    const box = elem('div', 'teamlist');
    row.append(elem('div', 'desc', T('같은 git 저장소에서 일하는 직원이 한 팀입니다(저장소가 아니면 작업 폴더별). 이름·카펫 색·순서를 정하면 휴대폰에도 같게 보입니다. 직원 자리는 직원 상세의 ◀ ▶ 로 옮깁니다.',
      "Employees working in the same git repository form a team (or the same folder, if it is not a repository). Names, rug colors and order look the same on your phone. Move an employee's seat with ◀ ▶ in their details.")), box);
    let builtKey = null;
    const inputs = new Map();
    return () => {
      const teams = currentTeams();
      const key = teams.join('|') + JSON.stringify(teams.map((t) => teamPrefs[t]?.color ?? -1));
      if (key !== builtKey) {
        builtKey = key;
        inputs.clear();
        box.replaceChildren(...(teams.length ? teams.map((team, i) => {
          const r = elem('div', 'team-row'), top = elem('div', 'tr-top');
          const sw = elem('span', 'sw');
          sw.style.background = teamColor(team);
          const name = elem('input', 'field');
          name.type = 'text';
          name.maxLength = 30;
          name.placeholder = team;
          name.spellcheck = false;
          name.addEventListener('input', () => setTeamPref(team, { name: name.value.trim() }));
          inputs.set(team, name);
          const up = elem('button', 'mini', '▲'), down = elem('button', 'mini', '▼');
          up.title = T('앞으로', 'Move up');
          down.title = T('뒤로', 'Move down');
          up.disabled = i === 0;
          down.disabled = i === teams.length - 1;
          up.addEventListener('click', () => moveTeam(team, -1));
          down.addEventListener('click', () => moveTeam(team, 1));
          top.append(sw, name, up, down);
          const colors = elem('div', 'tr-colors');
          const cur = teamPrefs[team]?.color;
          const auto = elem('button', 'c auto' + (Number.isInteger(cur) ? '' : ' on'), T('자동', 'Auto'));
          auto.addEventListener('click', () => setTeamPref(team, { color: undefined }));
          colors.append(auto, ...RUGS.map((c, ci) => {
            const b = elem('button', 'c' + (cur === ci ? ' on' : ''));
            b.style.background = c;
            b.title = T(`색 ${ci + 1}`, `Color ${ci + 1}`);
            b.addEventListener('click', () => setTeamPref(team, { color: ci }));
            return b;
          }));
          r.append(top, elem('div', 'tr-key mono', team), colors);
          return r;
        }) : [elem('div', 'desc', T('아직 사무실에 팀이 없어요.', 'No teams in the office yet.'))]));
      }
      for (const [team, input] of inputs) if (document.activeElement !== input) input.value = teamPrefs[team]?.name || '';
    };
  },

  hours(it, row) {
    const box = elem('div', 'hours');
    const pick = (set) => {
      const sel = elem('select', 'field');
      for (let h = 0; h < 24; h++) sel.append(new Option(T(`${h}시`, `${h}:00`), String(h)));
      sel.addEventListener('change', () => set(Number(sel.value)));
      return sel;
    };
    const from = pick(it.setStart), to = pick(it.setEnd);
    box.append(from, elem('span', '', T('부터', 'to')), to, elem('span', '', T('까지', '')));
    row.append(box);
    return (locked) => {
      from.disabled = to.disabled = locked;
      if (document.activeElement !== from) from.value = String(it.getStart());
      if (document.activeElement !== to) to.value = String(it.getEnd());
    };
  },

  petcfg(it, row) {
    row.classList.add('stack');
    const top = elem('div', 'petcfg-top');
    const txt = elem('div', 'txt');
    txt.append(
      elem('div', 'name', T('바탕화면 미니위젯', 'Desktop MiniWidget')),
      elem('div', 'desc', T('대표 직원 한 명을 바탕화면 구석(기본: 오른쪽 아래, 드래그로 이동 가능)에 꺼내 둡니다. 메인 창을 닫아 알림 영역에 숨겨 두어도 바탕화면에 남아 지시·승인·거절·직원 전환을 바로 할 수 있습니다(상단 🪟 버튼과 같음).',
        'Places one representative employee in the corner of your desktop (bottom-right by default, draggable). Stays on your desktop even when the main window is hidden to the tray (same as the 🪟 button).'))
    );
    const swOn = elem('button', 'switch');
    swOn.setAttribute('role', 'switch');
    swOn.setAttribute('aria-label', T('바탕화면 미니위젯 켜기', 'Enable Desktop MiniWidget'));
    swOn.addEventListener('click', () => setPet(!petOn()));
    top.append(txt, swOn);

    const sub = elem('div', 'petcfg-sub');

    const linePick = elem('div', 'petcfg-line');
    const lblPick = elem('span', 'lbl', T('대표 직원', 'Representative'));
    const sel = elem('select', 'field');
    sel.addEventListener('change', () => setPetSession(sel.value));
    linePick.append(lblPick, sel);

    const lineSize = elem('div', 'petcfg-line');
    const sizeLeft = elem('div', '');
    sizeLeft.append(
      elem('div', 'lbl', T('위젯 크기', 'Widget size')),
      elem('div', 'subdesc', T('바탕화면 미니위젯의 크기와 픽셀 그래픽 규모를 선택합니다 (픽셀 그래픽이 부담스러울 때 보통 또는 작게로 축소).',
        'Choose the size and pixel graphic scale of the desktop mini-widget (reduce to Medium or Small if the pixel art feels too large).'))
    );
    const selSize = elem('select', 'field');
    selSize.append(
      new Option(T('크게 (기본)', 'Large (Default)'), 'large'),
      new Option(T('보통', 'Medium'), 'medium'),
      new Option(T('작게', 'Small'), 'small')
    );
    selSize.addEventListener('change', () => setWidgetSize(selSize.value));
    lineSize.append(sizeLeft, selSize);

    const lineBg = elem('div', 'petcfg-line');
    const bgLeft = elem('div', '');
    bgLeft.append(
      elem('div', 'lbl', T('배경 숨기기', 'Hide background')),
      elem('div', 'subdesc', T('구석 방 배경(벽·창문·화분·카펫)을 빼고 직원·의자·책상·컴퓨터만 보여 줍니다 (미니위젯 상단 🖼️ 버튼과 같음).',
        'Hides the room background (wall, window, plant, rug) and shows only the employee, chair, desk, and computer (same as the 🖼️ button).'))
    );
    const swBg = elem('button', 'switch');
    swBg.setAttribute('role', 'switch');
    swBg.setAttribute('aria-label', T('배경 숨기기', 'Hide background'));
    swBg.addEventListener('click', () => setPetNoBg(!petNoBgOn()));
    lineBg.append(bgLeft, swBg);

    const lineTop = elem('div', 'petcfg-line');
    const topLeft = elem('div', '');
    topLeft.append(
      elem('div', 'lbl', T('항상 위로 고정 (📌)', 'Always on top (📌)')),
      elem('div', 'subdesc', T('다른 창 위에 항상 떠 있도록 고정합니다. 끄면 다른 창을 클릭했을 때 뒤로 숨길 수 있습니다.',
        'Keep the mini-widget on top of other windows. Turn off to allow hiding behind other windows when they are clicked.'))
    );
    const swTop = elem('button', 'switch');
    swTop.setAttribute('role', 'switch');
    swTop.setAttribute('aria-label', T('항상 위로 고정', 'Always on top'));
    swTop.addEventListener('click', () => setPetTopmost(!petTopmostOn()));
    lineTop.append(topLeft, swTop);

    const lineAutoFit = elem('div', 'petcfg-line');
    const autoFitLeft = elem('div', '');
    autoFitLeft.append(
      elem('div', 'lbl', T('내용 맞춤 높이 자동 조절 (↕️)', 'Auto-fit height to content (↕️)')),
      elem('div', 'subdesc', T('승인·질문 카드나 답변 내용에 맞춰 미니위젯 높이를 자동으로 조절합니다 (하단 모서리를 고정한 채 위로 확장).',
        'Automatically expands and shrinks the mini-widget height to fit question cards and replies (anchored at bottom, expanding upward).'))
    );
    const swAutoFit = elem('button', 'switch');
    swAutoFit.setAttribute('role', 'switch');
    swAutoFit.setAttribute('aria-label', T('내용 맞춤 높이 자동 조절', 'Auto-fit height to content'));
    swAutoFit.addEventListener('click', () => setPetAutoFitHeight(!petAutoFitHeightOn()));
    lineAutoFit.append(autoFitLeft, swAutoFit);

    sub.append(linePick, lineSize, lineBg, lineTop, lineAutoFit);
    row.append(top, sub);

    return (locked) => {
      swOn.disabled = swBg.disabled = swTop.disabled = swAutoFit.disabled = sel.disabled = selSize.disabled = locked;
      swOn.setAttribute('aria-checked', String(!!petOn()));
      swBg.setAttribute('aria-checked', String(!!petNoBgOn()));
      swTop.setAttribute('aria-checked', String(!!petTopmostOn()));
      swAutoFit.setAttribute('aria-checked', String(!!petAutoFitHeightOn()));
      selSize.value = getWidgetSize();
      if (document.activeElement !== sel) {
        const pref = petSessionPref();
        const cur = resolvePetSession();
        const autoLabel = cur && !pref
          ? T(`🌟 자동 (확인 필요·최근 순 — 지금: ${displayName(cur)})`, `🌟 Auto (waiting / recent — now: ${displayName(cur)})`)
          : T('🌟 자동 (확인 필요·최근 순)', '🌟 Auto (waiting / recent)');
        const opts = [new Option(autoLabel, '')];
        for (const s of data.sessions) {
          const a = actOf(s);
          opts.push(new Option(`${s.icon} ${displayName(s)} (${teamLabel(s.team)} · ${a.label})`, s.id));
        }
        sel.replaceChildren(...opts);
        sel.value = pref && data.sessions.some((s) => s.id === pref) ? pref : '';
      }
    };
  },

  // 휴대폰 연결: QR(해독 키가 들어 있어 누를 때만 보인다)과 주소 복사·키 새로 만들기
  cloudqr(it, row) {
    row.classList.add('stack');
    const bar = elem('div', 'btnbar');
    const showBtn = elem('button', 'act'), copyBtn = elem('button', 'act ghost', T('주소 복사', 'Copy link'));
    const rekeyBtn = elem('button', 'act ghost', T('키 새로 만들기', 'New key'));
    bar.append(showBtn, copyBtn, rekeyBtn);
    const box = elem('div', 'qrbox'), qrEl = elem('div', 'qr'), urlEl = elem('div', 'qrurl mono');
    box.append(qrEl, urlEl, elem('div', 'desc',
      T('휴대폰 카메라로 찍어 여세요(홈 화면에 추가하면 앱처럼 쓸 수 있어요). 주소에 해독 키가 들어 있으니 남에게 보이지 않게 주의하고, 노출됐다면 [키 새로 만들기]를 누르세요.',
        'Scan it with your phone camera (add it to the home screen to use it like an app). The link contains the decryption key, so keep it private; if someone saw it, click [New key].')));
    row.append(bar, box);

    showBtn.addEventListener('click', () => { cloudQrShown = !cloudQrShown; refreshSettings(); });
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(cloud.url);
        copyBtn.textContent = T('복사됨', 'Copied');
        setTimeout(() => { copyBtn.textContent = T('주소 복사', 'Copy link'); }, 1500);
      } catch {
        cloudQrShown = true;   // 클립보드를 못 쓰면 주소를 보여 줘서 직접 복사하게
        refreshSettings();
      }
    });
    rekeyBtn.addEventListener('click', () => send({ cmd: 'cloud-rekey' }));   // 앱이 확인 창을 띄운다

    let drawnUrl = null;
    return () => {
      const url = cloud?.url;   // 첫 로그인(익명)이 끝나야 생긴다
      showBtn.textContent = cloudQrShown ? T('QR 숨기기', 'Hide QR') : T('QR 보기', 'Show QR');
      showBtn.disabled = copyBtn.disabled = !url;
      box.hidden = !(cloudQrShown && url);
      if (!url || !cloudQrShown || url === drawnUrl) return;
      drawnUrl = url;
      urlEl.textContent = url;
      if (typeof qrcode === 'function') {   // vendor/qrcode.js
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        qrEl.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
      }
    };
  },

  // 직원 체크 목록. 순서는 출근 순서(C#이 보낸 순서)라 이미 있는 줄은 움직이지 않는다 → 누르는 도중 자리가 바뀌지 않음
  picker(it, row) {
    row.classList.add('stack');
    const head = elem('div', 'pick-head'), list = elem('div', 'pick-list'), note = elem('div', 'pick-note');
    row.append(head, list, note);
    const lines = new Map();   // 세션 ID → 줄
    let flashedFor = 0;

    const makeLine = (id) => {
      const label = elem('label', 'pick'), cb = elem('input'), icon = elem('span', 'ic');
      const txt = elem('span', 'pt'), name = elem('span', 'nm'), meta = elem('span', 'mt');
      cb.type = 'checkbox';
      cb.addEventListener('change', () => togglePick(id, cb.checked));
      txt.append(name, meta);
      label.append(cb, icon, txt);
      return { label, cb, icon, name, meta };
    };

    return () => {
      const ids = new Set(data.sessions.map((s) => s.id));
      for (const [id, ln] of lines) if (!ids.has(id)) { ln.label.remove(); lines.delete(id); }
      data.sessions.forEach((s, i) => {
        let ln = lines.get(s.id);
        if (!ln) lines.set(s.id, (ln = makeLine(s.id)));
        if (list.children[i] !== ln.label) list.insertBefore(ln.label, list.children[i] || null);
        ln.cb.checked = pickedIds.has(s.id);
        ln.icon.textContent = s.icon;
        ln.name.textContent = displayName(s);
        const orig = noteOf(s.id).nick ? `${s.name} · ` : '';   // 별명이 있으면 원래 세션 이름도 같이
        ln.meta.textContent = `${orig}${s.team} · ${s.act === 'away' ? T('퇴근', 'Gone home') : s.noNews ? NO_NEWS : fmtAgo(now() - s.last)}`;
        ln.label.classList.toggle('away', s.act === 'away');
      });

      const count = pickedCount();
      head.textContent = data.sessions.length ? T(`선택 ${count} / 최대 ${maxShown}명`, `Picked ${count} / max ${maxShown}`) : T('아직 고를 직원이 없어요', 'No employees to pick yet');
      head.classList.toggle('full', count >= maxShown);

      // 방금 넘치게 고르려 했으면 그 안내를, 아니면 보일 인원보다 많이 체크돼 있을 때(인원을 줄인 경우) 그 안내를
      const blocked = Date.now() < pickNoteUntil;
      note.textContent = blocked ? T(`최대 ${maxShown}명만 선택할 수 있습니다.`, `You can pick up to ${maxShown}.`)
        : count > maxShown ? T(`${count}명이 체크돼 있어 최근에 일한 ${maxShown}명만 보입니다. 보일 인원을 늘리거나 체크를 줄여 주세요.`,
          `${count} are checked, so only the ${maxShown} most recently active show. Raise Max employees or uncheck some.`)
        : '';
      note.classList.toggle('blocked', blocked);
      if (blocked && flashedFor !== pickNoteUntil) {   // 거듭 눌러도 눈에 띄게 다시 흔든다
        flashedFor = pickNoteUntil;
        note.classList.remove('flash');
        void note.offsetWidth;
        note.classList.add('flash');
      }
    };
  },

  ai_staff_status(it, row) {
    row.classList.add('stack');
    const wrap = elem('div', 'ai-staff-wrap');
    row.append(wrap);

    return () => {
      wrap.innerHTML = '';
      const list = getVisiblePlatforms();
      if (!list || list.length === 0) {
        wrap.append(elem('div', 'desc dim', T('등록된 외부 AI 플랫폼이 없습니다.', 'No AI platforms registered.')));
        return;
      }

      const descBox = elem('div', 'ai-info-banner');
      descBox.style.marginBottom = '10px';
      descBox.innerHTML = T(
        '💡 외부 AI는 연동 완료 후 <strong>실제 대화가 시작되거나 [출근 호출]</strong>을 누르면 오피스 책상 및 팀 목록에 즉시 나타납니다.',
        '💡 External AIs appear at desks and in teams when <strong>conversations start or [Clock In] is clicked</strong>.'
      );
      wrap.append(descBox);

      const grid = elem('div', 'ai-staff-grid');
      for (const p of list) {
        const item = elem('div', 'ai-staff-card');
        const left = elem('div', 'ai-staff-left');
        const icon = elem('span', 'ai-plat-icon', p.icon || '🤖');
        const meta = elem('div', 'ai-staff-meta');
        const name = elem('div', 'ai-staff-name', p.name);

        const activeSess = (data.sessions || []).find(s =>
          (s.entry && s.entry.toLowerCase().includes(p.id.toLowerCase())) ||
          (s.team && s.team.toLowerCase().includes(p.id.toLowerCase())) ||
          (p.id === 'antigravity' && (s.entry === 'antigravity' || s.entry === 'gemini')) ||
          (p.id === 'claude-desktop' && (s.entry === 'claude-desktop' || s.team === 'Claude Desktop'))
        );

        const sub = elem('div', 'ai-staff-sub');
        if (activeSess) {
          sub.className = 'ai-staff-sub active';
          sub.textContent = T(`🟢 출근 중 (${activeSess.title || activeSess.name || '작업 중'})`, `🟢 Working (${activeSess.title || activeSess.name || 'Active'})`);
        } else if (p.isConfigured) {
          sub.className = 'ai-staff-sub configured';
          sub.textContent = T('✓ 연동 완료 (대기 중)', '✓ Connected (Idle)');
        } else if (p.isInstalled) {
          sub.className = 'ai-staff-sub detected';
          sub.textContent = T('⚠️ 감지됨 (미연동)', '⚠️ Detected (Not connected)');
        } else {
          sub.className = 'ai-staff-sub uninstalled';
          sub.textContent = T('미연동', 'Not Connected');
        }

        meta.append(name, sub);
        left.append(icon, meta);

        const right = elem('div', 'ai-staff-right');
        if (activeSess) {
          const btnView = elem('button', 'btn-plat-action btn-plat-ghost', T('🔍 자리 보기', '🔍 View'));
          btnView.addEventListener('click', () => {
            if (SETTINGS_WINDOW) {
              send({ cmd: 'pet-open-office', id: activeSess.id });
            } else {
              selectSession(activeSess.id);
            }
            setSettingsOpen(false);
          });
          right.append(btnView);
        } else if (p.isConfigured) {
          const btnClockIn = elem('button', 'btn-plat-action btn-plat-test', T('🚀 출근 호출', '🚀 Clock In'));
          btnClockIn.addEventListener('click', () => {
            const shortName = p.name.split(' ')[0];
            send({
              cmd: 'seat-ai',
              ai: p.id,
              name: shortName
            });
            setTimeout(() => { if (typeof refreshSettings === 'function') refreshSettings(); }, 300);
          });
          right.append(btnClockIn);
        } else {
          const btnConnect = elem('button', 'btn-plat-action btn-plat-config', T('⚡ 원클릭 연동', '⚡ 1-Click Connect'));
          btnConnect.addEventListener('click', () => {
            if (p.isCustom) {
              saveCustomPlatform({ ...p, isConfigured: true });
            }
            send({ cmd: 'configure-platform-mcp', id: p.id, path: p.configPath || '' });
          });
          right.append(btnConnect);
        }

        item.append(left, right);
        grid.append(item);
      }
      wrap.append(grid);
    };
  },

  ai_hub(it, row) {
    row.classList.add('stack');
    const headerRow = elem('div', 'btnbar');
    const btnScan = elem('button', 'act ghost', T('🔄 AI 플랫폼 다시 검색', '🔄 Re-scan AI Platforms'));
    btnScan.addEventListener('click', () => {
      userTriggeredScan = true;
      send({ cmd: 'scan-ai-platforms', silent: false });
      btnScan.textContent = T('🔍 검색 중...', '🔍 Scanning...');
      setTimeout(() => { btnScan.textContent = T('🔄 AI 플랫폼 다시 검색', '🔄 Re-scan AI Platforms'); }, 1500);
    });
    const btnAdd = elem('button', 'act', T('➕ 새 AI 추가 / 편집', '➕ Add / Edit AI'));
    btnAdd.addEventListener('click', () => {
      openAddAiModal('presets');
    });
    headerRow.append(btnScan, btnAdd);

    const infoBanner = elem('div', 'ai-info-banner');
    infoBanner.innerHTML = T(
      '💡 <strong>연동 완료된 AI</strong>는 실제 대화나 작업이 시작될 때 오피스 책상으로 자동 출근합니다.<br>지금 바로 일하는 모습을 확인하시려면 각 카드의 <strong>[🚀 출근 테스트]</strong> 버튼을 눌러보세요!',
      '💡 <strong>Connected AIs</strong> automatically clock in to desks when conversations start.<br>Click <strong>[🚀 Test Clock-In]</strong> to view an employee working immediately!'
    );

    const grid = elem('div', 'ai-platforms-grid');
    grid.id = 'aiPlatformsGrid';
    row.append(headerRow, infoBanner, grid);

    function renderGrid() {
      grid.innerHTML = '';
      const list = getVisiblePlatforms();

      if (!list || list.length === 0) {
        const emptyWrap = elem('div', 'empty-ai-box');
        const emptyMsg = elem('div', 'desc mono center', T('감지되었거나 등록된 AI 플랫폼이 없습니다. [➕ 새 AI 추가] 버튼을 눌러 등록해 보세요.', 'No AI platforms registered. Click [➕ Add AI] to add one.'));
        const emptyBtn = elem('button', 'btn-plat-action btn-plat-config', T('⚡ 추천 AI 추가하기', '⚡ Add Recommended AI'));
        emptyBtn.style.margin = '10px auto 0';
        emptyBtn.style.display = 'block';
        emptyBtn.addEventListener('click', () => openAddAiModal('presets'));
        emptyWrap.append(emptyMsg, emptyBtn);
        grid.append(emptyWrap);
        return;
      }

      for (const p of list) {
        const card = elem('div', 'ai-plat-card');
        const left = elem('div', 'ai-plat-left');
        const icon = elem('span', 'ai-plat-icon', p.icon || '🤖');
        const info = elem('div', 'ai-plat-info');
        const titleRow = elem('div', 'ai-plat-title-row');
        const name = elem('span', 'ai-plat-title', p.name);
        titleRow.append(name);
        if (p.isCustom) {
          const customTag = elem('span', 'ai-badge-status', T('수동 등록', 'Custom'));
          customTag.style.background = 'rgba(168, 85, 247, 0.15)';
          customTag.style.color = '#c084fc';
          titleRow.append(customTag);
        }

        const desc = elem('div', 'ai-plat-desc', p.description);
        info.append(titleRow, desc);
        left.append(icon, info);

        const right = elem('div', 'ai-plat-right');

        const activeSess = (data.sessions || []).find(s =>
          (s.entry && s.entry.toLowerCase().includes(p.id.toLowerCase())) ||
          (s.team && s.team.toLowerCase().includes(p.id.toLowerCase())) ||
          (p.id === 'antigravity' && (s.entry === 'antigravity' || s.entry === 'gemini')) ||
          (p.id === 'claude-desktop' && (s.entry === 'claude-desktop' || s.team === 'Claude Desktop'))
        );

        let badgeClass = 'ai-badge-uninstalled';
        let badgeText = T('미연동', 'Not Connected');
        if (activeSess) {
          badgeClass = 'ai-badge-configured';
          badgeText = T(`🟢 출근 중 (${activeSess.title || activeSess.name || '작업 중'})`, `🟢 Working (${activeSess.title || activeSess.name || 'Active'})`);
        } else if (p.isConfigured) {
          badgeClass = 'ai-badge-configured';
          badgeText = T('✓ 연동 완료 (대기 중)', '✓ Connected (Idle)');
        } else if (p.isInstalled) {
          badgeClass = 'ai-badge-detected';
          badgeText = T('⚠️ 감지됨 (연동 가능)', '⚠️ Detected (Ready)');
        } else if (p.type === 'webhook' || p.type === 'universal') {
          badgeClass = 'ai-badge-ready';
          badgeText = T('웹훅 지원', 'Webhook Ready');
        }
        const badge = setTwoLine(elem('span', 'ai-badge-status ' + badgeClass), badgeText);   // "🟢 출근 중" / "(대기 중 ✨)"
        right.append(badge);

        if (activeSess) {
          const btnView = elem('button', 'btn-plat-action btn-plat-ghost', T('🔍 자리 보기', '🔍 View'));
          btnView.addEventListener('click', () => {
            if (SETTINGS_WINDOW) {
              send({ cmd: 'pet-open-office', id: activeSess.id });
            } else {
              selectSession(activeSess.id);
            }
            setSettingsOpen(false);
          });
          right.append(btnView);
        }

        if (p.isConfigured) {
          const btnTest = elem('button', 'btn-plat-action btn-plat-test', T('🪑 자리에 앉히기', '🪑 Take a seat'));
          btnTest.title = T('사무실에 자리를 만들어요. 일을 시작하면 그때부터 하는 일이 보여요.', 'Adds a desk. Work shows up once this AI starts.');
          btnTest.addEventListener('click', () => {
            const shortName = p.name.split(' ')[0];
            send({
              cmd: 'seat-ai',
              ai: p.id,
              name: shortName
            });
          });
          if (!activeSess) right.append(btnTest);

          if (p.id === 'claude-desktop') {
            const btnGuide = elem('button', 'btn-plat-action btn-plat-ghost', T('📖 가이드', '📖 Guide'));
            btnGuide.addEventListener('click', () => send({ cmd: 'open-mcp-guide' }));
            right.append(btnGuide);
          } else if (p.type === 'webhook' || p.type === 'universal') {
            const btnHook = elem('button', 'btn-plat-action btn-plat-ghost', T('📖 웹훅 안내', '📖 Webhook Info'));
            btnHook.addEventListener('click', () => openAddAiModal('webhook'));
            right.append(btnHook);
          }

          const btnRemove = elem('button', 'btn-plat-action btn-plat-unconfig', T('연동 해제', 'Disconnect'));
          btnRemove.addEventListener('click', () => {
            if (p.isCustom) {
              saveCustomPlatform({ ...p, isConfigured: false });
            }
            send({ cmd: 'unconfigure-platform-mcp', id: p.id, path: p.configPath || '' });
          });
          right.append(btnRemove);
        } else {
          const btnConfig = elem('button', 'btn-plat-action btn-plat-config', T('⚡ 원클릭 연동', '⚡ 1-Click Connect'));
          btnConfig.addEventListener('click', () => {
            if (p.isCustom) {
              saveCustomPlatform({ ...p, isConfigured: true });
            }
            send({ cmd: 'configure-platform-mcp', id: p.id, path: p.configPath || '' });
          });
          right.append(btnConfig);

          if (p.id === 'claude-desktop') {
            const btnGuide = elem('button', 'btn-plat-action btn-plat-ghost', T('📖 가이드', '📖 Guide'));
            btnGuide.addEventListener('click', () => send({ cmd: 'open-mcp-guide' }));
            right.append(btnGuide);
          } else if (p.type === 'webhook' || p.type === 'universal') {
            const btnHook = elem('button', 'btn-plat-action btn-plat-ghost', T('📖 웹훅 안내', '📖 Webhook Info'));
            btnHook.addEventListener('click', () => openAddAiModal('webhook'));
            right.append(btnHook);
          }
        }

        // Edit button for custom platforms
        if (p.isCustom) {
          const btnEdit = elem('button', 'btn-plat-action btn-plat-edit', T('✏️ 편집', '✏️ Edit'));
          btnEdit.addEventListener('click', () => openEditCustomAiModal(p));
          right.append(btnEdit);
        }

        // Delete / Hide button
        const btnDelete = elem('button', 'btn-plat-action btn-plat-delete', T('🗑️ 삭제', '🗑️ Delete'));
        btnDelete.title = T('목록에서 제거합니다.', 'Remove from list.');
        btnDelete.addEventListener('click', () => {
          if (p.isCustom) {
            deleteCustomPlatform(p.id);
          } else {
            hidePlatform(p.id);
          }
        });
        right.append(btnDelete);

        card.append(left, right);
        grid.append(card);
      }
    }

    renderGrid();
    window._renderAiPlatformsGrid = renderGrid;
    return () => renderGrid();
  }};

// 설정 팝업의 탭. dot(): 이 탭에 볼 것이 있으면 점을 찍는다
const SETTINGS_TABS = [
  { id: 'display', icon: '🏢', name: T('화면 & 테마', 'Display & Theme') },
  { id: 'widget', icon: '🪟', name: T('바탕화면 위젯', 'Desktop Widget') },
  { id: 'interior', icon: '🛋️', name: T('인테리어 & 펫', 'Interior & Pets') },
  { id: 'music', icon: '🎵', name: T('코딩 BGM', 'Coding BGM') },
  { id: 'staff', icon: '👥', name: T('직원 & 팀', 'Staff & Teams') },
  { id: 'notify', icon: '🔔', name: T('알림 & 효과음', 'Alerts & Sounds') },
  { id: 'integration', icon: '⚡', name: T('AI & MCP 연동', 'AI & Integrations') },
  { id: 'phone', icon: '📱', name: T('휴대폰 원격', 'Mobile Remote'), dot: () => !!cloud?.enabled && cloud.state === 'error' },
  { id: 'system', icon: '⚙️', name: T('시스템 & 환경', 'System & Environment'), dot: () => !!appSettings?.update?.newer },
];

const settingRows = [];
const settingTabs = new Map();   // 탭 id → { tab, btn, pane }
let settingsTab = store.get('settingsTab', 'display');   // 마지막에 본 탭
if (settingsTab === 'office') settingsTab = 'display';
else if (settingsTab === 'general' || settingsTab === 'about') settingsTab = 'system';
else if (settingsTab === 'ai' || settingsTab === 'mcp') settingsTab = 'integration';
else if (settingsTab === 'mobile') settingsTab = 'phone';

function buildSettings() {
  for (const tab of SETTINGS_TABS) {
    const secs = SETTINGS.filter((sec) => sec.tab === tab.id)
      .map((sec) => ({ ...sec, items: sec.items.filter((it) => !(REMOTE && it.pcOnly)) }))   // 휴대폰 보기에서는 PC 전용 항목을 뺀다
      .filter((sec) => sec.items.length);
    if (!secs.length) continue;   // 휴대폰 보기에서 PC 전용만 있던 탭은 탭째 뺀다
    const pane = elem('div', 'spane');
    pane.setAttribute('role', 'tabpanel');
    for (const sec of secs) {
      if (sec.title) pane.append(elem('h3', '', sec.title));
      for (const it of sec.items) {
        const row = elem('div', 'setting');
        let desc = null, status = null;
        if (it.name) {
          const txt = elem('div', 'txt');
          desc = elem('div', 'desc');
          txt.append(elem('div', 'name', it.name), desc);
          if (it.status) status = txt.appendChild(elem('div', 'status'));
          row.append(txt);
        }
        const refresh = RENDER[it.type](it, row);
        pane.append(row);
        settingRows.push({ it, row, desc, status, refresh });
      }
    }
    const btn = elem('button', 'stab');
    btn.setAttribute('role', 'tab');
    btn.append(elem('span', 'ic', tab.icon), elem('span', 'nm', tab.name), elem('span', 'dot'));
    btn.addEventListener('click', () => showSettingsTab(tab.id));
    $('sTabs').append(btn);
    settingsBody.append(pane);
    settingTabs.set(tab.id, { tab, btn, pane });
  }
  if (!settingTabs.has(settingsTab)) settingsTab = settingTabs.keys().next().value;
  showSettingsTab(settingsTab, false);
}

function showSettingsTab(id, remember = true) {
  if (id === 'office') id = 'display';
  else if (id === 'ai' || id === 'mcp') id = 'integration';
  else if (id === 'mobile') id = 'phone';
  else if (id === 'general' || id === 'about') id = 'system';
  if (!settingTabs.has(id)) {
    id = settingTabs.keys().next().value || 'display';
  }
  settingsTab = id;
  if (remember) store.set('settingsTab', id);
  for (const [key, { btn, pane }] of settingTabs) {
    btn.classList.toggle('on', key === id);
    btn.setAttribute('aria-selected', String(key === id));
    pane.hidden = key !== id;
  }
  settingsBody.scrollTop = 0;
  refreshSettings();
  if (typeof syncYtIframePosition === "function") { syncYtIframePosition(); requestAnimationFrame(syncYtIframePosition); }
  if (typeof updateMainBgmBar === "function") updateMainBgmBar();
}

/** 버전 "1.1.2" 비교: a 가 더 새것이면 양수 */
function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

// 설정 맨 위 버전 줄: PC 는 앱 버전(새 버전이 있으면 [업데이트] 버튼까지), 휴대폰은 화면·PC 앱 버전을 나란히(어느 쪽이 옛것인지).
// 버튼은 한 번만 만든다(스냅샷마다 다시 만들면 누르는 도중에 바뀌어 클릭이 사라진다)
const verText = elem('span'), verWarn = elem('div', 'vwarn'), verBtn = elem('button', 'act');
verBtn.addEventListener('click', () => {
  const u = appSettings?.update;
  if (u?.canInstall) send({ cmd: 'update-install' });   // 앱이 "업데이트할까요?" 확인 창을 띄운다
  else if (u?.url) openUrl(u.url);
});
$('sVer').append(verText, verWarn, verBtn);

function refreshVersionLine() {
  let text, warn = '', btn = '';
  if (REMOTE) {
    text = T(`휴대폰 화면 v${PAGE_VERSION} · PC 앱 `, `Phone page v${PAGE_VERSION} · PC app `)
      + (remotePcVersion ? `v${remotePcVersion}` : T('v1.1.1 이하', 'v1.1.1 or older'));
    const d = cmpVersion(PAGE_VERSION, remotePcVersion || '1.1.1');
    if (d < 0) warn = T('⚠️ 휴대폰 화면이 PC 앱보다 옛 버전이에요 — 새로고침해 보세요(앱으로 설치했다면 완전히 닫았다 열기).',
      '⚠️ The phone page is older than the PC app — reload it (if installed as an app, close it fully and reopen).');
    else if (d > 0) warn = T('⚠️ PC 앱이 옛 버전이에요 — PC에서 ⚙️ 설정을 열면 맨 위에 [업데이트]가 나와요(안 보이면 맨 아래 정보 → [지금 확인]).',
      '⚠️ The PC app is older — open ⚙️ Settings on the PC and [Update] appears at the top (if not, About at the bottom → [Check now]).');
  } else {
    text = `Claude Office v${appSettings?.version || PAGE_VERSION}`;
    const up = appSettings?.update, ins = up?.install || {};
    if (['downloading', 'installing', 'error'].includes(ins.state)) warn = updateStatus().text;
    else if (up?.newer) {
      warn = T(`🎉 새 버전 v${up.latest} 이 나왔어요`, `🎉 Version ${up.latest} is out`);
      btn = up.canInstall ? T('업데이트', 'Update') : T('받으러 가기', 'Download');
    }
  }
  verText.textContent = text;
  verWarn.textContent = warn;
  verWarn.hidden = !warn;
  verBtn.textContent = btn;
  verBtn.hidden = !btn || DEMO;
}

function refreshSettings() {
  if (settingsEl.hidden) return;
  refreshVersionLine();
  for (const { tab, btn } of settingTabs.values()) btn.querySelector('.dot').hidden = !tab.dot?.();
  for (const { it, row, desc, status, refresh } of settingRows) {
    row.hidden = it.shown ? !it.shown() : false;
    if (row.hidden) continue;
    if (desc) desc.textContent = typeof it.desc === 'function' ? it.desc() : it.desc;
    if (status) {
      const st = it.status();
      status.textContent = st.text;
      status.style.color = st.tone;
    }
    refresh(it.enabled ? !it.enabled() : false);
  }
}

/** 설정 팝업 열기·닫기. 가운데에 뜨고 뒤(사무실·직원 상세 패널)는 그대로 둔다. tab: 그 탭으로 열기 */
function setSettingsOpen(open, tab) {
  if (SETTINGS_WINDOW && !open) {
    send({ cmd: 'close-settings' });
    return;
  }
  settingsEl.hidden = !open;
  btnSettings.classList.toggle("on", open);
  if (typeof syncYtIframePosition === "function") { syncYtIframePosition(); requestAnimationFrame(syncYtIframePosition); }
  if (typeof updateMainBgmBar === "function") updateMainBgmBar();
  if (open) {
    tooltipEl.hidden = true;
    if (tab) showSettingsTab(tab);
    if (!DEMO && !REMOTE) send({ cmd: 'scan-ai-platforms', silent: true });
  }
  refreshSettings();
  // 새 버전 확인은 12시간마다라, 설정을 열 때 10분 넘게 지났으면 한 번 더 물어본다(새 버전 알림을 켜 둔 경우만)
  const u = appSettings?.update;
  if (open && !DEMO && !REMOTE && appSettings?.updateCheck && !['downloading', 'installing'].includes(u?.install?.state)
      && Date.now() - (u?.checkedAt || 0) > 10 * 60 * 1000) send({ cmd: 'update-check' });
}

// ───────────────────────────── 오른쪽 서랍(직원 상세 패널·근무 일지) ─────────────────────────────
// 한 번에 하나만 열린다(설정은 가운데 팝업이라 서랍이 아니다). 펼치면 사무실을 서랍 자리를 뺀 폭에 맞춰 다시 배치해 직원을 가리지 않고,
// 접으면 오른쪽 끝에 손잡이만 남기고 사무실이 창 전체를 쓴다. ✕ 는 완전히 닫기.

const DRAWER_W = 330;        // office.css 의 --drawer-w 와 같게
const DRAWER_MIN_VIEW = 360; // 창이 너무 좁아 이만큼도 안 남으면 비켜 주지 않고 예전처럼 서랍이 위에 덮는다
let drawerFolded = false;

const drawerOpen = () => !panelEl.hidden;

/** 사무실을 그릴 수 있는 폭(CSS 픽셀). 펼친 서랍 자리는 뺀다. */
function viewW() {
  const reserve = drawerOpen() && !drawerFolded && innerWidth - DRAWER_W >= DRAWER_MIN_VIEW;
  return innerWidth - (reserve ? DRAWER_W : 0);
}

function setDrawerFolded(v) {
  drawerFolded = v;
  if (v && document.activeElement?.closest('.drawer')) document.activeElement.blur();   // 접힌 칸에 글자가 들어가지 않게
  syncDrawers();
}

/** 서랍 상태를 화면에 반영: HUD 비키기(panel-open), 접힘(drawer-folded), 손잡이 글자. */
function syncDrawers() {
  const open = drawerOpen();
  if (!open) drawerFolded = false;   // 닫았다가 다시 열면 펼친 채로
  document.body.classList.toggle('panel-open', open && !drawerFolded);
  if (hudParts.length) fitHud();
  placeToasts();
  document.body.classList.toggle('drawer-folded', open && drawerFolded);
  drawerTab.hidden = !open;
  if (!open) return;
  const s = data.sessions.find((x) => x.id === selectedId);
  drawerTab.querySelector('.arrow').textContent = drawerFolded ? '◀' : '▶';
  drawerTab.querySelector('.lbl').textContent = drawerFolded ? (s ? displayName(s) : selectedId === REPORT_ID ? T('근무 일지', 'Work log') : '') : '';
  drawerTab.title = drawerFolded ? T('펼치기', 'Expand') : T('접기 — 사무실을 넓게 보기', 'Fold — see more of the office');
}

drawerTab.addEventListener('click', () => setDrawerFolded(!drawerFolded));

btnSettings.addEventListener('click', () => setSettingsOpen(settingsEl.hidden));
$('sClose').addEventListener('click', () => setSettingsOpen(false));
settingsEl.addEventListener('click', (e) => { if (e.target === settingsEl) setSettingsOpen(false); });   // 팝업 바깥(어두운 곳)을 누르면 닫기
const sHead = document.querySelector('#settings .mhead');
if (sHead) {
  sHead.addEventListener('mousedown', (e) => {
    if (SETTINGS_WINDOW && e.button === 0 && !(e.target instanceof Element && e.target.closest('button, input, a, select'))) {
      send({ cmd: 'settings-drag' });
    }
  });
}

// ───────────────────────────── 📱 캔버스 터치 핀치 줌 & 팬 & 더블 탭 포커스 ─────────────────────────────

let canvasZoomScale = 1.0;
let canvasPanX = 0, canvasPanY = 0;
let touchState = {
  active: false,
  mode: 'none', // 'pan' | 'pinch'
  startX: 0,
  startY: 0,
  initPanX: 0,
  initPanY: 0,
  initDist: 0,
  initScale: 1.0,
  lastTapTime: 0,
};

function applyCanvasTransform(animate = false) {
  if (animate) canvas.style.transition = 'transform 0.22s ease-out';
  else canvas.style.transition = 'none';

  canvas.style.transformOrigin = '0 0';
  canvas.style.transform = `translate3d(${canvasPanX}px, ${canvasPanY}px, 0) scale(${canvasZoomScale})`;
}

function resetCanvasZoom(animate = true) {
  canvasZoomScale = 1.0;
  canvasPanX = 0;
  canvasPanY = 0;
  applyCanvasTransform(animate);
}

function zoomToPoint(cx, cy, targetScale = 2.2) {
  canvasZoomScale = targetScale;
  canvasPanX = clamp(innerWidth / 2 - cx * targetScale, innerWidth - (cssW * targetScale), 0);
  canvasPanY = clamp(innerHeight / 2 - cy * targetScale, innerHeight - (logicalH * U * targetScale), 0);
  applyCanvasTransform(true);
}

function getCanvasPos(e) {
  if (canvasZoomScale !== 1.0) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const normX = (e.clientX - rect.left) / rect.width;
      const normY = (e.clientY - rect.top) / rect.height;
      return { x: normX * cssW, y: normY * (logicalH * U) };
    }
  }
  return { x: e.offsetX, y: e.offsetY };
}

canvas.addEventListener('touchstart', (e) => {
  if (WIDGET_WINDOW || widgetOn()) return;

  const now = Date.now();
  if (e.touches.length === 2) {
    e.preventDefault();
    touchState.mode = 'pinch';
    touchState.initDist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    touchState.initScale = canvasZoomScale;
    touchState.initPanX = canvasPanX;
    touchState.initPanY = canvasPanY;
  } else if (e.touches.length === 1) {
    touchState.active = true;
    touchState.startX = e.touches[0].clientX;
    touchState.startY = e.touches[0].clientY;
    touchState.initPanX = canvasPanX;
    touchState.initPanY = canvasPanY;

    // 더블 탭 감지 (320ms 이내): 확대 리셋 또는 해당 위치 확대
    if (now - touchState.lastTapTime < 320) {
      e.preventDefault();
      touchState.lastTapTime = 0;
      if (canvasZoomScale > 1.2) {
        resetCanvasZoom(true);
      } else {
        const rect = canvas.getBoundingClientRect();
        const tapX = (e.touches[0].clientX - rect.left) / canvasZoomScale;
        const tapY = (e.touches[0].clientY - rect.top) / canvasZoomScale;
        zoomToPoint(tapX, tapY, 2.2);
      }
      return;
    }
    touchState.lastTapTime = now;
    touchState.mode = canvasZoomScale > 1.05 ? 'pan' : 'none';
  }
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
  if (WIDGET_WINDOW || widgetOn()) return;

  if (touchState.mode === 'pinch' && e.touches.length === 2) {
    e.preventDefault();
    const curDist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    if (touchState.initDist > 0) {
      const factor = curDist / touchState.initDist;
      canvasZoomScale = clamp(touchState.initScale * factor, 1.0, 3.5);
      applyCanvasTransform(false);
    }
  } else if (touchState.mode === 'pan' && e.touches.length === 1 && canvasZoomScale > 1.05) {
    e.preventDefault();
    const dx = e.touches[0].clientX - touchState.startX;
    const dy = e.touches[0].clientY - touchState.startY;
    canvasPanX = touchState.initPanX + dx;
    canvasPanY = touchState.initPanY + dy;
    applyCanvasTransform(false);
  }
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  if (e.touches.length === 0) {
    touchState.mode = 'none';
    touchState.active = false;
    if (canvasZoomScale <= 1.05) {
      resetCanvasZoom(true);
    }
  } else if (e.touches.length === 1) {
    touchState.mode = canvasZoomScale > 1.05 ? 'pan' : 'none';
    touchState.startX = e.touches[0].clientX;
    touchState.startY = e.touches[0].clientY;
    touchState.initPanX = canvasPanX;
    touchState.initPanY = canvasPanY;
  }
});

function hitTest(px, py) {
  const lx = px / U, ly = py / U;
  const out = desks.find((d) => d.pos && lx >= d.pos.x - 3 && lx < d.pos.x + 14 && ly >= d.pos.y - 3 && ly < d.pos.y + 25);   // 휴게실·회의실에 있는 직원
  return out || desks.find((d) => lx >= d.x && lx < d.x + CELL_W && ly >= d.y && ly < d.y + CELL_H) || null;
}

function hitWhiteboard(px, py) {
  if (!curWhiteboardBox) return false;
  const lx = px / U, ly = py / U;
  return lx >= curWhiteboardBox.x - 1 && lx <= curWhiteboardBox.x + curWhiteboardBox.w + 1 &&
         ly >= curWhiteboardBox.y - 1 && ly <= curWhiteboardBox.y + curWhiteboardBox.h + 1;
}

canvas.addEventListener('mousemove', (e) => {
  const pos = getCanvasPos(e);
  const hitWb = hitWhiteboard(pos.x, pos.y);
  if (hitWb) {
    hoverId = null;
    canvas.style.cursor = 'pointer';
    tooltipEl.replaceChildren();
    const add = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; tooltipEl.append(el); };
    add('b', T('📋 팀 현황판', '📋 Team Board'));
    const n = boardCounts();
    add('div', T(`내 차례 ${n.mine} · 일하는 중 ${n.work} · 쉬는 중 ${n.rest}`, `Your turn ${n.mine} · Working ${n.work} · Resting ${n.rest}`));
    add('div', T('클릭하여 열기', 'Click to open'), 'dim');
    tooltipEl.hidden = false;
    const r = tooltipEl.getBoundingClientRect();
    tooltipEl.style.left = clamp(e.clientX + 14, 4, viewW() - r.width - 4) + 'px';
    tooltipEl.style.top = clamp(e.clientY + 14, 4, innerHeight - r.height - 4) + 'px';
    return;
  }
  const fHit = hitFurniture(pos.x, pos.y);
  if (fHit) {
    hoverId = null;
    canvas.style.cursor = 'pointer';
    tooltipEl.replaceChildren();
    const add = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; tooltipEl.append(el); };
    add('b', fHit.name || T('🛋️ 오피스 인테리어 가구', '🛋️ Office Decor'));
    add('div', T('클릭하여 상호작용하기', 'Click to interact'), 'dim');
    tooltipEl.hidden = false;
    const r = tooltipEl.getBoundingClientRect();
    tooltipEl.style.left = clamp(e.clientX + 14, 4, viewW() - r.width - 4) + 'px';
    tooltipEl.style.top = clamp(e.clientY + 14, 4, innerHeight - r.height - 4) + 'px';
    return;
  }
  const catHit = hitOfficeCat(pos.x, pos.y);
  if (catHit) {
    hoverId = null;
    canvas.style.cursor = 'pointer';
    tooltipEl.replaceChildren();
    const add = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; tooltipEl.append(el); };
    add('b', `🐱 ${catHit.name} (${T(catHit.breed.name, catHit.breed.enName)})`);
    add('div', T(`친밀도: ${officeCatState.affection || 50}% 💕 · 상태: ${getCatStateDesc(catHit.state)}`, `Affection: ${officeCatState.affection || 50}% 💕 · State: ${getCatStateDesc(catHit.state)}`));
    add('div', T('클릭: 쓰다듬기 (더블 클릭: 이름 변경)', 'Click: Pet (Double-click: Rename)'), 'dim');
    tooltipEl.hidden = false;
    const r = tooltipEl.getBoundingClientRect();
    tooltipEl.style.left = clamp(e.clientX + 14, 4, viewW() - r.width - 4) + 'px';
    tooltipEl.style.top = clamp(e.clientY + 14, 4, innerHeight - r.height - 4) + 'px';
    return;
  }
  const hit = hitTest(pos.x, pos.y);
  hoverId = hit ? hit.s.id : null;
  canvas.style.cursor = hit ? 'pointer' : 'default';
  if (!hit) { tooltipEl.hidden = true; return; }
  const s = hit.s, a = actOf(s);
  const st = sessionStatus(s);
  tooltipEl.replaceChildren();
  const add = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; tooltipEl.append(el); };
  const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  const note = noteOf(s.id);
  add('b', `[${st.label}] ${displayName(s)}`);
  if (note.nick) add('div', T(`세션 이름: ${s.name}`, `Session name: ${s.name}`), 'dim');
  add('div', `${st.icon} [${st.label}] — ${s.text || st.label}`);
  if (note.memo) add('div', '📝 ' + clip(note.memo.replace(/\s+/g, ' ').trim(), 90));
  if (s.reply && s.act === 'idle') add('div', '💬 ' + clip(plainMd(s.reply), 90));
  if (s.prompt) add('div', '📨 ' + clip(s.prompt, 90), 'dim');
  (s.interns || []).forEach((it) => add('div', `${it.icon} ${it.name}: ${it.text}`, 'dim'));   // 이름이 이미 "탐색 인턴" 꼴
  add('div', T('클릭하면 자세히 보기', 'Click for details'), 'dim');
  tooltipEl.hidden = false;
  const r = tooltipEl.getBoundingClientRect();
  tooltipEl.style.left = clamp(e.clientX + 14, 4, viewW() - r.width - 4) + 'px';
  tooltipEl.style.top = clamp(e.clientY + 14, 4, innerHeight - r.height - 4) + 'px';
});

canvas.addEventListener('mouseleave', () => { hoverId = null; tooltipEl.hidden = true; });

// ⚡ 책상 더블 클릭 시 해당 세션의 콘솔/터미널 창으로 즉시 점프
canvas.addEventListener('dblclick', (e) => {
  if (WIDGET_WINDOW || widgetOn() || REMOTE) return;
  const pos = getCanvasPos(e);
  const catHit = hitOfficeCat(pos.x, pos.y);
  if (catHit) {
    renameOfficeCat(catHit);
    return;
  }
  const hit = hitTest(pos.x, pos.y);
  if (hit && hit.s) {
    jumpToConsole(hit.s.id, hit.s);
  }
});

canvas.addEventListener('click', (e) => {
  const pos = getCanvasPos(e);
  if (hitWhiteboard(pos.x, pos.y)) {
    openWhiteboardModal();
    return;
  }
  const fHit = hitFurniture(pos.x, pos.y);
  if (fHit) {
    interactFurniture(fHit);
    return;
  }
  const catHit = hitOfficeCat(pos.x, pos.y);
  if (catHit) {
    petOfficeCat(catHit);
    return;
  }
  const hit = hitTest(pos.x, pos.y);
  if (hit && hit.s.id === selectedId && !panelEl.hidden) {   // 같은 직원을 다시 누르면 접기·펼치기
    setDrawerFolded(!drawerFolded);
    return;
  }
  selectedId = hit ? hit.s.id : null;
  if (hit) drawerFolded = false;                    // 다른 직원을 누르면 펼쳐서 보여 준다
  if (!settingsEl.hidden) setSettingsOpen(false);   // 사무실을 누르면 설정은 닫힌다
  renderPanel();
});

$('pClose').addEventListener('click', () => { selectedId = null; renderPanel(); if (appMode === 'office') renderCleanOffice(); });
if ($('pPet')) {
  $('pPet').addEventListener('click', () => {
    if (!selectedId) return;
    const active = petOn() && petSessionPref() === selectedId;
    if (active) {
      setPetSession('');
    } else {
      setPetSession(selectedId);
      if (!petOn()) setPet(true);
    }
  });
}
$('pSeatL').addEventListener('click', () => { if (selectedId) { moveSeat(selectedId, -1); markQuest('move_seat'); } });
$('pSeatR').addEventListener('click', () => { if (selectedId) { moveSeat(selectedId, 1); markQuest('move_seat'); } });
// 작업 폴더를 탐색기로 — 경로는 앱이 자기 스냅샷에서 찾는다(화면이 보낸 경로를 그대로 열지 않음)
$('pOpenDir').addEventListener('click', () => { if (selectedId) send({ cmd: 'open-folder', id: selectedId }); });
if ($('pFocusWin')) {
  $('pFocusWin').addEventListener('click', () => { if (selectedId) send({ cmd: 'focus-session', id: selectedId }); });
}

// 빠른 직원 검색(HUD 🔍 버튼 및 / 단축키)
const btnSearch = $('btnSearch'), searchWrapEl = $('searchWrap'), hudSearchEl = $('hudSearch'), hudSearchClearEl = $('hudSearchClear');

function setSearchOpen(open, clear = false) {
  if (!searchWrapEl || !hudSearchEl) return;
  if (open) markQuest('try_search');
  if (clear || !open) {
    searchQuery = '';
    hudSearchEl.value = '';
    layoutKey = '';
  }
  searchWrapEl.hidden = !open;
  if (btnSearch) btnSearch.classList.toggle('on', open);
  refreshHud();
  if (open) hudSearchEl.focus();
}

if (btnSearch) btnSearch.addEventListener('click', () => setSearchOpen(searchWrapEl.hidden));
if (hudSearchClearEl) hudSearchClearEl.addEventListener('click', () => setSearchOpen(false, true));
if (hudSearchEl) {
  hudSearchEl.addEventListener('input', () => {
    searchQuery = hudSearchEl.value;
    layoutKey = '';
    refreshHud();
  });
  hudSearchEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setSearchOpen(false, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const first = visibleSessions()[0];
      if (first) selectSession(first.id);
      else if (!REMOTE && hudSearchEl.value.trim()) { const q = hudSearchEl.value.trim(); setSearchOpen(false, true); openFind(q); }   // 그런 직원이 없으면 대화에서
    }
  });
}

// 키보드 단축키: Esc(닫기), /(직원 검색), 1~9(책상 직원 선택), M(미니위젯), W(작게 보기), R(근무 일지), A(업적 도감)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const msModal = modeSelectModal;
    if (newsModalEl && !newsModalEl.hidden) { closeNewsModal(); return; }
    if (addAiModalEl && !addAiModalEl.hidden) { closeAddAiModal(); return; }
    if (sessionFaqModalEl && !sessionFaqModalEl.hidden) { closeSessionFaqModal(); return; }
    if (petModeMenuEl && !petModeMenuEl.hidden) { closePetModeMenu(); return; }
    if (msModal && !msModal.hidden) { msModal.hidden = true; return; }
    if (connectGuideEl && !connectGuideEl.hidden) { closeConnectGuide(); return; }
    if (quickFor) { closeQuick(); return; }
    if (!handModalEl.hidden) { closeHandoff(); return; }
    if (!hireModalEl.hidden) { closeHire(); return; }
    if (!chatModalEl.hidden) { closeChat(); return; }
    if (!findModalEl.hidden) { closeFind(); return; }
    if (!inboxModalEl.hidden) { closeInbox(); return; }
    if (whiteboardModalEl && !whiteboardModalEl.hidden) { closeWhiteboardModal(); return; }
    if (achieveModalEl && !achieveModalEl.hidden) { closeAchieveModal(); return; }
    if (WIDGET_WINDOW) return;
    const inInput = e.target instanceof Element && e.target.matches('input, textarea, select');
    if (inInput) { e.target.blur(); return; }
    if (searchWrapEl && !searchWrapEl.hidden) { setSearchOpen(false, true); return; }
    if (broadcastModalEl && !broadcastModalEl.hidden) { closeBroadcastModal(); return; }
    if (nightShiftModalEl && !nightShiftModalEl.hidden) { closeNightShiftModal(); return; }
    if (shopModalEl && !shopModalEl.hidden) { closeShopModal(); return; }
    const arcModal = $('arcadeModal');
    if (arcModal && !arcModal.hidden) { closeArcadeModal(); return; }
    const wrpModal = $('wrappedModal');
    if (wrpModal && !wrpModal.hidden) { closeWrappedModal(); return; }
    if (!settingsEl.hidden) { setSettingsOpen(false); return; }
    selectedId = null;
    renderPanel();
    return;
  }
  if (WIDGET_WINDOW) return;
  const inInput = e.target instanceof Element && e.target.matches('input, textarea, select');
  if (inInput) return;

  // ⚡ Alt+1~9 또는 Ctrl+1~9: 해당 직원의 콘솔/터미널 창으로 즉시 점프
  if ((e.altKey || e.ctrlKey) && e.key >= '1' && e.key <= '9' && !REMOTE) {
    e.preventDefault();
    const idx = Number(e.key) - 1;
    const list = visibleSessions();
    if (list[idx]) {
      jumpToConsole(list[idx].id, list[idx]);
    }
    return;
  }

  // ⚡ J 키: 현재 선택된 직원의 콘솔/터미널 창으로 점프
  if (e.key.toLowerCase() === 'j' && selectedId && !e.ctrlKey && !e.altKey && !e.metaKey && !REMOTE) {
    e.preventDefault();
    const s = data.sessions.find((x) => x.id === selectedId);
    if (s) jumpToConsole(selectedId, s);
    return;
  }

  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === '/') {
    e.preventDefault();
    setSearchOpen(true);
    return;
  }
  if (e.key >= '1' && e.key <= '9' && settingsEl.hidden) {
    const idx = Number(e.key) - 1;
    const list = visibleSessions();
    if (list[idx]) selectSession(list[idx].id);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'm' && !REMOTE) {
    e.preventDefault();
    setPet(!petOn());
  } else if (k === 'w') {
    e.preventDefault();
    setWidget(!widgetOn());
  } else if (k === 'r') {
    e.preventDefault();
    btnToday.click();
  } else if (k === 'i') {
    e.preventDefault();
    btnBox.click();
  } else if (k === 'k') {
    e.preventDefault();
    if (whiteboardModalEl.hidden) openWhiteboardModal(); else closeWhiteboardModal();
  } else if (k === 'f' && !REMOTE) {
    e.preventDefault();
    openFind();
  } else if (k === 'c' && selectedId && selectedId !== REPORT_ID) {
    e.preventDefault();
    openChat(selectedId);
  } else if (k === 'a') {
    e.preventDefault();
    if (appMode !== 'office' && btnAchieve) btnAchieve.click();
  } else if (k === 's') {
    e.preventDefault();
    if (appMode !== 'office') {
      if (shopModalEl && !shopModalEl.hidden) closeShopModal();
      else openShopModal();
    }
  } else if (k === 'b') {
    e.preventDefault();
    if (broadcastModalEl && !broadcastModalEl.hidden) closeBroadcastModal();
    else openBroadcastModal();
  } else if (k === 'n') {
    e.preventDefault();
    if (nightShiftModalEl && !nightShiftModalEl.hidden) closeNightShiftModal();
    else openNightShiftModal();
  }
});

// 상세 패널의 별명·메모·캐릭터 꾸미기 칸. 글자를 칠 때마다 바로 저장한다(따로 저장 버튼 없음)
const nickEl = $('pNick'), memoEl = $('pMemo'), lookBarEl = $('pLookBar');
let noteFor = null;   // 입력칸이 지금 어느 세션 것인지

const DECO_ITEMS = [
  [0, '☕', T('머그컵', 'Mug')],
  [1, '🪴', T('화분', 'Plant')],
  [2, '📚', T('책', 'Books')],
  [3, '🖼️', T('액자', 'Frame')],
];

function renderLookBar(s) {
  if (!lookBarEl || REMOTE) return;
  const n = noteOf(s.id);
  const L = looks(s.id);
  const curGender = getSessionGender(s.id);
  const isMale = curGender === 'm';

  const genderBtn = elem('button', 'mini' + (isMale ? ' male' : ' female'), isMale ? T('👦 남', '👦 Male') : T('👧 여', '👧 Female'));
  genderBtn.title = T(`성별: ${isMale ? '남자' : '여자'} (클릭하여 ${isMale ? '여자' : '남자'}로 전환)`, `Gender: ${isMale ? 'Male' : 'Female'} (Click to switch)`);
  genderBtn.addEventListener('click', () => {
    const nextG = isMale ? 'f' : 'm';
    setNote(s.id, { gender: nextG });
    renderLookBar(s);
    lookCache.clear();
    if (petOn()) renderPet();
    if (appMode === 'office') renderCleanOffice();
    send({ cmd: 'gender-update', id: s.id, gender: nextG });
  });

  const roll = elem('button', 'mini', T('🎲 모습 바꾸기', '🎲 Change look'));
  roll.title = T('직원의 헤어·안경·옷 색상을 다른 조합으로 바꿉니다', 'Change hair, glasses, and outfit colors');
  roll.addEventListener('click', () => {
    setNote(s.id, { look: ((noteOf(s.id).look || 0) % 99) + 1 });
    renderLookBar(s);
    if (petOn()) renderPet();
    markQuest('decorate_desk');
  });
  const decos = DECO_ITEMS.map(([idx, ic, label]) => {
    const b = elem('button', 'mini' + (L.deco === idx ? ' on' : ''), ic);
    b.title = T(`책상 소품: ${label}`, `Desk item: ${label}`);
    b.addEventListener('click', () => {
      setNote(s.id, { deco: idx });
      renderLookBar(s);
      if (petOn()) renderPet();
      markQuest('decorate_desk');
    });
    return b;
  });
  const children = [genderBtn, roll, ...decos];
  if (n.look || n.deco !== undefined || n.gender) {
    const rst = elem('button', 'mini', '↺');
    rst.title = T('원래 기본 모습·소품·성별로 되돌리기', 'Restore default look, item & gender');
    rst.addEventListener('click', () => {
      setNote(s.id, { look: 0, deco: -1, gender: null });
      renderLookBar(s);
      lookCache.clear();
      if (petOn()) renderPet();
      if (appMode === 'office') renderCleanOffice();
      send({ cmd: 'gender-update', id: s.id });
    });
    children.push(rst);
  }
  lookBarEl.replaceChildren(...children);
}

nickEl.addEventListener('input', () => {
  if (!noteFor) return;
  if (REMOTE) { queuePhoneEdit(noteFor); return; }   // 휴대폰: PC로 보낸다(PC가 반영해 다시 올리면 보임)
  setNote(noteFor, { nick: nickEl.value.trim() });
  renderPanel();
  refreshSettings();   // 체크 목록의 이름도
  if (nickEl.value.trim()) markQuest('set_nickname');
});
memoEl.addEventListener('input', () => {
  if (!noteFor) return;
  if (REMOTE) queuePhoneEdit(noteFor);
  else setNote(noteFor, { memo: memoEl.value });
  if (memoEl.value.trim()) markQuest('write_memo');
});

// ── ✏️ 고친 파일: 이번 지시에서 직원과 인턴이 고친 것(s.changes). 숫자는 기록에 있는 줄만 센 것이라 모르면 안 적는다.
const FILES_FIRST = 6;
let filesSig = '', filesOpen = null;   // 펼쳐 둔 직원
const baseName = (p) => p.split('\\').pop();
/** 파일이 든 폴더 — 작업 폴더 안이면 그 아래만. */
function fileDir(p, cwd) {
  const dir = p.slice(0, Math.max(0, p.length - baseName(p).length - 1)), root = (cwd || '').replaceAll('/', '\\').replace(/\\+$/, '');
  if (root && dir.toLowerCase() === root.toLowerCase()) return '';
  return root && dir.toLowerCase().startsWith(root.toLowerCase() + '\\') ? dir.slice(root.length + 1) : dir;
}
function lineCount(add, del) {
  const box = elem('span', 'pf-n');
  if (add) box.append(elem('span', 'add', `+${add.toLocaleString()}`));
  if (del) box.append(elem('span', 'del', `−${del.toLocaleString()}`));
  return box;
}
/** 결재함 한 줄: "CartService.cs 외 2개". */
const filesBrief = (c) => baseName(c.files[0].path) + (c.count > 1 ? T(` 외 ${c.count - 1}개`, ` and ${c.count - 1} more`) : '');

function renderFiles(s) {
  const box = $('pFiles'), c = s.changes;
  const sig = c ? JSON.stringify([s.id, s.cwd, c, filesOpen === s.id]) : '';
  if (sig === filesSig) return;   // 같으면 그대로(누르는 사이에 다시 만들지 않게)
  filesSig = sig;
  box.hidden = !c;
  if (!c) return box.replaceChildren();
  const head = elem('h3', 'pf-head');
  head.append(elem('span', '', T(`고친 파일 ${c.count}개`, `Changed files: ${c.count}`)), lineCount(c.add, c.del));
  head.title = T('이번 지시에서 고친 파일이에요. 숫자는 고칠 때마다 더하고 뺀 줄의 합이고, 명령을 실행해서 바뀐 파일은 나오지 않아요.',
    'Files changed for this instruction. Numbers add up every edit. Files changed by running commands are not listed.');
  const shown = filesOpen === s.id ? c.files : c.files.slice(0, FILES_FIRST);
  const rows = shown.map((f) => {
    const row = elem(REMOTE || DEMO ? 'div' : 'button', 'pf-row'), dir = fileDir(f.path, s.cwd);
    const nm = elem('span', 'pf-nm', baseName(f.path));
    if (f.new) nm.append(elem('span', 'pf-new', T('새 파일', 'new')));
    row.append(nm, lineCount(f.add, f.del));
    if (dir) row.append(elem('span', 'pf-dir', dir));
    if (!REMOTE && !DEMO) {
      row.title = T('탐색기에서 보기', 'Show in Explorer');
      row.addEventListener('click', () => send({ cmd: 'show-file', id: s.id, path: f.path }));
    }
    return row;
  });
  if (shown.length < c.files.length) {
    const more = elem('button', 'mini', T(`나머지 ${c.count - shown.length}개 보기`, `Show ${c.count - shown.length} more`));
    more.addEventListener('click', () => { filesOpen = s.id; renderFiles(s); });
    rows.push(more);
  } else if (c.count > c.files.length) rows.push(elem('div', 'dim', T(`이 밖에 ${c.count - c.files.length}개가 더 있어요`, `${c.count - c.files.length} more not shown`)));
  box.replaceChildren(head, ...rows);
}

// ── 🎁 건네준 파일(s.given, 최근 것부터). 아직 있는지와 작은 그림은 앱에 물어본다(PC 에서만)
let givenSig = '', givenOpen = null;
const givenSeen = new Map();   // "세션\n경로" → {gone, img}
function renderGiven(s) {
  const box = $('pGiven'), g = s.given;
  const sig = g ? JSON.stringify([s.id, g, givenOpen === s.id]) : '';
  if (sig === givenSig) return;
  if (g && !REMOTE && !DEMO && !givenSig.startsWith(JSON.stringify([s.id, g]).slice(0, -1))) send({ cmd: 'given', id: s.id });
  givenSig = sig;
  box.hidden = !g;
  drawGiven(s);
}
const givenWhen = (t) => {
  const d = new Date(t), hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date(now()).toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
};
function drawGiven(s) {
  const box = $('pGiven'), g = s.given || [];
  if (!g.length) return box.replaceChildren();
  const shown = givenOpen === s.id ? g : g.slice(0, 3), out = [elem('h3', '', T(`건네준 파일 ${g.length}개`, `Files handed to you: ${g.length}`))];
  shown.forEach((f, i) => {
    if (i && shown[i - 1].at === f.at) { /* 한 번에 건넨 것은 설명을 한 번만 */ }
    else {
      const cap = elem('p', 'gv-cap');
      if (f.cap) cap.append(elem('span', '', f.cap));
      cap.append(elem('span', 'dim', givenWhen(f.at)));
      out.push(cap);
    }
    const is = DEMO ? { img: demoGiven() } : givenSeen.get(`${s.id}\n${f.path}`) || {}, can = !REMOTE && !DEMO && !is.gone;
    const row = elem(can ? 'button' : 'div', 'pf-row gv-row');
    if (is.img) { const im = elem('img', 'gv-img'); im.src = is.img; im.alt = ''; row.append(im); }
    const nm = elem('span', 'pf-nm', baseName(f.path));
    if (is.gone) nm.append(elem('span', 'gv-gone', T('지금은 없는 파일', 'no longer there')));
    row.append(nm);
    if (can) {
      row.title = T('탐색기에서 보기', 'Show in Explorer');
      row.addEventListener('click', () => send({ cmd: 'show-given', id: s.id, path: f.path }));
    }
    out.push(row);
  });
  if (shown.length < g.length) {
    const more = elem('button', 'mini', T(`나머지 ${g.length - shown.length}개 보기`, `Show ${g.length - shown.length} more`));
    more.addEventListener('click', () => { givenOpen = s.id; renderGiven(s); });
    out.push(more);
  }
  box.replaceChildren(...out);
}
function onGiven(m) {
  for (const f of m.files) givenSeen.set(`${m.id}\n${f.path}`, f);
  const s = data?.sessions?.find((x) => x.id === m.id);
  if (s && givenSig.startsWith(JSON.stringify([m.id]).slice(0, -1))) drawGiven(s);
}
let demoGivenImg = '';
/** 견본에서 보여 줄 그림: 버튼 색을 맞추기 전과 뒤. */
function demoGiven() {
  if (demoGivenImg) return demoGivenImg;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = 560; c.height = 220;
  [['#e8894a', '#4fa36a'], ['#4a7de8', '#4a7de8']].forEach((cs, i) => {
    const l = 10 + i * 275;
    x.fillStyle = '#f3f1ec'; x.fillRect(l, 10, 265, 200);
    x.fillStyle = '#cfcabf'; x.fillRect(l + 20, 30, 150, 14); x.fillRect(l + 20, 56, 225, 8); x.fillRect(l + 20, 72, 190, 8);
    cs.forEach((v, k) => { x.fillStyle = v; x.fillRect(l + 20 + k * 116, 140, 106, 40); x.fillStyle = '#fff'; x.fillRect(l + 48 + k * 116, 156, 50, 8); });
  });
  return (demoGivenImg = c.toDataURL());
}

function listItem(icon, text, time) {
  const li = document.createElement('li');
  if (time) { const t = document.createElement('span'); t.className = 't'; t.textContent = time; li.append(t); }
  const x = document.createElement('span');
  x.className = 'x';
  x.textContent = `${icon} ${text}`;
  li.append(x);
  return li;
}

// ───────────────────────────── 오늘의 근무 일지 · 비용 · 문맥 ─────────────────────────────
// 앱이 세션마다 보내는 today / yesterday / week: {work(ms), prompts, in, out, cacheRead, cacheWrite, tools:[{n, c}]} — 인턴 몫 포함

const REPORT_ID = '@today';
let reportRange = 'today';   // 'today' | 'yesterday' | 'week'

function fmtTok(n) {
  if (!n) return '0';
  if (n < 1000) return String(n);
  if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + 'K';
  return (n / 1e6).toFixed(n < 1e7 ? 2 : 1) + 'M';
}
const tokIn = (t) => (t.in || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);   // 모델이 읽은 전체(캐시 포함)
const fmtWork = (ms) => (ms >= 60000 ? fmtDur(ms) : ms > 0 ? T('1분 미만', 'under 1m') : T('0분', '0m'));

/** API 로 썼을 때의 값(달러). PC 앱이 답변마다 그 모델의 공식 가격으로 계산해 보낸다(ApiPrice.cs). 값을 모르는 모델뿐이면 '—'. */
const fmtCost = (t) => (t?.cost == null ? '—' : fmtUsd(t.cost));

function fmtUsd(v) {
  if (!v || v < 0.005) return '$0.00';
  if (v < 10) return '$' + v.toFixed(2);
  return '$' + v.toFixed(1);
}

// 대화가 저절로 압축되는 길이. Claude Code 는 창이 꽉 차기 조금 전(약 3.3만 토큰 남았을 때)에 스스로 압축한다 —
// 실제 기록의 압축 139번: 창 40만은 36만~38만, 100만은 약 97만에서. 그래서 사람에게 /compact 를 시키지 않는다.
// 100만 모델(Fable 전부, Opus 4.7·Sonnet 5·Haiku 5.5 부터)은 기본 창이 40만이고, 나머지는 20만.
// 기록 파일에는 설정값이 없어, 기준을 이미 넘었으면 사용자가 창을 늘린 것으로 보고 100만으로 잡는다.
const CTX_SMALL = 200000, CTX_LARGE = 400000, CTX_FULL = 1000000, CTX_ROOM = 33000;
const CTX_LARGE_FROM = { fable: 0, opus: 407, sonnet: 500, haiku: 505 };   // 계열별 첫 버전(주*100+부)
const ctxBaseOf = new Map();
function ctxLimit(s) {
  const model = String(s?.model || '').toLowerCase();
  let base = ctxBaseOf.get(model);
  if (!base) {
    const m = model.match(/claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/);
    base = m && Number(m[2]) * 100 + Number(m[3] || 0) >= (CTX_LARGE_FROM[m[1]] ?? 500) ? CTX_LARGE : CTX_SMALL;
    ctxBaseOf.set(model, base);
  }
  return ((s?.ctx || 0) > base ? CTX_FULL : base) - CTX_ROOM;
}
const ctxPctOf = (s) => Math.min(100, Math.round(((s?.ctx || 0) / ctxLimit(s)) * 100));
const CTX_SOON = 80;   // % — 여기부터 "곧 저절로 압축"

function makeCtxBox(ctx, limit) {
  if (!ctx || ctx <= 0) return null;
  const pct = Math.min(100, Math.round((ctx / limit) * 100));
  const wrap = elem('div', 'ctx-wrap');
  const soon = pct >= CTX_SOON ? T(' · 곧 저절로 압축', ' · compacts itself soon') : '';
  wrap.append(elem('div', '', T(`📐 대화 길이 ${fmtTok(ctx)} / ${fmtTok(limit)} (${pct}%)${soon}`, `📐 Context ${fmtTok(ctx)} / ${fmtTok(limit)} (${pct}%)${soon}`)));
  const bar = elem('div', 'ctx-bar' + (pct >= CTX_SOON ? ' warn' : ''));
  const fill = elem('i');
  fill.style.width = `${pct}%`;
  bar.append(fill);
  wrap.append(bar);
  return wrap;
}

// 📊 대화 길이 게이지 — 끝은 저절로 압축되는 자리
function renderContextMeter(s) {
  const el = $('pCtxMeter');
  if (!el) return;
  if (!s || !s.ctx || s.ctx <= 0) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.replaceChildren();

  const tokens = s.ctx, limit = ctxLimit(s), pct = ctxPctOf(s), soon = pct >= CTX_SOON;
  const head = elem('div', 'ctx-meter-head');
  head.append(elem('span', 'ctx-meter-title', T('🧠 대화 길이', '🧠 Chat length')), elem('span', 'ctx-meter-val', `${fmtTok(tokens)} / ${fmtTok(limit)} (${pct}%)`));

  const track = elem('div', 'ctx-meter-track');
  const fill = elem('div', `ctx-meter-fill ctx-${soon ? 'soon' : 'ok'}`);
  fill.style.width = `${Math.max(4, pct)}%`;
  track.append(fill);
  el.append(head, track);

  if (soon) {
    const row = elem('div', 'ctx-meter-sub');
    const early = elem('button', 'ctx-early', T('/compact 복사', 'Copy /compact'));
    early.type = 'button';
    early.title = T('기다리지 않고 지금 압축하려면 터미널에 붙여넣으세요', 'To compact now instead of waiting, paste it in the terminal');
    early.addEventListener('click', () => {
      navigator.clipboard?.writeText('/compact').then(() => showToast(T('/compact 를 복사했어요', 'Copied /compact'), '📋')).catch(() => {});
    });
    row.append(elem('span', '', T('곧 저절로 압축해요', 'Compacts itself soon')));
    if (!REMOTE) row.append(early);
    el.append(row);
  }
  const p = s.packed;
  if (p) el.append(elem('div', 'ctx-packed', p.auto
    ? T(`📦 ${agoMin(p.at)} 저절로 압축 · ${fmtTok(p.from)} → ${fmtTok(p.to)}`, `📦 Compacted itself ${agoMin(p.at)} · ${fmtTok(p.from)} → ${fmtTok(p.to)}`)
    : T(`📦 ${agoMin(p.at)} 압축 · ${fmtTok(p.from)} → ${fmtTok(p.to)}`, `📦 Compacted ${agoMin(p.at)} · ${fmtTok(p.from)} → ${fmtTok(p.to)}`)));
}

function todayLines(t, s) {
  const lines = [];
  const ctxBox = s ? makeCtxBox(s.ctx, ctxLimit(s)) : null;
  if (ctxBox) lines.push(ctxBox);
  if (!t) {
    lines.push(elem('div', 'dimline', T('오늘 기록이 없어요', 'Nothing recorded today')));
    return lines;
  }
  const saved = t.saved || 0;
  const tools = (t.tools || []).slice(0, 4).map((x) => `${x.n} ${x.c}`).join(' · ');
  lines.push(
    elem('div', '', T(`⏱️ 일한 시간 ${fmtWork(t.work)} · 💬 지시 ${t.prompts}번`, `⏱️ Worked ${fmtWork(t.work)} · 💬 ${t.prompts} prompts`)),
    elem('div', '', T(`🪙 토큰 입력 ${fmtTok(tokIn(t))} (캐시 읽기 ${fmtTok(t.cacheRead)}) · 출력 ${fmtTok(t.out)}`,
      `🪙 Tokens in ${fmtTok(tokIn(t))} (cache read ${fmtTok(t.cacheRead)}) · out ${fmtTok(t.out)}`)),
    elem('div', '', T(`💵 API 환산 약 ${fmtCost(t)}` + (saved >= 0.01 ? ` (캐시로 ${fmtUsd(saved)} 절약)` : ''),
      `💵 Est. API ${fmtCost(t)}` + (saved >= 0.01 ? ` (saved ${fmtUsd(saved)} via cache)` : '')))
  );
  if (tools) lines.push(elem('div', 'dimline', `🔧 ${tools}`));
  return lines;
}

/** 고른 기간에 남긴 커밋을 저장소별로(커밋이 많은 곳부터). */
function commitGroups() {
  const from = new Date(), to = new Date();
  from.setHours(0, 0, 0, 0); to.setHours(24, 0, 0, 0);
  if (reportRange === 'yesterday') { from.setDate(from.getDate() - 1); to.setDate(to.getDate() - 1); }
  if (reportRange === 'week') from.setDate(from.getDate() - 6);
  const by = new Map();
  for (const c of data.commits || []) if (c.at >= from.getTime() && c.at < to.getTime()) by.set(c.repo, [...(by.get(c.repo) || []), c]);
  return [...by].sort((a, b) => b[1].length - a[1].length);
}

function renderReport() {
  const getStat = (s) => (reportRange === 'yesterday' ? s.yesterday : reportRange === 'week' ? (s.week || s.today) : s.today);
  const rows = data.sessions.filter((s) => getStat(s)).sort((a, b) => getStat(b).work - getStat(a).work);
  const sum = (f) => rows.reduce((n, s) => n + f(getStat(s), s), 0);
  const maxWork = Math.max(1, ...rows.map((s) => getStat(s).work));
  const d = new Date();
  const rangeTitle = reportRange === 'yesterday'
    ? T('어제', 'Yesterday')
    : reportRange === 'week'
      ? T('최근 7일', 'Last 7 days')
      : T(`${d.getMonth() + 1}월 ${d.getDate()}일(오늘)`, `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} (Today)`);

  const tabs = elem('div', 'rtabs');
  for (const [id, label] of [['today', T('오늘', 'Today')], ['yesterday', T('어제', 'Yesterday')], ['week', T('최근 7일', 'Last 7 days')]]) {
    const b = elem('button', reportRange === id ? 'on' : '', label);
    b.addEventListener('click', () => { reportRange = id; renderReport(); });
    tabs.append(b);
  }

  const totalCost = fmtCost({ cost: rows.some((s) => getStat(s).cost != null) ? sum((t) => t.cost || 0) : null });
  const totalSaved = sum((t) => t.saved || 0);
  const commits = commitGroups(), commitCount = commits.reduce((n, [, l]) => n + l.length, 0);

  const copyBtn = elem('button', 'btn-copy-md', T('📋 일지 복사', '📋 Copy Markdown'));
  copyBtn.title = T('근무 일지를 마크다운 형식으로 클립보드에 복사합니다', 'Copy work log as Markdown to clipboard');
  copyBtn.addEventListener('click', () => {
    let md = `# 📊 Claude Office ${T('근무 일지', 'Work Log')} (${rangeTitle})\n\n`;
    md += `### ⏱️ ${T('전체 요약', 'Summary')}\n`;
    md += `- **${T('일한 시간', 'Work time')}**: ${fmtWork(sum((t) => t.work))}\n`;
    md += `- **${T('지시', 'Prompts')}**: ${sum((t) => t.prompts)}` + T('번\n', '\n');
    md += `- **${T('토큰 (입력+출력)', 'Tokens (in+out)')}**: ${fmtTok(sum((t) => tokIn(t) + t.out))} (${T('입력', 'in')} ${fmtTok(sum((t) => tokIn(t)))}, ${T('출력', 'out')} ${fmtTok(sum((t) => t.out))})\n`;
    md += `- **${T('API 환산 비용', 'Est. API cost')}**: ${totalCost}` + (totalSaved >= 0.01 ? ` (${T('캐시 절약', 'saved')} ${fmtUsd(totalSaved)})\n` : '\n');
    if (commitCount) md += `\n### 📦 ${T('남긴 커밋', 'Commits')} (${commitCount})\n`;
    for (const [repo, list] of commits) md += `- **${repo}**\n${list.map((c) => `  - ${c.title}\n`).join('')}`;
    md += `\n### 👥 ${T('직원별 근무 내역', 'Employee Details')}\n`;
    for (const s of rows) {
      const t = getStat(s);
      const tools = (t.tools || []).map((x) => `${x.n} (${x.c})`).join(', ');
      md += `- **${displayName(s)}** (${s.model || 'Claude'}): ${fmtWork(t.work)} · ${t.prompts}${T('번 지시', ' prompts')} · ${T('토큰', 'tokens')} ${fmtTok(tokIn(t))}/${fmtTok(t.out)} · ${fmtCost(t)}\n`;
      if (tools) md += `  - ${T('주요 도구', 'Top tools')}: ${tools}\n`;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(md).then(() => {
        copyBtn.textContent = T('✅ 복사 완료!', '✅ Copied!');
        setTimeout(() => { copyBtn.textContent = T('📋 일지 복사', '📋 Copy Markdown'); }, 2000);
      }).catch(() => {});
    }
  });

  const tabRow = elem('div', 'rrow');
  tabRow.append(tabs, copyBtn);

  const head = [
    elem('h2', '', T('📊 근무 일지', '📊 Work log')),
    elem('div', 'dim', T(`${rangeTitle} · 직원 ${rows.length}명 · 인턴 몫 포함`, `${rangeTitle} · ${rows.length} employees · interns included`)),
    tabRow,
  ];

  const tot = elem('div', 'rtot');
  for (const [label, value, sub] of [
    [T('일한 시간', 'Work time'), fmtWork(sum((t) => t.work)), ''],
    [T('지시', 'Prompts'), T(`${sum((t) => t.prompts)}번`, `${sum((t) => t.prompts)}`), ''],
    [T('토큰(입력+출력)', 'Tokens (in+out)'), fmtTok(sum((t) => tokIn(t) + t.out)), ''],
    [T('API 환산 비용', 'Est. API cost'), totalCost, totalSaved >= 0.01 ? T(`캐시 절약 ${fmtUsd(totalSaved)}`, `Saved ${fmtUsd(totalSaved)}`) : ''],
  ]) {
    const box = elem('div', '', label);
    box.append(elem('b', '', value));
    if (sub) box.append(elem('span', 'sub', sub));
    tot.append(box);
  }

  const made = commitCount ? elem('div', 'rmade') : null;
  if (made) {
    made.title = T('이 PC에서 만든 커밋이에요(받아 온 것과 합치기는 빼요)', 'Commits made on this PC (pulled commits and merges are left out)');
    made.append(elem('h3', '', T(`📦 남긴 커밋 ${commitCount}개`, `📦 ${commitCount} ${commitCount === 1 ? 'commit' : 'commits'}`)));
    for (const [repo, list] of commits) {
      made.append(elem('div', 'rrepo', list.length > 1 ? `${repo} · ${list.length}` : repo));
      for (const c of list) {
        const when = new Date(c.at), line = elem('div', 'rcommit');
        const day = `${when.getMonth() + 1}/${when.getDate()}`, time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
        line.append(elem('span', 'dim', reportRange === 'week' ? day : time), elem('span', '', c.title));
        line.title = `${day} ${time}`;
        made.append(line);
      }
    }
  }

  const list = rows.map((s) => {
    const t = getStat(s);
    const row = elem('div', 'rrow rday');
    const h = elem('div', 'rh');
    h.append(elem('span', '', `${s.icon} ${displayName(s)}`), elem('span', '', `${fmtWork(t.work)} · ${fmtCost(t)}`));
    const bar = elem('div', 'bar'), fill = elem('i');
    fill.style.width = `${Math.round((t.work / maxWork) * 100)}%`;
    bar.append(fill);
    const tools = (t.tools || []).slice(0, 3).map((x) => `${x.n} ${x.c}`).join(' · ');
    const ctxPct = s.ctx ? ` · ${T('문맥', 'ctx')} ${ctxPctOf(s)}%` : '';
    row.append(h, bar, elem('div', 'rd', T(`지시 ${t.prompts}번 · 토큰 ${fmtTok(tokIn(t))}/${fmtTok(t.out)}${ctxPct}`,
      `${t.prompts} prompts · tokens ${fmtTok(tokIn(t))}/${fmtTok(t.out)}${ctxPct}`) + (tools ? ' · ' + tools : '')));
    row.title = T('누르면 이 직원 보기', 'Click to view this employee');
    row.addEventListener('click', () => selectSession(s.id));
    return row;
  });

  const emptyMsg = reportRange === 'yesterday'
    ? T('어제 기록된 근무 내역이 없어요.', 'No work recorded yesterday.')
    : reportRange === 'week'
      ? T('최근 7일 동안 기록된 근무 내역이 없어요.', 'No work recorded in the last 7 days.')
      : T('오늘은 아직 일한 직원이 없어요.', 'Nobody has worked today yet.');

  const acBanner = elem('button', 'rank-open-btn', T('🏆 전사 업적 도감 & 명예의 전당 보기', '🏆 View Achievements & Hall of Fame'));
  acBanner.style.width = '100%';
  acBanner.style.padding = '6px 10px';
  acBanner.style.margin = '4px 0 8px';
  acBanner.style.textAlign = 'center';
  acBanner.style.fontSize = '12px';
  acBanner.addEventListener('click', () => openAchieveModal());

  $('pReport').replaceChildren(...head, acBanner, tot, ...(made ? [made] : []), ...(list.length ? list : [elem('div', 'dim', emptyMsg)]),
    elem('p', 'rnote', T('일한 시간: 지시를 받은 뒤 답을 마칠 때까지(승인 대기·명령 실행 포함, 30분 넘게 조용한 틈 제외). 비용은 같은 일을 API로 했을 때의 어림값(2026년 12월 공식 가격)으로, 구독 요금과는 다릅니다. 가격을 모르는 직원(외부 AI 등)은 —로 두고 합계에서 뺍니다.',
      'Work time: from receiving a prompt until the answer finishes (approval waits and running commands included, quiet gaps over 30 min excluded). Cost estimates the same work on the API (official prices, December 2026), not your subscription. Employees without a known price, such as external AI, show — and are left out.')));
}

function renderPanel() {
  const report = selectedId === REPORT_ID;
  btnToday.classList.toggle('on', report);
  $('pReport').hidden = !report;
  $('pMain').hidden = report;
  if (report) {
    panelEl.hidden = false;
    noteFor = null;
    syncDrawers();
    renderReport();
    return;
  }
  const s = selectedId ? data.sessions.find((x) => x.id === selectedId) : null;
  panelEl.hidden = !s;
  syncDrawers();
  if (!s) { noteFor = null; return; }
  const a = actOf(s);
  const note = noteOf(s.id);
  $('pName').textContent = displayName(s);
  // 별명을 붙였으면 원래 세션 이름(/rename 이름·자동 제목)을 아래에 남겨 둔다
  $('pTitle').textContent = note.nick ? T('세션 이름: ', 'Session name: ') + `${s.name}${s.title ? ' · ' + s.title : ''}` : (s.title || '');

  // 세션 클릭 시에는 업적/직급 카드를 표시하지 않고 기존 서랍 내용을 깔끔하게 유지
  const oldRankCard = $('pRankCard');
  if (oldRankCard) oldRankCard.remove();

  // 입력칸은 다른 직원으로 바꿨을 때만 채운다(스냅샷마다 채우면 쓰는 도중 글자가 되돌아간다)
  if (noteFor !== s.id) {
    noteFor = s.id;
    $('pSync').textContent = '';
    nickEl.value = note.nick || '';
    nickEl.placeholder = T(`별명 (비우면 "${s.name}")`, `Nickname (empty = "${s.name}")`);
    memoEl.value = note.memo || '';
  }
  renderLookBar(s);
  // ⚡ 상단 콘솔 점프 버튼 & 📊 컨텍스트 게이지
  const jumpBtnTop = $('pFocusConsoleTop');
  if (jumpBtnTop) {
    jumpBtnTop.hidden = REMOTE || !s.cwd;
    jumpBtnTop.onclick = () => {
      jumpToConsole(s.id, s);
    };
  }
  renderContextMeter(s);
  const st = $('pState');
  const prog = progressOf(s);
  st.textContent = `${s.icon} ${a.label} — ${s.text}` + (prog ? ` · ${prog.text}` : '');
  st.style.color = a.tone;

  let secretEl = $('pSecretAlert');
  if (!secretEl) {
    secretEl = elem('div', 'secret-alert');
    secretEl.id = 'pSecretAlert';
    $('pState').insertAdjacentElement('afterend', secretEl);
  }
  secretEl.hidden = !s.secret;
  if (s.secret) {
    secretEl.innerHTML = T(
      '🛡️ <strong>시크릿 노출 주의:</strong> API 키 또는 인증 토큰 패턴이 감지되었습니다. 키 재발급 및 환경변수(env) 분리를 권장합니다.',
      '🛡️ <strong>Secret Exposure Alert:</strong> API key or token pattern detected. Rotating the key and using environment variables is recommended.'
    );
  }

  // 🛑 긴급 작업 중단 버튼
  let stopBtn = $('pStopBtn');
  if (!stopBtn) {
    stopBtn = elem('button', 'mini btn-stop', T('🛑 작업 중단', '🛑 Stop task'));
    stopBtn.id = 'pStopBtn';
    stopBtn.title = T('현재 실행 중인 명령/작업을 긴급 중단합니다', 'Halt current task in this session');
    stopBtn.addEventListener('click', async () => {
      if (selectedId) {
        stopBtn.disabled = true;
        setPixelContent(stopBtn, T('🛑 신호 전송 중…', '🛑 Sending stop…'));
        await stopSession(selectedId);
        setPixelContent(stopBtn, T('🛑 중단 전송됨', '🛑 Stop Sent'));
        setTimeout(() => {
          if (stopBtn) {
            setPixelContent(stopBtn, T('🛑 작업 중단', '🛑 Stop task'));
            stopBtn.disabled = false;
          }
        }, 2000);
        markQuest('emergency_stop');
      }
    });
    if ($('pPet')) $('pPet').insertAdjacentElement('beforebegin', stopBtn);
  }
  const isBusy = (handsBusy(s) || a.wait) && s.act !== 'away' && s.act !== 'failed';
  if (stopBtn) stopBtn.hidden = !isBusy;

  if ($('pPet')) {
    const isRep = petOn() && resolvePetSession()?.id === s.id;
    const pinnedRep = petOn() && petSessionPref() === s.id;
    $('pPet').textContent = pinnedRep ? T('🪟 대표 직원 중', '🪟 Pinned MiniWidget')
      : isRep ? T('🪟 미니위젯 고정', '🪟 Pin MiniWidget')
      : T('🪟 미니위젯', '🪟 MiniWidget');
    $('pPet').style.borderColor = isRep ? 'var(--accent)' : '';
  }
  renderRemote(s);
  $('pCwd').textContent = s.cwd || s.team;
  $('pOpenDir').hidden = DEMO || !s.cwd;
  if ($('pFocusWin')) $('pFocusWin').hidden = REMOTE || !s.cwd;
  $('pTeam').textContent = teamLabel(s.team);
  $('pEntry').textContent = entryName(s.entry);
  $('pModel').textContent = s.model || '-';
  $('pBranch').textContent = s.branch || '-';
  $('pLast').textContent = lastLine(s);
  $('pPrompt').textContent = s.prompt || T('(없음)', '(none)');
  $('pJob').textContent = jobTime(s);

  let thinkEl = $('pThinking');
  if (!thinkEl) {
    thinkEl = elem('details', 'thinking-accordion');
    thinkEl.id = 'pThinking';
    const sum = elem('summary', '', T('🧠 Claude 생각 엿보기', "🧠 Peek at Claude's Thinking"));
    const body = elem('div', 'thinking-body');
    thinkEl.append(sum, body);
    $('pPrompt').insertAdjacentElement('afterend', thinkEl);
  }
  thinkEl.hidden = !s.thinking;
  if (s.thinking) {
    thinkEl.querySelector('.thinking-body').textContent = s.thinking;
  }

  if ($('pReplyWrap')) {
    const showFallbackReply = $('pRemote').hidden && !!s.reply;
    $('pReplyWrap').hidden = !showFallbackReply;
    if (showFallbackReply) {
      setMd($('pReply'), s.reply, '', s.id);
    }
  }

  let todoCard = $('pWhiteboardCard');
  if (!todoCard) {
    todoCard = elem('div', 'whiteboard-card');
    todoCard.id = 'pWhiteboardCard';
    $('pToday').insertAdjacentElement('beforebegin', todoCard);
  }
  const todos = s.todos || [];
  todoCard.hidden = todos.length === 0;
  if (todos.length > 0) {
    const doneCount = todos.filter((t) => t.status === 'completed').length;
    const head = elem('div', 'whiteboard-head');
    head.append(
      elem('span', '', T('📋 할 일 목록', '📋 To-dos')),
      elem('span', 'dim', `${doneCount}/${todos.length} ` + T('완료', 'done'))
    );
    const ul = elem('ul', 'todo-list');
    for (const t of todos) {
      const isDone = t.status === 'completed', isProg = t.status === 'in_progress';
      const icon = isDone ? '✅' : isProg ? '⏳' : '⬜';
      const cls = isDone ? 'completed' : isProg ? 'in_progress' : 'pending';
      const li = elem('li', `todo-item ${cls}`);
      li.append(elem('span', 'todo-icon', icon), elem('span', 'todo-text', t.content));
      ul.append(li);
    }
    todoCard.replaceChildren(head, ul);
  }

  $('pToday').replaceChildren(...todayLines(s.today, s));
  const interns = s.interns || [];
  $('pInternsWrap').hidden = interns.length === 0;
  $('pInterns').replaceChildren(...interns.map((it) => listItem(it.icon, `${it.name}${it.desc ? ' · ' + it.desc : ''} — ${it.text}`)));
  renderFiles(s);
  renderGiven(s);
  $('pLog').replaceChildren(...(s.recent || []).map((r) => listItem(r.icon, r.text, fmtTime(r.t))));
  $('pId').textContent = T(`세션 ID ${s.id}`, `Session ID ${s.id}`);
}

// ───────────────────────────── 휴대폰 보기(원격) ─────────────────────────────
// PC가 Firebase Realtime Database 의 offices/<u> 에 올린 { v, z, t, iv, ct } 를 실시간 스트림(EventSource)으로 받아
// 이 기기 안에서 해독(WebCrypto AES-GCM) → 압축 풀기(gzip) → 사무실 화면에 그린다. 키는 주소의 # 뒤에만 있다.

let remoteAt = 0;        // PC가 마지막으로 올린 시각(ms) — 1분마다 생존 신호가 온다
let remoteError = '';
let remoteNode = null;   // 데이터베이스에서 받은 현재 값
let remoteKey = null;    // 해독(그리고 휴대폰에서 고친 별명·메모를 PC로 보낼 때 암호화) 키
let remoteEdit = false;  // PC가 휴대폰에서 고치기를 허용했는지(PC가 올린 요약의 edit)

const b64ToBytes = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 휴대폰 보기 상태(상단 요약 맨 앞에 붙는다). */
/** PC 프로그램을 정상적으로 끝냈을 때 남긴 시각(off). 그 뒤로 새로 올라오면(PUT) 사라진다. */
const remoteOffAt = () => (remoteNode && remoteNode.off && remoteNode.off >= (remoteNode.t || 0) ? remoteNode.off : 0);

/** 휴대폰에 보이는 사무실이 지난 모습인지(PC 꺼짐·응답 없음) — 흐리게 그린다. */
const remoteStale = () => !!remoteAt && (!!remoteOffAt() || Date.now() - remoteAt >= 90000);

function remoteLabel() {
  if (remoteError) return `⚠️ ${remoteError}`;
  if (!remoteAt) return T('📡 PC 연결 중…', '📡 Connecting to the PC…');
  const off = remoteOffAt();
  if (off) return T(`💤 PC에서 꺼짐 · ${fmtTime(off)} (${fmtAgo(Date.now() - off)})`, `💤 Off on the PC · ${fmtTime(off)} (${fmtAgo(Date.now() - off)})`);
  const age = Date.now() - remoteAt;
  return age < 90000 ? T('📡 실시간', '📡 Live') : T(`📡 PC 응답 없음 · ${fmtAgo(age)}`, `📡 PC not responding · ${fmtAgo(age)}`);   // 생존 신호가 1분마다라 1분 반 넘게 없으면 끊긴 것
}

// ── 휴대폰에서 별명·메모 고치기(PC가 허용했을 때) ──
// 고친 것을 같은 키로 암호화해 inbox/<u> 에 남기면(추가만 가능한 규칙) PC가 몇 초 안에 가져가 반영하고 다시 올린다.
const bytesToB64 = (b) => btoa(String.fromCharCode(...b));
const NOTES_ON_PC = T('별명·메모는 PC에서 정합니다', 'Nicknames and memos are set on the PC');
const phoneEditTimers = new Map();

function applyRemoteEdit() {
  nickEl.readOnly = memoEl.readOnly = !remoteEdit;
  nickEl.placeholder = remoteEdit ? T('별명 (PC로 보냅니다)', 'Nickname (sent to the PC)') : NOTES_ON_PC;
  memoEl.placeholder = remoteEdit ? T('메모 (쓰면 PC로 보냅니다)', 'Memo (sent to the PC as you type)') : NOTES_ON_PC;
}

function setSync(text) { $('pSync').textContent = text; }

function queuePhoneEdit(id) {
  if (!remoteEdit || !remoteKey) return;
  clearTimeout(phoneEditTimers.get(id));
  setSync(T('✏️ 쓰는 중…', '✏️ Typing…'));
  phoneEditTimers.set(id, setTimeout(() => sendPhoneEdit(id), 1200));   // 다 쓸 때까지 기다렸다가 한 번에
}

async function sendPhoneEdit(id) {
  phoneEditTimers.delete(id);
  const ok = await postInbox({ id, nick: nickEl.value.trim().slice(0, 30), memo: memoEl.value.slice(0, 2000) });
  setSync(ok ? T('📤 PC로 보냈어요 — PC가 켜져 있으면 몇 초 뒤 반영돼요', '📤 Sent to the PC — applied in a few seconds if the PC is on') : lastPostError);
}

/**
 * 휴대폰 → PC: 같은 키로 암호화해 inbox/<u> 에 남긴다(추가만 가능한 규칙 — PC만 읽고 지운다).
 * 보낸 시각 t 와 한 번만 쓰는 무작위 값 n 을 붙인다(PC가 오래된 것·같은 것을 두 번 처리하지 않게). 실패하면 lastPostError 에 이유.
 */
let lastPostError = '';
async function postInbox(msg) {
  try {
    const n = Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify({ ...msg, t: Date.now(), n }));
    const additionalData = new TextEncoder().encode('inbox:' + remoteLink.u);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, remoteKey, plain));
    const res = await fetch(`${remoteLink.db.replace(/\/+$/, '')}/inbox/${encodeURIComponent(remoteLink.u)}.json`,
      { method: 'POST', body: JSON.stringify({ v: 2, iv: bytesToB64(iv), ct: bytesToB64(ct) }) });
    lastPostError = res.ok ? '' : T(`⚠️ 보내지 못했어요(${res.status}) — 잠시 뒤 다시 보내 주세요`, `⚠️ Couldn't send (${res.status}) — try again in a moment`);
    return res.ok;
  } catch {
    lastPostError = T('⚠️ 보내지 못했어요 — 인터넷 연결을 확인해 주세요', "⚠️ Couldn't send — check your internet connection");
    return false;
  }
}

// ── 휴대폰 지시·승인: Claude Code 와 연결했고 🏃 자리 비움일 때 휴대폰에서 ──
// 상태는 PC가 요약과 함께 올린 remote(PC 앱 화면은 {type:"remote"} — 설정의 상태 줄·상단 🏃 표시에만 쓴다):
//   {installed, away, since, s:{세션:{listen, asks:[{id,text,detail,t}], said:{text,t,state}, reply:{text,t}}}, sched:[예약], schedAck:[{id,ok}]}
// 휴대폰은 지시(say)·승인(ok)·거절(no)·자리 비움(away)·예약(sched)·예약 취소(unsched)를 postInbox 로 보낸다.
// 자리 비움은 손으로 켜지 않는다 — PC가 입력 없음·화면 잠금으로 켜고, 휴대폰은 PC를 아무도 안 쓸 때(idle)만 켤 수 있다(화면을 보고 있거나 지시를 보내면 저절로).
// 돌아와 입력하거나 잠금을 풀면 꺼진다.
const remoteOf = (id) => (remoteState?.s?.[id] || (remoteState?.installed ? {} : null));

/**
 * 현재 세션의 유효한 승인/질문 목록 반환.
 * 세션이 이미 질문을 처리하고 다음 단계(생각 중, 작업 중, 대기, 퇴근 등)로 넘어간 경우,
 * 완료된 과거 질문이 화면에 계속 남아있지 않도록 정리한다.
 */
function activeAsksOf(s) {
  if (!s) return [];
  const r = remoteOf(s.id);
  if (!r || !Array.isArray(r.asks) || r.asks.length === 0) return [];
  const waiting = s.act === 'waiting' || s.act === 'asking' || (typeof actOf === 'function' && actOf(s)?.wait);
  return r.asks.filter(ask => {
    if (!waiting) {
      if (Date.now() - (ask.t || 0) > 3000) return false;
    }
    return true;
  });
}
const answered = new Map();      // 휴대폰에서 답한 승인 요청 → 누른 시각(PC에서 사라질 때까지 버튼을 잠근다)
const askSent = new Map();        // 직원 → 승인·답을 보낸 시각(상태가 바뀔 때까지 결재함에 '보냈어요'로 — 터미널로 넘긴 것은 아님)
const askEls = new Map();        // 승인 요청 → 그 칸(다시 그려도 거절 이유 칸에 쓰던 글이 남게)
const rAsksEl = $('rAsks'), sayEl = $('rSay'), rVoiceBtn = $('rVoice');
if (rVoiceBtn && sayEl) setupVoicePrompt(rVoiceBtn, sayEl);
let sayFor = null;               // 지시 칸이 어느 세션 것인지
let remoteNote = null;           // 방금 보낸 것의 안내 {sid, at, text}

let prevAskIds = null;

/** PC 앱 화면: 앱이 원격 상태를 알려 줬다. */
function onRemote(st) {
  if (st?.s) {
    const curAskIds = new Set();
    for (const sid of Object.keys(st.s)) {
      const asks = st.s[sid]?.asks;
      if (asks) for (const a of asks) curAskIds.add(a.id);
    }
    if (prevAskIds !== null) {
      let hasNew = false;
      for (const id of curAskIds) if (!prevAskIds.has(id)) { hasNew = true; break; }
      if (hasNew) playRetroSound('ask');
    }
    prevAskIds = curAskIds;
  }
  remoteState = st || null;
  if (WIDGET_WINDOW) { renderPet(); return; }
  refreshHookButton();
  refreshHud();
  renderPanel();
  refreshSettings();
  renderInbox();
  renderBroadcast();
  if (DEMO && petOn()) renderPet();
}

function remoteStatus() {
  const st = remoteState;
  if (!st) return { text: T('확인 중…', 'Checking…'), tone: 'var(--dim)' };
  if (!st.installed) return { text: T('🔕 Claude Code 연결 안 됨', '🔕 Not connected to Claude Code'), tone: 'var(--dim)' };
  if (!cloud?.enabled) return { text: T('⚠️ 휴대폰 연결이 꺼져 있어 휴대폰에서 보낼 수 없어요', '⚠️ The phone connection is off, so the phone cannot send'), tone: '#ffb347' };
  const n = Object.values(st.s || {}).filter((x) => x.listen).length;
  return { text: T(`📡 지시를 받을 수 있는 세션 ${n}개`, `📡 ${n} sessions can take instructions`)
    + (st.away ? T(` · 🏃 자리 비움 ${fmtTime(st.since)}부터`, ` · 🏃 Away since ${fmtTime(st.since)}`) : ''), tone: '#7dffa0' };
}

let rCancelBtn = null, rWakeBtn = null, rGuideBtn = null;

/**
 * 상세 패널의 지시·승인 칸 — 휴대폰 화면뿐 아니라 PC 본창 상세 패널에서도(Claude Code 와 연결했을 때) 바로 지시를 보내고 승인·거절·질문 선택을 할 수 있다.
 */
function renderRemote(s) {
  const r = remoteOf(s.id) || {};
  const isVirtual = isVirtualSession(s);
  const connected = DEMO || isVirtual || claudeConnected();
  // 메인 창 상세 페이지에서는 지시·승인 창을 상시 노출하여 바로 지시할 수 있게 한다
  $('pRemote').hidden = false;
  $('pHand').hidden = !canHandOff(s.id);
  const h3 = $('pRemote').querySelector('h3');
  if (h3) h3.textContent = REMOTE ? T('📱 휴대폰 지시·승인', '📱 Instruct & approve from the phone') : T('💬 지시 · 승인', '💬 Instruct & approve');

  const away = !!remoteState?.away, idle = !!remoteState?.idle;
  const asks = activeAsksOf(s);
  $('rStatus').textContent = isVirtual
    ? T('✨ 실시간 AI 연동 세션 — 지시를 보내면 AI 에이전트에게 전달됩니다.', '✨ Connected AI session — instructions sent here are delivered to the AI agent.')
    : !REMOTE
    ? (asks.length ? T(`✋ 지금 확인·답변을 기다리는 요청이 ${asks.length}건 있어요.`, `✋ ${asks.length} request(s) waiting for your approval or answer.`)
      : handsBusy(s) ? T('💻 일하는 중 — 보낸 지시는 지금 작업이 끝나는 대로 이어서 전달됩니다.',
        '💻 Working — an instruction will be delivered right after the current work ends.')
      : r.listen ? T('📡 대기 중 — 보내면 바로 이 대화에서 이어서 일합니다.', '📡 Ready — an instruction continues this conversation right away.')
      : T('⏳ 이 세션이 한 번 응답을 마치거나 새로 열리면 연결되어 지시가 전달됩니다.',
        "⏳ Connects after this session's next answer or when reopened; instructions are delivered then."))
    : !away ? (idle ? T('💤 PC를 안 쓰고 있어요 — 지금부터 여기서 지시·승인할 수 있어요.', '💤 Nobody is using the PC — you can instruct and approve here from now on.')
      : T('🖥️ PC를 쓰는 중이에요 — 자리를 뜨면 30초쯤 뒤부터 여기서 지시·승인할 수 있어요.',
        '🖥️ Someone is using the PC — about 30 s after you leave it, you can instruct and approve here.'))
    : handsBusy(s) || asks.length ? T('💻 일하는 중 — 보낸 지시는 이 대화에 이어서(지금 일 중간이나 끝나는 대로) 전합니다.',
      '💻 Working — an instruction joins this conversation (during the current work or right after it).')
    : r.listen ? T('📡 연결됨 — 보내면 바로 이 대화에서 이어서 일합니다.', '📡 Connected — an instruction continues this conversation right away.')
    : T('⏳ 아직 연결 전 — 이 세션이 한 번 더 답을 마치거나 새로 열면 연결돼요. 보낸 지시는 그때 전합니다.',
      "⏳ Not connected yet — it connects after this session's next answer or when it is reopened. Instructions are delivered then.");

  // 🛑 긴급 작업 중단 버튼 (일하는 중일 때 상시 노출)
  let rStopBtn = $('rStopBtn');
  if (!rStopBtn) {
    rStopBtn = elem('button', 'btn-stop-remote', T('🛑 긴급 작업 중단 (작업 즉시 중지)', '🛑 Emergency Stop (Halt task)'));
    rStopBtn.id = 'rStopBtn';
    rStopBtn.title = T('현재 실행 중인 작업을 즉시 중단합니다', 'Halt current task immediately');
    rStopBtn.addEventListener('click', async () => {
      if (selectedId) {
        rStopBtn.disabled = true;
        setPixelContent(rStopBtn, T('🛑 비상정지 신호 전송 중…', '🛑 Sending stop…'));
        await stopSession(selectedId);
        setPixelContent(rStopBtn, T('🛑 비상정지 신호 전송됨', '🛑 Stop Signal Sent'));
        setTimeout(() => {
          if (rStopBtn) {
            setPixelContent(rStopBtn, T('🛑 긴급 작업 중단 (작업 즉시 중지)', '🛑 Emergency Stop (Halt task)'));
            rStopBtn.disabled = false;
          }
        }, 2200);
        markQuest('emergency_stop');
      }
    });
    $('rStatus').insertAdjacentElement('afterend', rStopBtn);
  }
  const isWorking = !isVirtual && (handsBusy(s) || asks.length > 0) && s.act !== 'away';
  rStopBtn.hidden = !isWorking;

  // 승인·질문 요청: 칸은 요청마다 한 번만 만든다
  const keep = new Set(asks.map((a) => a.id));
  for (const [id, el] of askEls) if (!keep.has(id) || el.dataset.sid !== s.id) { el.remove(); askEls.delete(id); }
  for (const a of asks) {
    let el = askEls.get(a.id);
    if (!el) { el = makeAsk(s.id, a); askEls.set(a.id, el); }
    rAsksEl.append(el);
    el.querySelector('.age').textContent = ' · ' + fmtAgo(now() - a.t);
    for (const b of el.querySelectorAll('button')) b.disabled = answered.has(a.id);
  }
  for (const [id, at] of answered) if (Date.now() - at > 120000) answered.delete(id);

  // 지시 보내기: PC 본창에서는 늘 보이고, 휴대폰에서는 자리 비움이거나 PC를 아무도 안 쓸 때 보인다 (외부 AI는 항상 가능)
  refreshSchedBtns();
  $('rSayWrap').hidden = REMOTE && !(away || idle) && !isVirtual;
  if (sayFor !== s.id) { sayFor = s.id; sayEl.value = ''; }
  $('rQuickChips')?.remove();
  if (remoteNote && remoteNote.sid === s.id) {
    const isMatch = r && r.said && (
      (remoteNote.sentText && r.said.text && r.said.text.includes(remoteNote.sentText)) ||
      (r.said.t && r.said.t >= remoteNote.at - 60000)
    );
    if (isMatch && (!isVirtual || r.said.state === 'delivered')) {
      remoteNote = null;   // PC가 처리했다
    } else if (Date.now() - remoteNote.at > 6000) {
      remoteNote = null;   // 6초 경과 시 강제 해제하여 최신 서버 상태 반영
    }
  }
  $('rSaid').textContent = remoteNote && remoteNote.sid === s.id && Date.now() - remoteNote.at < 6000 ? remoteNote.text
    : saidText(r?.said, handsBusy(s) || asks.length > 0, isVirtual);
  if (!rCancelBtn) {
    const rSaidEl = $('rSaid');
    rCancelBtn = elem('button', 'cancel-q', T('취소', 'Cancel'));
    rCancelBtn.title = T('아직 전달되지 않은 대기 중 지시를 취소합니다', 'Cancel the queued instruction');
    rCancelBtn.addEventListener('click', () => { if (selectedId) cancelQueuedSay(selectedId); });
    rWakeBtn = elem('button', 'wake-term', T('🖥️ 터미널로', '🖥️ Terminal'));
    rWakeBtn.title = T('터미널 창으로 이동 후 Ctrl+V로 붙여넣고 Enter를 누르세요 (지시가 복사됨)', 'Focus terminal & press Ctrl+V then Enter (copied)');
    rWakeBtn.addEventListener('click', () => {
      if (selectedId) onWakeTerminal(selectedId);
    });
    rGuideBtn = elem('button', 'guide-link', T('ℹ️ 연결 안내', 'ℹ️ Guide'));
    rGuideBtn.title = T('세션 최초 연결 방법 안내 보기', 'View first-time connection guide');
    rGuideBtn.addEventListener('click', () => {
      if (selectedId) openConnectGuide(selectedId);
    });
    const wrap = elem('span', 'said-wrap');
    rSaidEl.replaceWith(wrap);
    wrap.append(rSaidEl, rCancelBtn, rWakeBtn, rGuideBtn);
  }
  const isQueued = r.said && r.said.state === 'queued';
  rCancelBtn.hidden = !isQueued;
  if (rWakeBtn) rWakeBtn.hidden = isVirtual || !(isQueued && !r.listen);
  if (rGuideBtn) rGuideBtn.hidden = isVirtual || !(isQueued && !r.listen);

  // Claude 의 마지막 답(Stop 훅이 알려 준 것 또는 대화 기록의 마지막 답변 요약 중 더 최신인 것)
  const useStopReply = r.reply && r.reply.text && (!s.reply || (r.reply.t || 0) >= (s.last || 0));
  const replyObj = useStopReply ? r.reply : (s.reply ? { text: s.reply, t: s.last } : r.reply);
  $('rAsk').hidden = !s.ask;
  if ($('rAsk').textContent !== (s.ask || '')) $('rAsk').textContent = s.ask || '';
  renderAnswers($('rAnswers'), s, (text) => sayTo(s.id, text));
  $('rReplyWrap').hidden = !replyObj;
  if (replyObj) {
    $('rReplyHead').textContent = T(`💬 마지막 답 · ${fmtTime(replyObj.t)}`, `💬 Last answer · ${fmtTime(replyObj.t)}`);
    setMd($('rReply'), replyObj.text || '', '', s.id);
  }
}

/** 마지막 지시의 처리 상태. working: 그 세션이 일하는 중(아니면 못 건넨 까닭은 세션이 아직 연결 전이라서). */
function saidText(d, working, isVirtual) {
  if (!d) return '';
  const when = fmtTime(d.t);
  if (isVirtual) {
    return d.state === 'delivered' ? T(`✅ 지시 전달 완료 · ${when}`, `✅ Delivered · ${when}`)
      : T(`⏳ 지시 대기 중 · ${when}`, `⏳ Waiting · ${when}`);
  }
  const connected = DEMO || (typeof claudeConnected === 'function' && claudeConnected());
  return d.state === 'delivered' ? T(`✅ 지시 전달 완료 · ${when}`, `✅ Delivered · ${when}`)
    : d.state === 'queued' ? (!working && connected
      ? T(`⏳ 맡아 둠 · ${when} (그 창에서 한 번 답을 마치면 전달)`, `⏳ Held · ${when} (delivered after the next answer in its window)`)
      : working
      ? T(`⏳ 대기열 등록됨 · ${when} (작업 완료 후 자동 전달)`, `⏳ Queued · ${when} (delivered after current task)`)
      : T(`⏳ 최초 1회 연결 필요 · ${when} — [🖥️ 터미널로] 클릭`, `⏳ First-time connection needed · ${when} — click [🖥️ Terminal]`))
    : T(`⚠️ 전하지 못했어요 · ${when} (PC 작업 중)`, `⚠️ Not delivered · ${when} (PC in use)`);
}

/**
 * 휴대폰 화면을 보고 있는 동안 PC를 아무도 안 쓰면(30초) PC에 자리 비움을 켜 달라고 한다 — 그때부터 승인도 휴대폰으로.
 * 예전 [지금 자리 비움으로] 버튼 대신(1.2.0). PC에 돌아와 움직이면 PC가 끈다. PC가 받아 켤 때까지 20초마다 다시.
 * PC도 그 순간 정말 비어 있는지 다시 본다(RemoteHub.AwayFromPhone) — 요약이 늦게 와도 PC를 쓰는 사람에게 끼어들지 않는다.
 */
let awayAskedAt = 0;
function askAwayWhileWatching() {
  if (!REMOTE || !remoteKey || document.visibilityState !== 'visible') return;
  const st = remoteState;
  if (!st?.installed || st.away || !st.idle || Date.now() - awayAskedAt < 20000) return;
  awayAskedAt = Date.now();
  postInbox({ k: 'away' });
}
if (REMOTE) document.addEventListener('visibilitychange', askAwayWhileWatching);

function makeAsk(sid, a) {
  const isQuestion = a.kind === 'question' || (Array.isArray(a.options) && a.options.length > 0);
  const el = elem('div', 'rask');
  el.dataset.sid = sid;
  const head = elem('div', '');
  head.append(
    elem('span', 'what', (isQuestion ? T('❓ 질문: ', '❓ Question: ') : T('✋ 승인 요청: ', '✋ Approve: ')) + a.text),
    elem('span', 'dim age')
  );
  el.append(head);
  if (a.detail) el.append(elem('div', isQuestion ? 'qtxt' : 'cmd', a.detail));
  if (a.diff) el.append(makeDiffAccordion(a.diff));

  const btns = elem('div', 'btns');
  const why = elem('input', 'field');
  why.type = 'text';
  why.maxLength = 1000;

  if (isQuestion) {
    if (Array.isArray(a.options) && a.options.length > 0) {
      const opts = elem('div', 'opts');
      for (const opt of a.options) {
        const ob = elem('button', 'opt-btn', `👉 ${opt}`);
        ob.addEventListener('click', () => answerAsk(sid, a.id, true, opt, true));
        opts.append(ob);
      }
      el.append(opts);
    }
    why.placeholder = T('직접 답 입력 (선택)', 'Type a custom answer (optional)');
    const sendAns = () => {
      const val = why.value.trim() || (Array.isArray(a.options) && a.options[0]) || '';
      if (val) answerAsk(sid, a.id, true, val, true);
    };
    why.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendAns(); } });
    btns.append(why);
    if (!REMOTE) {
      const term = elem('button', 'mini rbtn', T('🖥️ 터미널에서', '🖥️ In terminal'));
      term.addEventListener('click', () => answerAsk(sid, a.id, null, '', true));
      btns.append(term);
    }
    const ok = elem('button', 'mini rbtn ok', T('💬 답 보내기', '💬 Send answer'));
    ok.addEventListener('click', sendAns);
    btns.append(ok);
    el.append(btns);
    return el;
  }

  why.placeholder = T('대신 할 일 (선택)', 'Do instead (optional)');
  why.title = T('거절할 때 Claude 에게 대신 시킬 일 — 거절한 뒤 지시로 따로 전합니다', 'What Claude should do instead when you deny — sent as a separate instruction after the denial');
  btns.append(why);
  if (!REMOTE) {
    const term = elem('button', 'mini rbtn', T('🖥️ 터미널에서', '🖥️ In terminal'));
    term.addEventListener('click', () => answerAsk(sid, a.id, null, '', false));
    btns.append(term);
  }
  const no = elem('button', 'mini rbtn no', T('거절', 'Deny'));
  const ok = elem('button', 'mini rbtn ok', T('승인', 'Approve'));
  no.addEventListener('click', () => answerAsk(sid, a.id, false, why.value, false));
  ok.addEventListener('click', () => answerAsk(sid, a.id, true, '', false));
  btns.append(no, ok);
  el.append(btns);
  return el;
}

async function answerAsk(sid, id, allow, why, isQuestion = false) {
  if (!REMOTE) {
    answerPetAsk(sid, id, allow, why, isQuestion);
    return;
  }
  if (!remoteKey) return;
  answered.set(id, Date.now());
  renderPanel();
  renderInbox();
  const text = (why || '').trim().slice(0, 1000);
  const ok = await postInbox({ k: allow ? 'ok' : 'no', sid, req: id, text: allow && !isQuestion ? '' : text });
  const doneMsg = allow
    ? (isQuestion && text ? T(`💬 "${text.slice(0, 22)}" 답을 보냈어요`, `💬 Answered "${text.slice(0, 22)}"`) : T('👍 승인을 보냈어요', '👍 Approval sent'))
    : T('🚫 거절을 보냈어요', '🚫 Denial sent');
  remoteNote = { sid, at: Date.now(), text: ok ? doneMsg : lastPostError };
  if (ok) askSent.set(sid, Date.now()); else answered.delete(id);
  renderPanel();
  renderInbox();
}

/** 지금 이 화면에서 지시를 보낼 수 있나: PC 는 언제나, 휴대폰은 자리 비움이거나 PC 를 아무도 안 쓸 때(외부 AI 는 언제나). */
const canSay = (s) => !REMOTE || !!remoteState?.away || !!remoteState?.idle || isVirtualSession(s);

/** 상세 창의 지시 칸 보내기. */
async function sendSay() {
  const sid = selectedId, text = sayEl.value.trim();
  if (!sid || !text) return;
  if (!REMOTE) sayEl.value = '';
  $('rSend').disabled = REMOTE;
  const ok = await sayTo(sid, text);
  $('rSend').disabled = false;
  if (ok && REMOTE && sayEl.value.trim() === text) sayEl.value = '';   // 못 보냈으면 쓴 글을 남긴다
}

// 한 번 눌러 답하기: 직원의 물음(s.ask)에 바로 할 수 있는 답(s.answers)을 단추로. 적힌 말이 그대로 전해진다.
const answeredDone = new Map();   // 세션 → { done: 답한 물음, text: 보낸 말 } — 보낸 뒤 다시 일하기 시작할 때까지 단추를 감춘다
const isAnswered = (s) => {
  const a = answeredDone.get(s.id), said = remoteOf(s.id)?.said;
  return a?.done === s.done && !(said && said.text === a.text && said.state !== 'queued' && said.state !== 'delivered');   // 못 전했으면 다시 보인다
};

/** el 에 답 단추를 그린다. 물음이 그대로면 다시 만들지 않는다. */
function renderAnswers(el, s, tell) {
  const list = s?.ask && s.answers && canSay(s) && !isAnswered(s) ? s.answers : [];
  const sig = list.length ? JSON.stringify([s.id, s.done, s.ask, list]) : '';
  el.hidden = !list.length;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  const { id, done, ask } = s || {};
  el.replaceChildren(...list.map((text) => {
    const b = elem('button', 'ans-btn', text);
    b.type = 'button';
    b.title = T('누르면 이 말을 그대로 보내요', 'Sends exactly these words');
    b.addEventListener('click', async () => {
      const cur = data.sessions.find((x) => x.id === id);
      if (!cur || cur.done !== done || cur.ask !== ask) { showToast(T('그새 물음이 바뀌어 보내지 않았어요', 'The question changed, so nothing was sent')); return; }
      if (isAnswered(cur)) return;
      answeredDone.set(id, { done, text });
      el.hidden = true;
      if (!await tell(text)) answeredDone.delete(id);   // 못 보냈으면 다시 누를 수 있게
      const now = data.sessions.find((x) => x.id === id);
      if (now && el.dataset.sig === sig) renderAnswers(el, now, tell);
    });
    return b;
  }));
}

/** 직원에게 지시를 보낸다(상세 창·대화방·결재함·자주 쓰는 지시가 모두 이 길로). 보냈으면 true. 안내 글은 remoteNote 에. */
async function sayTo(sid, text, handoff = false) {
  if (text.startsWith('/')) {
    wakeTerminal(sid, text);
    remoteNote = { sid, at: Date.now(), text: T(`📋 슬래시 명령(${text})은 터미널 전용입니다! 터미널로 이동됨 (Ctrl+V 후 Enter)`, `📋 Slash command (${text}) is terminal-only! Switched to terminal (Ctrl+V then Enter)`) };
    renderPanel();
    return true;
  }
  if (!REMOTE) {
    if (DEMO) {
      if (!remoteState) remoteState = { installed: true, away: false, s: {} };
      if (!remoteState.s) remoteState.s = {};
      const cur = remoteState.s[sid] || { listen: true };
      const s = data.sessions.find((x) => x.id === sid);
      const busy = s ? handsBusy(s) : false;
      const isQueued = busy || !cur.listen;
      cur.said = { text: text.slice(0, 1000), t: Date.now(), state: isQueued ? 'queued' : 'delivered' };
      remoteState.s[sid] = cur;
      if (s && !busy && cur.listen) s.prompt = text.slice(0, 200);
      remoteNote = {
        sid,
        at: Date.now(),
        text: busy
          ? T('⏳ 작업이 끝나는 대로 전달하도록 대기열에 넣었어요', '⏳ Queued for delivery when current work ends')
          : (!cur.listen
            ? T('⏳ 최초 1회 연결 필요 — [🖥️ 터미널로] 클릭', '⏳ First connection needed — click [🖥️ Terminal]')
            : T(`✅ "${text.slice(0, 28)}" 지시를 전했어요`, `✅ Sent "${text.slice(0, 28)}"`))
      };
      renderPanel();
      if (petOn()) renderPet();
      if (!cur.listen && !store.get('skipConnectGuide', false)) {
        openConnectGuide(sid);
      }
      return true;
    }
    send({ cmd: 'pet-say', sid, text: text.slice(0, handoff ? HANDOFF_MAX : 1000), handoff });
    playRetroSound('send');
    const s = data.sessions.find((x) => x.id === sid);
    const isVirtualAi = isVirtualSession(s);
    if (isVirtualAi) {
      if (s) {
        s.text = text.slice(0, 100);
        s.lastSay = { text, t: Date.now() };
      }
      if (remoteState && remoteState.s) {
        remoteState.s[sid] = {
          said: { text: text.slice(0, 1000), t: Date.now(), state: 'delivered' }
        };
      }
      remoteNote = {
        sid,
        at: Date.now(),
        text: T(`✅ "${text.slice(0, 24)}" 지시를 전달했어요! (AI 도구/응답 시 처리)`, `✅ Sent "${text.slice(0, 24)}" (handled on next tool call)`)
      };
      renderPanel();
      if (petOn()) renderPet();
      return true;
    }
    const r = remoteOf(sid);
    const listening = r && r.listen;
    const connected = DEMO || claudeConnected();
    remoteNote = {
      sid,
      at: Date.now(),
      text: listening
        ? T('🚀 지시를 보냈어요…', '🚀 Instruction sent…')
        : (connected
          ? (s && handsBusy(s) ? T('⏳ 지시 등록 완료 (작업 완료 후 자동 전달)', '⏳ Queued (delivered after current task)')
            : T('⏳ 맡아 뒀어요 (그 창에서 한 번 답을 마치면 전달)', '⏳ Held (delivered after the next answer in its window)'))
          : T('🔕 Claude Code 연결 필요 (⚙️ 설정 확인)', '🔕 Connect Claude Code in Settings'))
    };
    renderPanel();
    if (petOn()) renderPet();
    if (!connected && !store.get('skipConnectGuide', false)) {
      openConnectGuide(sid);
    }
    return true;
  }
  if (!remoteKey) return false;
  const ok = await postInbox({ k: 'say', sid, text: text.slice(0, 1000) });
  const s = data.sessions.find((x) => x.id === sid);
  const isVirtualAi = isVirtualSession(s);
  if (ok && isVirtualAi) {
    if (s) {
      s.text = text.slice(0, 100);
      s.lastSay = { text, t: Date.now() };
    }
    if (remoteState && remoteState.s) {
      if (!remoteState.s[sid]) remoteState.s[sid] = {};
      remoteState.s[sid].said = { text: text.slice(0, 1000), t: Date.now(), state: 'queued' };
    }
    remoteNote = {
      sid,
      at: Date.now(),
      sentText: text.trim().slice(0, 50),
      text: T(`📤 "${text.slice(0, 24)}" 전송 완료 (PC 처리 중…)`, `📤 Sent "${text.slice(0, 24)}" (delivering to PC…)`)
    };
  } else {
    remoteNote = {
      sid,
      at: Date.now(),
      sentText: text.trim().slice(0, 50),
      text: ok ? T('📤 보냈어요 — PC가 받는 중…', '📤 Sent — waiting for the PC…') : lastPostError
    };
  }
  renderPanel();
  return ok;
}
$('rSend').addEventListener('click', sendSay);
sayEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!REMOTE && !e.shiftKey))) {
    e.preventDefault();
    sendSay();
  }
});

// ───────────────────────────── ⭐ 자주 쓰는 지시 ─────────────────────────
// 늘 보이는 버튼 줄은 자리를 많이 차지해 뺐던 적이 있다(1.4.8) — 버튼 하나를 눌렀을 때만 목록을 띄운다.
const quickMenuEl = $('quickMenu');
let quickFor = null;   // {btn, input, pick(글)} 목록을 연 곳

function closeQuick() { quickMenuEl.hidden = true; quickFor = null; }

function toggleQuick(btn, input, pick, sched = '', fill = false) {
  if (quickFor?.btn === btn) { closeQuick(); return; }
  quickFor = { btn, input, pick, sched: !!sched, sid: sched, fill };   // fill: 보내지 않고 칸에 넣기만
  quickMenuEl.hidden = false;
  renderQuick();
}

function renderQuick() {
  if (quickFor.sched) renderSched(); else renderQuickList();
  placeQuick();
}
function placeQuick() {
  // 버튼 위쪽에, 자리가 모자라면 아래쪽에
  const b = quickFor.btn.getBoundingClientRect(), w = quickMenuEl.offsetWidth, h = quickMenuEl.offsetHeight;
  quickMenuEl.style.left = clamp(quickFor.fill ? b.left : b.right - w, 8, Math.max(8, innerWidth - w - 8)) + 'px';
  quickMenuEl.style.top = clamp(b.top - h - 6 >= 8 ? b.top - h - 6 : b.bottom + 6, 8, Math.max(8, innerHeight - h - 8)) + 'px';
}

function renderQuickList() {
  const { input, pick, fill } = quickFor, list = quickList();
  const rows = list.map((text) => {
    const row = elem('div', 'qm-row');
    const go = elem('button', 'qm-go', text);
    go.title = fill ? T('누르면 칸에 넣습니다', 'Click to fill it in') : T('누르면 바로 보냅니다', 'Click to send right away');
    go.addEventListener('click', () => { closeQuick(); pick(text); });
    row.append(go);
    if (!REMOTE) {
      const del = elem('button', 'qm-del', '✕');
      del.title = T('목록에서 지우기', 'Remove from the list');
      del.addEventListener('click', (e) => { e.stopPropagation(); saveQuick(quickList().filter((x) => x !== text)); renderQuick(); });
      row.append(del);
    }
    return row;
  });
  if (!rows.length) rows.push(elem('div', 'qm-hint', T('저장한 지시가 없어요', 'No saved instructions')));
  const habits = habitList().map((text) => {
    const row = elem('div', 'qm-row'), go = elem('button', 'qm-go', text);
    go.title = T('누르면 칸에 넣습니다', 'Click to fill it in');
    go.addEventListener('click', () => {   // 고른 적 없는 말이라 바로 보내지 않는다
      closeQuick();
      input.value = text.slice(0, input.maxLength > 0 ? input.maxLength : undefined);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    row.append(go);
    if (!REMOTE) {
      const keep = elem('button', 'qm-del qm-keep', '＋'), del = elem('button', 'qm-del', '✕');
      keep.title = T('자주 쓰는 지시에 저장(누르면 바로 보내기)', 'Save it (then one click sends it)');
      keep.hidden = list.length >= QUICK_MAX;
      keep.addEventListener('click', (e) => { e.stopPropagation(); saveQuick([...quickList(), text]); renderQuick(); });
      del.title = T('다시 보여 주지 않기', "Don't show this again");
      del.addEventListener('click', (e) => { e.stopPropagation(); hideHabit(text); renderQuick(); });
      row.append(keep, del);
    }
    return row;
  });
  if (!REMOTE) {
    const cur = input.value.trim().slice(0, QUICK_LEN);
    if (list.length >= QUICK_MAX) rows.push(elem('div', 'qm-hint', T(`${QUICK_MAX}개까지 저장할 수 있어요`, `You can save up to ${QUICK_MAX}`)));
    else if (cur && !list.includes(cur)) {
      const add = elem('button', 'qm-add', T('＋ 지금 쓴 글을 목록에 저장', '＋ Save what you typed'));
      add.addEventListener('click', (e) => { e.stopPropagation(); saveQuick([...quickList(), cur]); renderQuick(); });
      rows.push(add);
    } else rows.push(elem('div', 'qm-hint', T('글을 쓴 뒤 ⭐를 누르면 저장할 수 있어요', 'Type something, then press ⭐ to save it')));
  }
  quickMenuEl.replaceChildren(elem('div', 'qm-title', fill ? T('자주 쓰는 지시 — 누르면 칸에 넣어요', 'Saved instructions — click to fill in') : T('자주 쓰는 지시 — 누르면 바로 보내요', 'Saved instructions — click to send')), ...rows,
    ...(habits.length ? [elem('div', 'qm-title qm-sub', T('요즘 자주 친 말 — 누르면 칸에 넣어요', 'You often type — click to fill in')), ...habits] : []));
}

// ⏰ 예약 지시: 목록은 PC 앱(schedule.json)이 갖고 있고 때가 되면 앱이 보낸다. 화면(PC·휴대폰)은 넣고 빼기만 한다.
let schedule = [];   // [{id, sid, text, at, fail?, pending?}] pending: 휴대폰이 보냈고 PC 가 아직 안 받은 것
const SCHED_MAX = 20;
const schedOf = (sid) => schedule.filter((x) => x.sid === sid);

function onSchedule(items) {
  schedule = Array.isArray(items) ? items : [];
  refreshSchedBtns();
  if (quickFor?.sched) refreshQuick();
}

// 휴대폰: PC 가 올린 목록(remoteState.sched)에, 방금 이 휴대폰에서 넣고 뺀 것을 겹쳐 보여 준다.
const schedSent = new Map();      // 보낸 예약 번호 → {…예약, sent}. PC 가 받았다고 하면(schedAck) 지운다
const schedDropped = new Map();   // 취소한 번호 → 누른 시각. PC 목록에서 빠질 때까지 감춘다(1분이 지나도 있으면 취소가 안 된 것이라 다시 보인다)
const canPhoneSched = () => Array.isArray(remoteState?.sched);   // 1.9.63 전의 PC 앱은 모른다

function syncPhoneSched() {
  if (!REMOTE) return;
  const list = canPhoneSched() ? remoteState.sched : [], old = new Map(schedule.map((x) => [x.id, x]));
  for (const a of remoteState?.schedAck || []) {
    if (a.ok) schedSent.delete(a.id);
    else if (schedSent.has(a.id)) schedSent.get(a.id).fail = 'refused';
  }
  for (const x of list) schedSent.delete(x.id);
  for (const [id, at] of schedDropped) if (Date.now() - at > 60000) schedDropped.delete(id);
  for (const x of schedSent.values()) if (!x.fail && Date.now() - x.sent > 60000) x.fail = 'lost';
  const next = [...list, ...schedSent.values()].filter((x) => !schedDropped.has(x.id))
    .map(({ id, sid, text, at, fail, sent }) => ({ id, sid, text, at, fail: fail || undefined, pending: !fail && !!sent }));
  if (JSON.stringify(next) === JSON.stringify(schedule)) return;   // 요약은 몇 초마다 오므로 바뀐 때만 다시 그린다
  if (next.some((x) => x.fail && old.has(x.id) && !old.get(x.id).fail)) showToast(T('예약한 지시를 못 보냈어요 — ⏰를 눌러 확인해 주세요', 'A scheduled instruction was not sent — tap ⏰ to check'), '⏰', 6000);
  onSchedule(next);
}

/** 예약을 뺀다. */
function dropSched(id) {
  document.activeElement?.blur?.();   // 시각 칸을 고치던 중이어도 목록을 바로 다시 그리게(refreshQuick)
  if (DEMO) { onSchedule(schedule.filter((x) => x.id !== id)); return; }
  if (!REMOTE) { send({ cmd: 'sched-del', id }); return; }
  schedSent.delete(id);
  schedDropped.set(id, Date.now());
  syncPhoneSched();
  postInbox({ k: 'unsched', req: id }).then((ok) => {
    if (ok) return;
    schedDropped.delete(id);
    syncPhoneSched();
    showToast(lastPostError, '⏰', 4000);
  });
}

function refreshSchedBtns() {
  for (const [el, sid] of [[$('rSched'), selectedId], [$('chatSched'), chatFor]]) {
    const list = schedOf(sid), bad = list.some((x) => x.fail);
    el.hidden = REMOTE && !canPhoneSched();
    const label = list.length ? `⏰${list.length}` : '⏰';
    if (el.textContent !== label) el.textContent = label;
    el.classList.toggle('bad', bad);
    el.title = bad ? T('못 보낸 예약이 있어요', 'A scheduled instruction was not sent') : T('정한 시각에 보내기', 'Send at a set time');
  }
}

/** 몇 시 몇 분이 다음에 오는 때(오늘 지났으면 내일). */
function nextAt(h, m) {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  if (d <= Date.now()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
function whenText(at) {
  const d = new Date(at), today = new Date();
  const time = d.toLocaleTimeString(LANG === 'en' ? 'en-US' : 'ko-KR', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return time;
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return T(`내일 ${time}`, `Tomorrow ${time}`);
  return `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

function addSched(at) {
  const { input, sid } = quickFor, text = input.value.trim().slice(0, 1000);
  if (!text) return;
  if (!DEMO && !REMOTE && !isVirtualSession(data.sessions.find((x) => x.id === sid)) && !claudeConnected()) { closeQuick(); openConnectGuide(sid); return; }
  if (REMOTE && schedule.length >= SCHED_MAX) { showToast(T(`예약은 모두 ${SCHED_MAX}개까지 걸 수 있어요`, `You can schedule up to ${SCHED_MAX} in total`), '⏰', 4000); return; }
  if (DEMO) schedule.push({ id: 'd' + Date.now(), sid, text, at });
  else if (REMOTE) {
    const id = 'p' + Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => x.toString(16).padStart(2, '0')).join('');
    schedSent.set(id, { id, sid, text, at: Math.round(at), sent: Date.now() });
    syncPhoneSched();
    postInbox({ k: 'sched', sid, req: id, text, at: Math.round(at) }).then((ok) => {
      if (ok || !schedSent.has(id)) return;
      schedSent.get(id).fail = 'lost';   // 쓴 글은 목록에 남아 눌러서 다시 가져올 수 있다
      syncPhoneSched();
    });
  } else send({ cmd: 'sched-add', sid, text, at: Math.round(at) });
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  closeQuick();
  showToast(REMOTE ? T(`${whenText(at)} 예약을 PC에 보냈어요`, `Sent to the PC: ${whenText(at)}`) : T(`${whenText(at)}에 보내도록 예약했어요`, `Scheduled for ${whenText(at)}`), '⏰', 3500);
  if (DEMO) onSchedule(schedule);
}

function renderSched() {
  const { input, sid } = quickFor, rows = [], cur = input.value.trim();
  if (cur.startsWith('/')) rows.push(elem('div', 'qm-hint', T('슬래시 명령(/)은 터미널에서만 돼서 예약할 수 없어요', 'Slash commands only work in the terminal, so they can\'t be scheduled')));
  else if (cur) {
    const picks = elem('div', 'qm-times');
    const pick = (label, at) => {
      const b = elem('button', 'qm-time', label);
      b.title = whenText(at());
      b.addEventListener('click', () => addSched(at()));
      picks.append(b);
    };
    pick(T('30분 뒤', 'In 30 min'), () => Date.now() + 30 * 60000);
    pick(T('1시간 뒤', 'In 1 hour'), () => Date.now() + 60 * 60000);
    pick(T('3시간 뒤', 'In 3 hours'), () => Date.now() + 180 * 60000);
    pick(T('아침 9시', '9 AM'), () => nextAt(9, 0));
    const own = elem('div', 'qm-own'), time = elem('input', 'field'), ok = elem('button', 'qm-time', T('이 시각에', 'At this time'));
    time.type = 'time';
    time.value = quickFor.time || '';
    time.setAttribute('aria-label', T('보낼 시각', 'Time to send'));
    time.addEventListener('input', () => { quickFor.time = time.value; });
    const go = () => { if (time.value) { const [h, m] = time.value.split(':').map(Number); addSched(nextAt(h, m)); } else time.focus(); };
    time.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    ok.addEventListener('click', go);
    own.append(time, ok);
    rows.push(picks, own);
  } else rows.push(elem('div', 'qm-hint', T('보낼 글을 먼저 쓴 뒤 ⏰를 누르세요', 'Type an instruction first, then press ⏰')));
  const why = { late: T('PC나 앱이 꺼져 있었어요', 'the PC or app was off'), gone: T('세션이 닫혀 있었어요', 'the session was closed'), off: T('Claude Code 연결이 꺼져 있었어요', 'Claude Code was not connected'),
    lost: T('PC가 아직 안 받았어요', 'the PC has not received it'), refused: T('PC를 쓰는 중이거나 예약이 꽉 찼어요', 'the PC is in use or the schedule is full') };
  // 닫혀서 사무실에 없는 세션의 예약은 볼 자리가 없으므로 누구의 목록에서든 함께 보여 준다(눌러서 이 직원에게 대신 시킬 수 있다)
  const orphans = schedule.filter((x) => x.sid !== sid && !data.sessions.some((s) => s.id === x.sid));
  for (const x of [...schedOf(sid), ...orphans]) {
    if (x === orphans[0]) rows.push(elem('div', 'qm-hint', T('사무실에 없는 직원의 예약', 'For employees no longer in the office')));
    const row = elem('div', 'qm-row'), go = elem('button', 'qm-go');
    go.append(elem('b', x.fail ? 'bad' : '', x.fail ? T(`못 보냄 · ${why[x.fail] || ''}`, `Not sent · ${why[x.fail] || ''}`) : (x.pending ? T('보내는 중 · ', 'Sending · ') : '') + whenText(x.at)), elem('span', '', ' ' + x.text));
    go.title = T('누르면 예약을 빼고 입력칸으로 가져와요', 'Click to take it off the schedule and edit it');
    const drop = () => dropSched(x.id);
    go.addEventListener('click', () => {
      if (input.value.trim()) { showToast(T('입력칸을 먼저 비워 주세요', 'Clear the input box first'), '⏰', 3000); return; }
      closeQuick();
      drop();
      input.value = x.text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    const del = elem('button', 'qm-del', '✕');
    del.title = T('예약 취소', 'Cancel');
    del.addEventListener('click', (e) => { e.stopPropagation(); drop(); });
    row.append(go, del);
    rows.push(row);
  }
  rows.push(elem('div', 'qm-hint', T('PC와 Claude Office가 켜져 있어야 보내요. 10분 넘게 늦으면 보내지 않고 알려 드려요.', 'The PC and Claude Office must be on. If it is more than 10 minutes late, it is not sent and you are told.')));
  quickMenuEl.replaceChildren(elem('div', 'qm-title', T('예약 — 정한 시각에 보내요', 'Schedule — send at a set time')), ...rows);
}
document.addEventListener('pointerdown', (e) => { if (quickFor && !quickMenuEl.contains(e.target) && !quickFor.btn.contains(e.target)) closeQuick(); }, true);
/** 연 버튼이 화면에서 사라졌으면 닫고, 아니면 자리를 다시 잡는다(휴대폰은 ⭐를 누르면 자판이 내려가며 화면 크기가 바뀐다). */
function refreshQuick() {
  if (!quickFor) return;
  if (!quickFor.btn.isConnected || !quickFor.btn.offsetParent) closeQuick();
  else if (document.activeElement?.type === 'time' && quickMenuEl.contains(document.activeElement)) placeQuick();   // 시각을 고르는 중이면 그 칸을 없애지 않는다
  else renderQuick();
}
addEventListener('resize', refreshQuick);
$('rQuick').addEventListener('click', () => { if (selectedId) { const sid = selectedId; toggleQuick($('rQuick'), sayEl, (text) => sayTo(sid, text)); } });
$('rSched').addEventListener('click', () => { if (selectedId) toggleQuick($('rSched'), sayEl, null, selectedId); });
$('chatSched').addEventListener('click', () => { if (chatFor) toggleQuick($('chatSched'), chatInputEl, null, chatFor); });
$('chatQuick').addEventListener('click', () => { if (chatFor) { const sid = chatFor; toggleQuick($('chatQuick'), chatInputEl, (text) => sayTo(sid, text).then(onChatSnapshot)); } });

// ───────────────────────────── 💬 대화방 ─────────────────────────
// PC 앱이 기록 파일에서 읽어 준 지난 지시·답변({type:"chat"})을 메신저처럼 보여 주고 그 자리에서 지시한다.
// 휴대폰에는 대화 전체를 올리지 않으므로 마지막 지시와 답변만 보인다.
const chatModalEl = $('chatModal'), chatListEl = $('chatList'), chatInputEl = $('chatInput'), chatSearchEl = $('chatSearch');
let chatFor = null, chatItems = null, chatCut = false, chatSig = '', chatDrawn = '', chatTimer = 0;
const chatAskEls = new Map();

function openChat(sid) {
  if (selectedId !== sid) selectSession(sid);
  if (!data.sessions.some((s) => s.id === sid)) return;
  if (chatFor !== sid) chatInputEl.value = '';
  chatFor = sid;
  chatItems = null; chatCut = false; chatSig = chatDrawn = '';
  chatSearchEl.value = '';
  chatListEl.replaceChildren();
  chatModalEl.hidden = false;
  onChatSnapshot();
  if (!REMOTE) chatInputEl.focus();   // 휴대폰은 열자마자 자판이 올라오지 않게
}
function closeChat() { chatModalEl.hidden = true; chatFor = null; closeQuick(); }

/** 상태가 바뀔 때마다: 대화가 이어졌으면 앱에 다시 달라고 한다(1.5초에 한 번까지). */
function onChatSnapshot() {
  if (chatModalEl.hidden) return;
  const s = data.sessions.find((x) => x.id === chatFor);
  if (!s || selectedId !== chatFor) { closeChat(); return; }
  const sig = [s.last, s.done, s.prompt].join('|');
  if (sig !== chatSig && !chatTimer) {
    chatSig = sig;
    if (host && !DEMO && !REMOTE) {
      send({ cmd: 'chat', id: s.id });
      chatTimer = setTimeout(() => { chatTimer = 0; onChatSnapshot(); }, 1500);
    }
  }
  renderChat(s);
}

function onChat(m) {
  if (chatModalEl.hidden || m.id !== chatFor) return;
  chatItems = m.items || null;
  chatCut = !!m.cut;
  const s = data.sessions.find((x) => x.id === chatFor);
  if (s) renderChat(s);
}

function chatRows(s) {
  if (chatItems?.length) return chatItems;
  return [...(s.prompt ? [{ who: 'me', text: s.prompt }] : []), ...(s.reply ? [{ who: 'ai', t: s.last, text: s.reply }] : [])];
}

/** 찾는 말을 <mark> 로 감싼다(글자는 모두 textContent 로만 넣는다). */
function markText(el, text, q) {
  const low = text.toLowerCase();
  let i = 0;
  for (let j; q && (j = low.indexOf(q, i)) >= 0; i = j + q.length) el.append(text.slice(i, j), elem('mark', '', text.slice(j, j + q.length)));
  el.append(text.slice(i));
}

function bubble(r, q, cls = '') {   // 적힌 파일·주소는 renderChat 이 한꺼번에 잇는다(linkRefs)
  const el = elem('div', `cm ${r.who === 'ai' ? 'ai' : 'me'}${cls}`), body = elem('div', 'cm-body');
  if (r.who === 'ai') setMd(body, r.text, q);
  else markText(body, r.text, q);
  el.append(body, elem('span', 'cm-t', (r.who === 'phone' ? '📱 ' : '') + (r.t ? fmtTime(r.t).slice(0, 5) : '')));
  return el;
}

function renderChat(s) {
  const a = actOf(s), q = chatSearchEl.value.trim().toLowerCase();
  $('chatName').textContent = displayName(s);
  $('chatState').textContent = `${sessionStatus(s).label} · ${s.text}`;
  const all = chatRows(s);
  const rows = q ? all.filter((r) => r.who !== 'work' && r.text.toLowerCase().includes(q)) : all;
  $('chatFound').textContent = q ? T(`${rows.length}개`, `${rows.length} found`) : '';
  const said = remoteOf(s.id)?.said;
  const queued = !q && said?.state === 'queued' ? said : null;

  // 같은 내용이면 다시 그리지 않는다(읽거나 글을 고르던 자리가 튀지 않게)
  const drawn = [all.length, all[all.length - 1]?.text, all[all.length - 1]?.t, chatCut, q, queued?.t].join('|');
  if (drawn !== chatDrawn) {
    const first = !chatDrawn || !chatListEl.childElementCount;
    const atEnd = first || q || chatListEl.scrollHeight - chatListEl.scrollTop - chatListEl.clientHeight < 60;
    chatDrawn = drawn;
    const els = [];
    if (!q && !chatItems?.length) els.push(elem('div', 'cm-note', REMOTE ? T('휴대폰에서는 마지막 지시와 답변만 보여요', 'The phone shows only the last prompt and answer')
      : T('마지막 지시와 답변', 'Last prompt and answer')));
    else if (!q && chatCut) els.push(elem('div', 'cm-note', T('여기보다 앞의 대화는 줄였어요', 'Earlier messages are not shown')));
    let day = '';
    for (const r of rows) {
      const d = r.t ? new Date(r.t).toLocaleDateString(LANG === 'en' ? 'en-US' : 'ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }) : day;
      if (d !== day) { day = d; els.push(elem('div', 'cm-day', d)); }
      if (r.who === 'work') { els.push(elem('div', 'cm-note', T(`🔧 도구 ${r.text}번 사용`, `🔧 Used ${r.text} tools`))); continue; }
      if (r.who === 'note') { els.push(elem('div', 'cm-note', r.text)); continue; }
      els.push(bubble(r, q));
    }
    if (q && !rows.length) els.push(elem('div', 'cm-note', T('찾는 말이 없어요', 'Nothing found')));
    if (queued) {
      const el = elem('div', 'cm me queued');
      el.append(elem('div', 'cm-body', queued.text || ''), elem('span', 'cm-t', T('⏳ 전달 대기', '⏳ Queued')));
      els.push(el);
    }
    chatListEl.replaceChildren(...els);
    linkRefs(chatListEl, s.id);
    if (atEnd) chatListEl.scrollTop = chatListEl.scrollHeight;
  }

  // 승인·질문은 대화방에서도 바로 답한다
  const asks = activeAsksOf(s), keep = new Set(asks.map((x) => x.id));
  for (const [id, el] of chatAskEls) if (!keep.has(id) || el.dataset.sid !== s.id) { el.remove(); chatAskEls.delete(id); }
  for (const x of asks) {
    let el = chatAskEls.get(x.id);
    if (!el) { el = makeAsk(s.id, x); chatAskEls.set(x.id, el); $('chatAsks').append(el); }
    for (const b of el.querySelectorAll('button')) b.disabled = answered.has(x.id);
  }
  $('chatBusy').hidden = !a.busy;
  $('chatBusy').textContent = `${s.icon} ${s.text}…`;
  $('chatSay').hidden = $('rSayWrap').hidden;
  renderAnswers($('chatAnswers'), s, (text) => sayTo(s.id, text));
  refreshSchedBtns();
  $('chatSaid').textContent = $('rSaid').textContent;
}

async function sendChat() {
  const text = chatInputEl.value.trim();
  if (!text || !chatFor || selectedId !== chatFor) return;
  chatInputEl.value = '';
  if (!await sayTo(chatFor, text) && !chatInputEl.value) chatInputEl.value = text;   // 못 보냈으면 쓴 글을 돌려준다
  onChatSnapshot();
}
$('chatSend').addEventListener('click', sendChat);
chatInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey || (!REMOTE && !e.shiftKey))) { e.preventDefault(); sendChat(); }
});
chatSearchEl.addEventListener('input', onChatSnapshot);
$('chatClose').addEventListener('click', closeChat);
$('pChat').addEventListener('click', () => { if (selectedId) openChat(selectedId); });
chatModalEl.addEventListener('click', (e) => { if (e.target === chatModalEl) closeChat(); });

// ───────────────────────────── ➡️ 일 넘기기 ─────────────────────────
// 앞 직원이 받은 지시와 마지막 답변을 묶어 다른 직원에게 지시로 보낸다. 보내기 전에 사람이 보고 고친다.
const HANDOFF_MAX = 6000;   // RemoteHub.MaxHandOff 와 같게(휴대폰은 여느 지시처럼 1000자)
const HAND_TIP = T('이 직원이 한 일을 다른 직원에게 이어서 시키기', "Give this employee's work to another employee");
const handModalEl = $('handModal'), handToEl = $('handTo'), handTaskEl = $('handTask'), handCtxEl = $('handCtx');
let handFrom = null, handAuto = '';   // handAuto: 저절로 채운 글(사람이 고쳤으면 덮어쓰지 않는다)

/** 일을 받을 수 있는 직원: 퇴근하지 않았고 지금 지시를 보낼 수 있는 다른 직원. 쉬는 직원부터. */
const handTargets = (sid) => data.sessions.filter((s) => s.id !== sid && s.act !== 'away' && canSay(s)).sort((a, b) => !!(actOf(a).busy || isWaiting(a)) - !!(actOf(b).busy || isWaiting(b)));

function handContext(s, prompt, reply) {
  const head = [s.cwd ? T('작업 폴더: ', 'Folder: ') + s.cwd : '', prompt ? T('받은 지시: ', 'Instruction: ') + prompt : ''].filter(Boolean).join('\n');
  const room = (REMOTE ? 1000 : HANDOFF_MAX) - 260 - head.length;   // 260: 앞에 붙는 말과 이어서 할 일
  const body = reply && room > 50 ? T('마지막 답변:\n', 'Last answer:\n') + (reply.length > room ? reply.slice(0, room) + '…' : reply) : '';
  return [head, body].filter(Boolean).join('\n\n');
}

function setHandContext(text) {
  if (handCtxEl.value !== handAuto) return;
  handCtxEl.value = handAuto = text;
}

function openHandoff(sid) {
  const s = data.sessions.find((x) => x.id === sid), list = handTargets(sid);
  if (!s || !canHandOff(sid)) return;
  handFrom = sid;
  $('handName').textContent = T(`➡️ ${displayName(s)}의 일 넘기기`, `➡️ Hand off ${displayName(s)}'s work`);
  handToEl.replaceChildren(...list.map((t) => {
    const o = elem('option', '', `${displayName(t)} · ${teamLabel(t.team)} · ${sessionStatus(t).label}`);
    o.value = t.id;
    return o;
  }));
  if (!REMOTE && s.cwd) {
    const o = elem('option', '', T('＋ 새 직원 부르기 (같은 폴더, 새 창)', '＋ New employee (same folder, new window)'));
    o.value = NEW_HAND;
    handToEl.append(o);
  }
  handTaskEl.value = '';
  handCtxEl.value = handAuto = '';
  setHandContext(handContext(s, s.prompt, s.reply));
  handModalEl.hidden = false;
  if (host && !DEMO && !REMOTE) send({ cmd: 'chat', id: sid });   // 화면에 있는 답변은 앞부분뿐이라 기록에서 다 읽어 온다
  if (!REMOTE) handTaskEl.focus();
}
const NEW_HAND = '+new';
const canHandOff = (sid) => handTargets(sid).length > 0 || (!REMOTE && !!data.sessions.find((x) => x.id === sid)?.cwd);

function closeHandoff() { handModalEl.hidden = true; handFrom = null; }

function onHandChat(m) {
  const s = m.id === handFrom && data.sessions.find((x) => x.id === handFrom);
  if (!s || !m.items) return;
  const last = (...who) => m.items.findLast((x) => who.includes(x.who))?.text;
  setHandContext(handContext(s, last('me', 'phone') || s.prompt, last('ai') || s.reply));
}

async function sendHandoff() {
  const from = data.sessions.find((x) => x.id === handFrom), to = data.sessions.find((x) => x.id === handToEl.value);
  const fresh = handToEl.value === NEW_HAND;
  if (!from || (!to && !fresh)) { showToast(T('그 직원이 자리에 없어요. 다시 골라 주세요', 'That employee is no longer here. Pick another one'), '⚠️'); return; }
  const task = handTaskEl.value.trim() || T('하던 일을 이어서 진행해 주세요.', 'Please continue the work.');
  const text = T(`「${displayName(from)}」 직원이 하던 일을 넘겨받았습니다.\n이어서 할 일: ${task}`, `You are taking over work from "${displayName(from)}".\nWhat to do next: ${task}`)
    + (handCtxEl.value.trim() ? T('\n\n── 앞 직원에게서 받은 내용 ──\n', '\n\n── From the previous employee ──\n') + handCtxEl.value.trim() : '');
  if (text.length > (REMOTE ? 1000 : HANDOFF_MAX)) {
    showToast(T(`글이 너무 길어요(${text.length}자) — 넘길 내용을 줄여 주세요`, `Too long (${text.length} characters) — shorten the content`), '⚠️', 3500);
    return;
  }
  if (fresh) { openNewChat(from.cwd, text, () => { markSeen(from); closeHandoff(); renderInbox(); }); return; }
  $('handSend').disabled = true;
  const ok = await sayTo(to.id, text, true);
  $('handSend').disabled = false;
  if (remoteNote?.sid === to.id) showToast(`${displayName(to)} — ${remoteNote.text}`, '➡️', 3000);
  if (!ok) return;
  if (DEMO || isVirtualSession(to) || remoteOf(to.id)?.listen) markSeen(from);   // 바로 넘어갔으면 앞 직원의 일은 확인한 것
  closeHandoff();
  renderInbox();
}
$('handSend').addEventListener('click', sendHandoff);
$('handClose').addEventListener('click', closeHandoff);
handModalEl.addEventListener('click', (e) => { if (e.target === handModalEl) closeHandoff(); });
handTaskEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendHandoff(); } });
$('pHand').addEventListener('click', () => { if (selectedId) openHandoff(selectedId); });

// ───────────────────────────── 🔎 모든 대화에서 찾기 ─────────────────────────
// 사무실에 없는 지난 대화까지 PC 앱이 기록 파일에서 찾아 준다. 대화 전체는 휴대폰에 올리지 않으므로 PC 에서만.
// ───────────────────────────── 🧑‍💻 새 직원 부르기 ─────────────────────────
// 앱이 새 콘솔 창에 Claude Code 를 연다(PC 만). 폴더는 지금 있는 직원들의 폴더나 폴더 고르기 창에서.
const hireModalEl = $('hireModal'), hireDirEl = $('hireDir'), hireTextEl = $('hireText');
const PICK_DIR = '+pick';
let hirePicked = [], hireLast = '', onHired = null;

function openHire() {
  const cur = data.sessions.find((s) => s.id === selectedId)?.cwd;
  fillHireDirs(cur || hireLast);
  hireModalEl.hidden = false;
  hireTextEl.focus();
}
function closeHire() { hireModalEl.hidden = true; }

function fillHireDirs(want) {
  const seen = new Set(), dirs = [];
  for (const d of [...hirePicked, ...[...data.sessions].sort((a, b) => (b.last || 0) - (a.last || 0)).map((s) => isVirtualSession(s) ? '' : s.cwd)]) {
    if (!d || seen.has(d.toLowerCase())) continue;
    seen.add(d.toLowerCase());
    dirs.push(d);
  }
  const opts = dirs.map((d) => { const o = elem('option', '', d); o.value = d; return o; });
  const pick = elem('option', '', T('다른 폴더 고르기…', 'Choose another folder…'));
  pick.value = PICK_DIR;
  hireDirEl.replaceChildren(...opts, pick);
  hireDirEl.value = dirs.find((d) => d.toLowerCase() === want?.toLowerCase()) || dirs[0] || PICK_DIR;
  hireLast = hireDirEl.value;
  $('hireSend').disabled = hireLast === PICK_DIR;
}

function onFolder(path) {
  hirePicked = [path, ...hirePicked.filter((d) => d !== path)].slice(0, 5);
  fillHireDirs(path);
}

function openNewChat(cwd, text, done) {
  if (DEMO) { showToast(T('견본에서는 새 창을 열지 않아요', 'The demo does not open a new window'), '👋', 3000); done(); return; }
  onHired = done;
  send({ cmd: 'new-chat', cwd, text });
}
function onNewChat(m) {
  showToast(m.msg, m.ok ? '👋' : '⚠️', 5000);
  const done = onHired;
  onHired = null;
  if (m.ok) done?.();   // 못 열었으면 쓴 글이 사라지지 않게 창을 그대로 둔다
}

hireDirEl.addEventListener('change', () => {
  if (hireDirEl.value !== PICK_DIR) { hireLast = hireDirEl.value; $('hireSend').disabled = false; return; }
  fillHireDirs(hireLast);   // 고르다 취소하면 앞의 것으로
  pickHireDir();
});
function pickHireDir() { if (DEMO) onFolder('C:\\Projects\\new-app'); else send({ cmd: 'pick-folder' }); }
$('hirePick').addEventListener('click', pickHireDir);
$('hireSend').addEventListener('click', () => { if (hireDirEl.value !== PICK_DIR) openNewChat(hireDirEl.value, hireTextEl.value.trim(), () => { hireTextEl.value = ''; closeHire(); }); });
$('hireClose').addEventListener('click', closeHire);
hireModalEl.addEventListener('click', (e) => { if (e.target === hireModalEl) closeHire(); });
$('btnHire').hidden = REMOTE;
$('btnHire').addEventListener('click', openHire);

const findModalEl = $('findModal'), findInputEl = $('findInput'), findListEl = $('findList'), findStatEl = $('findStat');
let findSeq = 0, findTimer = 0, findQ = '';
const aroundEls = new Map();   // "대화:자리" → 펼친 칸

function openFind(q = '') {
  if (REMOTE) return;
  findModalEl.hidden = false;
  if (q) findInputEl.value = q;
  findInputEl.focus();
  findInputEl.select();
  if (findInputEl.value.trim() !== findQ) runFind();
}
function closeFind() {
  findModalEl.hidden = true;
  clearTimeout(findTimer);
  if (findModalEl.classList.contains('busy')) { send({ cmd: 'find-stop' }); findModalEl.classList.remove('busy'); findQ = ''; }
}

function runFind() {
  clearTimeout(findTimer);
  findQ = findInputEl.value.trim();
  findSeq++;
  aroundEls.clear();
  findListEl.replaceChildren();
  const short = findQ.length < 2;
  findModalEl.classList.toggle('busy', !short);
  findStatEl.textContent = short ? T('두 글자부터 찾아요', 'Type at least two characters') : T('찾는 중…', 'Searching…');
  if (short) { if (host && !DEMO) send({ cmd: 'find-stop' }); return; }
  if (DEMO) onFound({ seq: findSeq, items: demoFind(findQ.toLowerCase()) });
  else send({ cmd: 'find', q: findQ, seq: findSeq });
}

function demoFind(q) {
  return data.sessions.map((s) => {
    const hits = [['ai', s.reply], ['me', s.prompt]].filter(([, x]) => x?.toLowerCase().includes(q)).map(([who, text], i) => ({ t: s.last, who, text, pos: i }));
    return { id: s.id, name: s.name, folder: s.cwd, last: s.last, total: hits.length, hits };
  }).filter((x) => x.total);
}

function onFound(m) {
  if (m.seq !== findSeq || findModalEl.hidden) return;
  findModalEl.classList.remove('busy');
  const items = m.items || [], n = items.reduce((a, x) => a + x.total, 0);
  findStatEl.textContent = m.failed ? T('기록을 읽지 못했어요', "Couldn't read the conversation records")
    : n ? T(`대화 ${items.length}개에서 ${n}곳`, `${n} matches in ${items.length} conversations`)
    : T('찾는 말이 없어요', 'Nothing found');
  findListEl.replaceChildren(...items.map(foundGroup));
}

function foundGroup(f) {
  const live = data.sessions.find((s) => s.id === f.id), q = findQ;
  const el = elem('section', 'fd-group'), head = elem('div', 'fd-head');
  const folder = (f.folder || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/');
  head.append(elem('b', '', live ? displayName(live) : f.name || T('이름 없는 대화', 'Untitled')),
    elem('span', 'dim', [folder, live ? T('사무실에 있음', 'In the office') : T('지난 대화', 'Past conversation'), T(`${f.total}곳`, `${f.total} matches`)].filter(Boolean).join(' · ')), elem('span', 'sp'));
  const act = elem('button', 'mini', live ? T('대화방', 'Open chat') : T('여는 명령 복사', 'Copy resume command'));
  if (live) act.addEventListener('click', () => { closeFind(); openChat(f.id); chatSearchEl.value = q; onChatSnapshot(); });
  else {
    act.title = T('그 폴더의 터미널에 붙여 넣으면 이 대화를 이어서 엽니다', 'Paste it in a terminal in that folder to continue this conversation') + (f.folder ? `\n${f.folder}` : '');
    act.addEventListener('click', () => navigator.clipboard?.writeText(`claude --resume ${f.id}`)
      .then(() => showToast(T(`복사했어요 — ${folder || '그'} 폴더의 터미널에 붙여 넣으세요`, `Copied — paste it in a terminal in ${folder || 'that folder'}`), '📋', 3500)).catch(() => {}));
  }
  head.append(act);
  el.append(head);
  for (const h of f.hits) {
    const row = elem('button', 'fd-hit'), text = elem('span', 'fd-text');
    row.title = T('앞뒤 대화 보기', 'Show the conversation around it');
    markText(text, h.text, q.toLowerCase());
    row.append(elem('span', 'fd-when dim', h.t ? `${new Date(h.t).toLocaleDateString(LANG === 'en' ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric' })} ${fmtTime(h.t).slice(0, 5)}` : ''),
      elem('span', 'fd-who', h.who === 'ai' ? T('답변', 'Answer') : T('지시', 'Prompt')), text);
    row.addEventListener('click', () => toggleAround(f, h, row));
    el.append(row);
  }
  if (f.total > f.hits.length) el.append(elem('div', 'fd-more dim', T(`이보다 앞선 ${f.total - f.hits.length}곳은 줄였어요`, `${f.total - f.hits.length} earlier matches not shown`)));
  return el;
}

function toggleAround(f, h, row) {
  const key = `${f.id}:${h.pos}`;
  if (aroundEls.has(key)) { aroundEls.get(key).remove(); aroundEls.delete(key); return; }
  const box = elem('div', 'fd-around');
  box.append(elem('div', 'cm-note', T('읽는 중…', 'Loading…')));
  aroundEls.set(key, box);
  row.after(box);
  if (DEMO) onAround({ id: f.id, pos: h.pos, before: 0, items: [{ t: h.t, who: h.who, text: h.text }] });
  else send({ cmd: 'around', id: f.id, pos: h.pos });
}

function onAround(m) {
  const box = aroundEls.get(`${m.id}:${m.pos}`);
  if (!box) return;
  const els = (m.items || []).map((r, i) => (r.who === 'work' ? elem('div', 'cm-note', T(`🔧 도구 ${r.text}번 사용`, `🔧 Used ${r.text} tools`))
    : r.who === 'note' ? elem('div', 'cm-note', r.text) : bubble(r, findQ.toLowerCase(), i === m.before ? ' hit' : '')));
  box.replaceChildren(...(els.length ? els : [elem('div', 'cm-note', T('그 사이 기록이 바뀌어 읽지 못했어요', 'The record has changed and could not be read'))]));
  const hit = box.querySelector('.hit');
  if (hit) box.scrollTop = hit.offsetTop - box.offsetTop - 30;
}

findInputEl.addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(runFind, 500); });
findInputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runFind(); } });
$('findClose').addEventListener('click', closeFind);
findModalEl.addEventListener('click', (e) => { if (e.target === findModalEl) closeFind(); });
$('btnBoard').addEventListener('click', openWhiteboardModal);
$('btnFind').hidden = REMOTE;
$('btnFind').addEventListener('click', () => openFind());

const RECONNECTING = T('연결이 끊겨 다시 잇는 중…', 'Disconnected, reconnecting…');

/**
 * PC가 요약에 실어 보낸 화면 언어(lang)를 따른다: 지금과 다르면 이 기기에 저장하고 다시 연다(true).
 * lang 이 없는 예전 PC 프로그램이거나 주소에 ?lang= 을 직접 붙였으면 그대로. 저장이 안 되는 기기도 그대로(다시 열어도 같아서 끝없이 반복되므로).
 */
function followPcLanguage(lang) {
  if ((lang !== 'en' && lang !== 'ko') || lang === LANG || params.has('lang')) return false;
  try {
    localStorage.setItem(LANG_KEY, lang);
    if (localStorage.getItem(LANG_KEY) !== lang) return false;
  } catch {
    return false;
  }
  location.reload();
  return true;
}

// 📱 모바일 일일 익명 하트비트 전송 (하루 1회만, 당일 중복 시 건너뜀)
function sendMobileHeartbeat(dbUrl) {
  try {
    if (!dbUrl || typeof fetch === 'undefined') return;
    const today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem('co_m_hb') === today) return;

    let anonId = localStorage.getItem('co_m_aid');
    if (!anonId) {
      anonId = 'm_' + (typeof crypto.randomUUID === 'function' ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem('co_m_aid', anonId);
    }

    const hbUrl = `${dbUrl.replace(/\/+$/, '')}/heartbeat/${today}/${encodeURIComponent(anonId)}.json`;
    fetch(hbUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        v: PAGE_VERSION,
        p: 'mobile',
        t: Math.floor(Date.now() / 1000)
      })
    }).then((res) => {
      if (res.ok) localStorage.setItem('co_m_hb', today);
    }).catch(() => {});
  } catch {}
}

async function startRemote() {
  if (!remoteLink) {
    remoteError = T('이 기기에 연결 정보가 없어요 — PC의 Claude Office ⚙️ → 📱 휴대폰 → QR 보기를 찍어 주세요',
      'No connection info on this device — scan the QR from Claude Office on your PC (⚙️ → 📱 Phone → Show QR)');
    refreshHud();
    return;
  }
  let key;
  try {
    key = await crypto.subtle.importKey('raw', b64ToBytes(remoteLink.k), 'AES-GCM', false, ['decrypt', 'encrypt']);
    remoteKey = key;
  } catch {
    remoteError = T('주소의 키가 잘못됐어요 — PC에서 QR을 다시 찍어 주세요', 'The key in the link is invalid — scan the QR on the PC again');
    refreshHud();
    return;
  }
  // 📱 모바일 일일 익명 하트비트 전송 (하루 1회만, 당일 중복 시 건너뜀)
  sendMobileHeartbeat(remoteLink.db);

  const url = `${remoteLink.db.replace(/\/+$/, '')}/offices/${encodeURIComponent(remoteLink.u)}.json`;
  const es = new EventSource(url);   // Firebase REST 스트리밍: put·patch·keep-alive·cancel 이벤트


  const apply = async (type, raw) => {
    const { path, data: value } = JSON.parse(raw);
    // 우리는 늘 통째로 올리지만(put "/") 혹시 일부만 오면(하위 경로·patch) 합쳐서 쓴다
    if (path === '/' || path === '') remoteNode = type === 'patch' ? { ...(remoteNode || {}), ...value } : value;
    else remoteNode = { ...(remoteNode || {}), [path.replace(/^\//, '').split('/')[0]]: value };
    if (!remoteNode || !remoteNode.ct) {
      remoteError = T('PC가 아직 아무것도 올리지 않았어요 — PC에서 ⚙️ → 📱 휴대폰 → 휴대폰 연결을 켜 주세요', 'The PC has not uploaded anything yet — turn on ⚙️ → 📱 Phone → Phone connection on the PC');
      refreshHud();
      return;
    }
    try {
      const p = remoteNode;
      const params = p.v >= 2
        ? { name: 'AES-GCM', iv: b64ToBytes(p.iv), additionalData: new TextEncoder().encode('office:' + remoteLink.u) }
        : { name: 'AES-GCM', iv: b64ToBytes(p.iv) };
      const plain = new Uint8Array(await crypto.subtle.decrypt(params, key, b64ToBytes(p.ct)));
      const obj = JSON.parse(new TextDecoder().decode(p.z ? await gunzip(plain) : plain));
      if (followPcLanguage(obj.lang)) return;
      remoteShare = obj.share || {};
      remoteState = obj.remote || null;   // 자리 비움 원격(아래 onSnapshot 이 상세 패널을 다시 그린다)
      syncPhoneSched();
      remotePcVersion = typeof obj.ver === 'string' ? obj.ver : '';
      if (remoteEdit !== (obj.edit === true)) { remoteEdit = obj.edit === true; applyRemoteEdit(); }
      officeName = String(remoteShare.office || '').trim();
      if (REMOTE && remoteShare.cat && typeof remoteShare.cat === 'object') {
        officeCatState = Object.assign(officeCatState, remoteShare.cat);
      }
      updateCoinDisplay();
      remoteAt = p.t || Date.now();
      remoteError = '';
      onSnapshot(obj.snap);
      askAwayWhileWatching();
    } catch {
      remoteError = T('해독하지 못했어요 — PC에서 키를 새로 만들었다면 QR을 다시 찍어 주세요', "Couldn't decrypt — if you made a new key on the PC, scan the QR again");
      refreshHud();
    }
  };

  es.addEventListener('put', (e) => apply('put', e.data));
  es.addEventListener('patch', (e) => apply('patch', e.data));
  es.addEventListener('cancel', () => { remoteError = T('무료 서버가 읽기를 거절했어요 — 잠시 뒤 다시 열거나 PC에서 QR을 다시 찍어 주세요', 'The free server refused to read — reopen in a moment or scan the QR on the PC again'); refreshHud(); });
  es.addEventListener('error', () => { if (!remoteError) { remoteError = RECONNECTING; refreshHud(); } });   // EventSource 가 알아서 다시 잇는다
  es.addEventListener('open', () => { if (remoteError === RECONNECTING) { remoteError = ''; refreshHud(); } });
  setInterval(() => { refreshHud(); syncPhoneSched(); }, 5000);   // "N분 전"·끊김·예약이 안 닿음 표시를 갱신
}

// ───────────────────────────── 견본(데모) ─────────────────────────────

function startDemo() {
  const base = Date.now();
  const people = [
    // 견본은 가상의 회사·프로젝트(공개 스크린샷에도 쓰인다)
    { id: 'demo-a1', name: T('장바구니 개선', 'Cart fixes'), team: 'acme/web-shop', title: T('장바구니 수량 버그 수정', 'Fix the cart quantity bug') },
    { id: 'demo-a2', name: T('디자인 정리', 'Design cleanup'), team: 'acme/web-shop', title: T('버튼 색상 통일', 'Unify button colors') },
    { id: 'demo-b1', name: T('결제 연동', 'Payments'), team: 'acme/api-server', title: T('결제 응답 재시도 처리', 'Retry payment responses') },
    { id: 'demo-b2', name: T('로그 점검', 'Log review'), team: 'acme/api-server', title: T('오류 로그 분석', 'Analyze error logs') },
    { id: 'demo-b3', name: T('아주아주긴세션이름이라서잘려야하는세션', 'AVeryVeryLongSessionNameThatGetsCut'), team: 'acme/api-server' },
    { id: 'demo-c1', name: T('사무실 만들기', 'Building the office'), team: 'toy/pixel-office', title: 'Claude Pixel Office' },
    { id: 'demo-c2', name: T('어제 작업', "Yesterday's work"), team: 'toy/pixel-office' },
  ];
  const script = [
    ['thinking', '💭', T('생각 중', 'Thinking')],
    ['reading', '📄', T('CartService.cs 읽는 중', 'Reading CartService.cs')],
    ['writing', '✏️', T('PaymentApi.cs 수정 중', 'Editing PaymentApi.cs')],
    ['running', '⌨️', T('빌드하는 중', 'Building')],
    ['searching', '🔍', T("'ProcessOrder' 찾는 중", "Finding 'ProcessOrder'")],
    ['browsing', '🌐', T("'재시도 정책' 검색 중", "Searching 'retry policy'")],
    ['delegating', '👥', T('인턴에게: 결제 모듈 구조 분석', 'To intern: map the payment module')],
    ['waiting', '✋', T('승인해 주세요 · 빌드하는 중', 'Approve? · Building')],
    ['talking', '💬', T('답변 쓰는 중', 'Writing an answer')],
    ['asking', '✋', T('질문에 답해주세요!', 'Got a question!')],
    ['planning', '📋', T('할 일 정리 중', 'Sorting to-dos')],
    ['idle', '☕', T('대기 중', 'Standing by')],
    ['sleeping', '💤', 'zzz'],
  ];

  const JOBS = {
    'demo-a1': T('장바구니에 같은 상품을 두 번 담으면 수량이 틀려. 고치고 테스트도 돌려줘', 'Adding the same item twice breaks the cart quantity. Fix it and run the tests'),
    'demo-a2': T('화면마다 다른 버튼 색을 하나로 맞춰줘', 'Make the button colors the same on every screen'),
    'demo-b1': T('결제 실패 시 재시도 로직을 점검하고, 실패한 요청은 로그에 남겨줘', 'Check the retry logic for failed payments and log the failed requests'),
    'demo-b2': T('어젯밤 오류 로그에서 가장 잦은 원인 세 가지를 찾아줘', 'Find the three most common causes in last night’s error log'),
    'demo-b3': T('버튼 강조 색을 정하고 디자인 문서에 적어줘', 'Pick the accent color and write it in the design doc'),
    'demo-c1': T('휴대폰에서 두 손가락 확대가 매끄럽게 되도록 해줘', 'Make pinch zoom smooth on phones'),
    'demo-c2': T('설치 안내를 새 화면에 맞게 고쳐줘', 'Update the install guide for the new screens'),
  };

  function snapshot() {
    const t = Date.now();
    const step = Math.floor((t - base) / 4000);
    return {
      now: t, streak: { count: 4, best: 11, last: getTodayDateStr() },
      habits: [T('다음 작업 진행해줘', 'Go on to the next task'), T('테스트 돌려줘', 'Run the tests'), T('커밋하고 푸시해줘', 'Commit and push')],
      hooks: { state: 'on', last: t - 30000 },
      commits: [[12, 'web-shop', T('장바구니에 같은 상품을 담으면 수량이 틀리던 것 고침', 'Fix the quantity when the same item is added twice')], [95, 'api-server', T('결제 실패 재시도를 세 번으로', 'Retry failed payments three times')],
        [170, 'web-shop', T('버튼 색을 하나로 맞춤', 'Use one button color everywhere')], [1500, 'mobile-app', T('두 손가락 확대를 매끄럽게', 'Smoother pinch zoom')]].map(([m, repo, title]) => ({ at: t - m * 60000, repo, title })),
      sessions: people.map((p, i) => {
        const pin = { 'demo-c2': ['away', '🚪', T('퇴근', 'Gone home')], 'demo-a2': script[11], 'demo-b1': script[7], 'demo-b2': script[6], 'demo-c1': script[11] }[p.id];
        const [act, icon, text] = pin || script[(step + i * 2) % script.length];
        const delegating = act === 'delegating';
        return {
          ...p,
          cwd: 'C:\\Projects\\' + p.team.replace('/', '\\'),
          entry: i % 2 ? 'cli' : 'claude-vscode',
          branch: 'main',
          model: 'claude-opus-5-5',
          act, icon, text,
          since: (pin ? base : t - ((t - base) % 4000)) - i * 47000,
          job: base - (i * 7 + 4) * 60000,
          done: p.id === 'demo-a2' ? base - 47000 : p.id === 'demo-c1' ? base - 188000 : undefined,
          ask: p.id === 'demo-c1' ? T('책상과 의자를 넓게 놓는 안과 좁게 놓는 안이 있어요. 어느 쪽으로 할까요?', 'I have a wide layout and a tight one for the desks. Which one should I use?') : undefined,
          answers: p.id === 'demo-c1' ? [T('넓게 놓는 안으로 해 주세요', 'Go with the wide layout'), T('좁게 놓는 안으로 해 주세요', 'Go with the tight layout')] : undefined,
          stage: p.id === 'demo-a2' ? 3 : ['thinking', 'reading', 'searching', 'browsing', 'planning'].includes(act) ? 1 : 2,
          last: t - 1500,
          started: base - (people.length - i) * 600000,
          prompt: JOBS[p.id],
          reply: p.id === 'demo-a2' ? T('버튼 색을 하나로 맞췄습니다.\n\n**바뀐 것**\n1. **장바구니**: `CartView.css`의 주황색을 없앴습니다.\n2. **결제**: 누르는 동안의 색도 맞췄습니다.\n\n| 화면 | 전 | 후 |\n|---|---|---|\n| 장바구니 | 주황 | 파랑 |\n| 결제 | 초록 | 파랑 |\n\n**확인하지 못한 것**\n- 어두운 화면에서는 보지 못했습니다.',
            'The buttons now share one color.\n\n**What changed**\n1. **Cart**: removed the orange in `CartView.css`.\n2. **Checkout**: the pressed color matches too.\n\n| Screen | Before | After |\n|---|---|---|\n| Cart | Orange | Blue |\n| Checkout | Green | Blue |\n\n**Not checked**\n- Dark mode.')
            : T('장바구니 수량 계산과 결제 재시도 로직을 점검하고 단위 테스트 12개를 통과했습니다.', 'Checked the cart quantity and payment retry logic; all 12 unit tests pass.'),
          thinking: p.id === 'demo-a1' ? T('결제 실패 재시도 정책을 분석 중입니다. PaymentClient에서 네트워크 예외를 잡아서 재시도 큐에 넣고 지수 백오프(exponential backoff)를 적용할 예정입니다.',
            'Analyzing payment retry policy. Catching network exceptions in PaymentClient, placing them in retry queue, and applying exponential backoff.') : null,
          todos: p.id === 'demo-a1' ? [
            { content: T('장바구니 수량 계산 버그 수정', 'Fix cart quantity calculation bug'), status: 'completed' },
            { content: T('결제 재시도 로직 단위 테스트 작성', 'Write unit tests for retry logic'), status: 'in_progress' },
            { content: T('오류 로깅 모듈 추가', 'Add error logging module'), status: 'pending' },
          ] : p.id === 'demo-b1' ? [
            { content: T('API 엔드포인트 보안 감사 완료', 'API endpoint security audit'), status: 'completed' },
            { content: T('보안 토큰 환경변수 분리 리팩토링', 'Refactor auth token to env vars'), status: 'in_progress' },
            { content: T('CI/CD 파이프라인 시크릿 스캔 연동', 'Integrate secret scan into CI/CD'), status: 'pending' },
          ] : p.id === 'demo-c1' ? [
            { content: T('오피스 3D 가구 모델링 검토', 'Review 3D office furniture assets'), status: 'completed' },
            { content: T('팀 현황판 카드 그리기', 'Draw the team board cards'), status: 'in_progress' },
            { content: T('모바일 터치 제스처 최적화', 'Optimize mobile touch gestures'), status: 'pending' },
          ] : null,
          secret: p.id === 'demo-b1',
          changes: p.id === 'demo-a2' || p.id === 'demo-a1' ? { count: 3, add: 57, del: 14, files: [
            { path: 'C:\\Projects\\' + p.team.replace('/', '\\') + '\\src\\Cart\\CartService.cs', add: 12, del: 9 },
            { path: 'C:\\Projects\\' + p.team.replace('/', '\\') + '\\src\\Payment\\PaymentClient.cs', add: 7, del: 5 },
            { path: 'C:\\Projects\\' + p.team.replace('/', '\\') + '\\tests\\CartServiceTests.cs', add: 38, del: 0, new: true },
          ] } : undefined,
          given: p.id === 'demo-a2' ? [{ at: t - 50000, path: 'C:\\Projects\\acme\\web-shop\\shots\\buttons.png', cap: T('버튼 색을 맞추기 전과 뒤', 'Buttons before and after') }] : undefined,
          ctx: p.id === 'demo-c2' ? null : (p.id === 'demo-a1' ? 344000 : p.id === 'demo-b1' ? 352000 : 94000),
          packed: p.id === 'demo-b2' ? { at: t - 12 * 60000, auto: true, from: 367600, to: 48800 } : undefined,
          recent: [
            { t: t - 4000, icon, text },
            { t: t - 9000, icon: '📄', text: T('Program.cs 읽는 중', 'Reading Program.cs') },
            { t: t - 15000, icon: '📨', text: T('지시: 로그 확인해줘', 'Prompt: check the logs') },
          ],
          interns: delegating ? [
            { id: p.id + '-i1', name: T('일반 인턴', 'General intern'), desc: T('결제 모듈 구조 분석', 'Map the payment module'), act: 'reading', icon: '📄',
              text: T('PaymentClient.cs 읽는 중', 'Reading PaymentClient.cs'), since: t - 3000 },
            { id: p.id + '-i2', name: T('탐색 인턴', 'Explore intern'), desc: T('호출부 찾기', 'Find the callers'), act: step % 2 ? 'idle' : 'searching', icon: step % 2 ? '✅' : '🔍',
              text: step % 2 ? T('다 했어요!', 'All done!') : T("'ProcessOrderAsync' 찾는 중", "Finding 'ProcessOrderAsync'"), since: t - 2000 },
          ] : [],
          today: p.id === 'demo-c2' ? null : {   // 견본 근무 일지(직원마다 다르게)
            work: (95 - i * 13) * 60000, prompts: 14 - i, in: 41000 + i * 3000, out: 52000 - i * 6000,
            cacheRead: 3200000 - i * 400000, cacheWrite: 180000 - i * 20000, cost: 3.29 - i * 0.4, saved: 11.4 - i * 1.4,
            tools: [{ n: 'Bash', c: 34 - i * 3 }, { n: 'Read', c: 22 - i }, { n: 'Edit', c: 12 - i }, { n: 'Grep', c: 9 }],
          },
          yesterday: {
            work: (110 - i * 12) * 60000, prompts: 18 - i, in: 52000 + i * 2000, out: 64000 - i * 5000,
            cacheRead: 3900000 - i * 350000, cacheWrite: 210000 - i * 18000, cost: 3.95 - i * 0.4, saved: 14.0 - i * 1.3,
            tools: [{ n: 'Read', c: 28 - i * 2 }, { n: 'Edit', c: 19 - i }, { n: 'Bash', c: 15 }],
          },
          week: {
            work: (420 - i * 45) * 60000, prompts: 68 - i * 5, in: 210000 + i * 10000, out: 250000 - i * 20000,
            cacheRead: 14500000 - i * 1200000, cacheWrite: 780000 - i * 60000, cost: 14.98 - i * 1.3, saved: 52.0 - i * 4.3,
            tools: [{ n: 'Bash', c: 120 - i * 10 }, { n: 'Read', c: 95 - i * 6 }, { n: 'Edit', c: 54 - i * 4 }, { n: 'Grep', c: 38 }],
          },
        };
      }),
    };
  }

  // 자리 비움 원격 견본: 한 직원은 명령 승인을 기다리고, 한 직원은 객관식 질문을 묻고, 한 직원은 지시를 받아 답했다
  remoteState = { installed: true, away: true, since: base - 600000, s: {
    'demo-b1': { listen: false, asks: [{
      id: 'demo-ask',
      kind: 'tool',
      text: T('코드 수정 승인 요청', 'Code Edit Approval'),
      detail: 'CartService.cs',
      diff: `--- a/CartService.cs\n+++ b/CartService.cs\n@@ -24,4 +24,7 @@\n-    public decimal GetTotal() => 0;\n+    public decimal GetTotal() {\n+        // ${T('합계 및 할인율 계산 적용', 'Apply totals and discounts')}\n+        return Items.Sum(i => i.Price * i.Qty);\n+    }`,
      t: base - 40000
    }] },
    'demo-b3': { listen: false, asks: [{ id: 'demo-q1', kind: 'question', text: T('질문에 답해주세요!', 'Got a question!'),
      detail: T('버튼 강조 색상을 어떤 톤으로 통일할까요?', 'Which accent tone should we use for buttons?'),
      options: [T('보라색 (#7c6be0 · 기본)', 'Purple (#7c6be0 · default)'), T('민트색 (#3ccf91)', 'Mint (#3ccf91)'), T('앰버 골드 (#ffb347)', 'Amber gold (#ffb347)')],
      t: base - 25000 }] },
    'demo-a1': { listen: true, said: { text: T('장바구니 테스트도 돌려줘', 'Run the cart tests too'), t: base - 120000, state: 'delivered' },
      reply: { text: T('장바구니 수량 버그를 고치고 테스트 12개를 모두 통과했어요. 바뀐 파일은 CartService.cs 하나입니다.',
        'Fixed the cart quantity bug and all 12 tests pass. Only CartService.cs changed.'), t: base - 30000 } },
  } };

  onSnapshot(snapshot());
  setInterval(() => onSnapshot(snapshot()), 1000);
}

// ───────────────────────────── 시작 ─────────────────────────────

buildSettings();
initConnectGuide();
initWhiteboardModal();
initAchieveModal();
refreshButtons();
applyPetState();
applyAppMode();
applyScanline();
applyWidgetSize();
if (typeof send === 'function') {
  send({ cmd: 'app-mode', mode: appMode, initial: true });
  send({ cmd: 'widget-size-mode', size: widgetSize, initial: true });
}
initModeSelectModal();
checkFirstLaunchMode();
refreshHud();
if (SETTINGS_WINDOW) {
  if (document.documentElement) document.documentElement.classList.add('settings-window');
  if (document.body) document.body.classList.add('settings-window');
  setSettingsOpen(true, params.get('tab') || 'office');
}
else if (selectedId === 'settings') setSettingsOpen(true, params.get('tab'));   // 화면 점검용: ?select=settings&tab=phone
if (selectedId === 'pet') selectedId = null;   // ?select=pet 은 바탕화면 미니위젯 미리보기를 켠다
function onViewportChange() {
  layoutKey = '';
  refreshHud();
  syncDrawers();
}
window.addEventListener('resize', onViewportChange);
window.addEventListener('orientationchange', () => {
  window.scrollTo(0, 0);
  onViewportChange();
  setTimeout(() => { window.scrollTo(0, 0); onViewportChange(); }, 120);
  setTimeout(() => { window.scrollTo(0, 0); onViewportChange(); }, 300);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', onViewportChange);
}

if (REMOTE) {
  // 휴대폰 보기: PC 전용 조작(항상 위·훅)은 숨기고, 별명·메모는 PC에서 정한 것을 보여 주기만 한다
  document.body.classList.add('remote');
  btnPin.hidden = true;
  nickEl.readOnly = memoEl.readOnly = true;
  nickEl.placeholder = memoEl.placeholder = NOTES_ON_PC;
  startRemote();
  if (listView) applyWidget();
  // 설치형 앱(주소창 없이 열기)에 필요. 끊겼을 때 마지막 화면 파일을 보여 주는 정도만 한다(sw.js)
  if ('serviceWorker' in navigator && window.isSecureContext && !host) navigator.serviceWorker.register('sw.js').catch(() => {});
} else if (DEMO) {
  startDemo();
  if (listView) applyWidget();
} else {
  host.addEventListener('message', (e) => {
    const m = e.data;
    if (m?.type === 'cloud') onCloud(m);
    else if (m?.type === 'toast') showToast(m.msg || '', m.icon || '🚀', m.duration || 5000);
    else if (m?.type === 'app') onApp(m);
    else if (m?.type === 'share') onSavedShare(m.data);
    else if (m?.type === 'remote') onRemote(m.data);
    else if (m?.type === 'select') selectSession(m.id);
    else if (m?.type === 'chat') { onChat(m); onHandChat(m); }
    else if (m?.type === 'schedule') onSchedule(m.items);
    else if (m?.type === 'folder') onFolder(m.path);
    else if (m?.type === 'new-chat') onNewChat(m);
    else if (m?.type === 'found') onFound(m);
    else if (m?.type === 'refs') onRefs(m);
    else if (m?.type === 'given') onGiven(m);
    else if (m?.type === 'night') onNight(m);
    else if (m?.type === 'year') onYear(m);
    else if (m?.type === 'around') onAround(m);
    else if (m?.type === 'reset') resetScreenSettings();
    else if (m?.type === 'visible') windowHidden = !m.value;
    else if (m?.type === 'sound') playRetroSound(m.kind);
    else if (m?.type === 'gender-update') {
      if (m.gender) store.set('staff_gender', m.gender);
      lookCache.clear();
      if (WIDGET_WINDOW || petOn()) renderPet();
      if (appMode === 'office') renderCleanOffice();
      if (selectedId) renderPanel();
    }
    else if (m?.type === 'app-mode') {
      if (m.mode && m.mode !== appMode) {
        setAppMode(m.mode, true);
      }
    }
    else if (m?.type === 'widget-size-mode') {
      if (m.size && m.size !== widgetSize) {
        setWidgetSize(m.size, true);
      }
    }
    else if (m?.type === 'zoom-setting') {
      if (typeof m.zoom === 'number' && m.zoom !== zoom) {
        setOfficeZoom(m.zoom, true);
      }
    }
    else if (m?.type === 'icon-style') {
      if (m.style && m.style !== iconStyle) {
        setIconStyle(m.style, true);
      }
    }
    else if (m?.type === 'broadcast-result') {
      onBroadcastResult(m);
    }
    else if (m?.type === 'scanline-setting') {
      store.set('scanline_enabled', !!m.enabled);
      if (m.style) store.set('scanline_style', m.style);
      applyScanline();
      if (typeof refreshSettings === 'function') refreshSettings();
    }
    else if (m?.type === 'pet-mode') {
      if (m.mode && m.mode !== petMode) {
        setPetDisplayMode(m.mode, true);
      }
    }
    else if (m?.type === 'settings') {
      setSettingsOpen(true, m.tab);
    }
    else if (m?.type === 'ai-platforms') {
      onAiPlatforms(m.platforms, m.snippet, !!m.silent);
    }
    else if (m?.type === 'bgm-control') {
      if (m.action === 'set-playing') setBgmPlaying(m.value);
      else if (m.action === 'set-source') setBgmSource(m.source);
      else if (m.action === 'select-track') selectLofiTrack(m.trackId);
      else if (m.action === 'select-yt-track') selectYtTrack(m.trackId);
      else if (m.action === 'set-volume') setBgmVolume(m.volume, true);
      else if (m.action === 'set-muted') {
        if (typeof m.volume === 'number') lofiBgmState.volume = m.volume;
        lofiBgmState.muted = !!m.muted;
        applyBgmVolume();
        updateLofiUiDisplay();
      }
      else if (m.action === 'step-track') stepBgmTrack(m.dir || 1, true);
      else if (m.action === 'set-show-bar') setBgmShowMainBar(m.value, true);
    }
    else if (m?.type === 'pet-topmost') {
      if (appSettings) appSettings.petTopmost = !!m.value;
      demoPetTopmost = !!m.value;
      if (petOn()) renderPet();
      refreshSettings();
    }
    else if (m?.type === 'pet-auto-fit-height') {
      if (appSettings) appSettings.petAutoFitHeight = !!m.value;
      demoPetAutoFitHeight = !!m.value;
      if (WIDGET_WINDOW) syncPetHeight();
      if (petOn()) renderPet();
      refreshSettings();
    }
    else onSnapshot(m);
  });
  send({ cmd: 'ready' });   // 앱이 저장해 둔 별명·메모(share)를 돌려주면 합쳐서 다시 보낸다(onSavedShare)
  if (pinned) send({ cmd: 'topmost', value: true });
  send({ cmd: 'window', hours: windowHours });   // 앱은 늘 12시간으로 시작하므로 저장해 둔 값을 알려 준다
}

initUpdateNews();
requestAnimationFrame(frame);

document.addEventListener('click', (e) => {
  if (petModeMenuEl && !petModeMenuEl.hidden) {
    if (!petModeMenuEl.contains(e.target) && !e.target.closest('.btn-pet-mode')) {
      closePetModeMenu();
    }
  }
});


// ─────────────────────────────────────────────────────────────
// 🎵 메인화면 하단 우측 플로팅 코딩 BGM 플레이바 (v1.9.47)
// ─────────────────────────────────────────────────────────────
var bgmMainAnchor = document.getElementById('bgmMainAnchor');
var bgmPlayerBar = document.getElementById('bgmPlayerBar');
var bgmCompactPill = document.getElementById('bgmCompactPill');
var bgmPopover = document.getElementById('bgmPopover');
var bgmPopList = document.getElementById('bgmPopList');
var bgmPopTabInternal = document.getElementById('bgmPopTabInternal');
var bgmPopTabYoutube = document.getElementById('bgmPopTabYoutube');
var bgmPopClose = document.getElementById('bgmPopClose');
var bgmBarVinyl = document.getElementById('bgmBarVinyl');
var bgmBarSrcPill = document.getElementById('bgmBarSrcPill');
var bgmBarTitle = document.getElementById('bgmBarTitle');
var bgmBarEq = document.getElementById('bgmBarEq');
var bgmBarProg = document.getElementById('bgmBarProg');
var bgmBarTime = document.getElementById('bgmBarTime');
var bgmBarPrev = document.getElementById('bgmBarPrev');
var bgmBarPlay = document.getElementById('bgmBarPlay');
var bgmBarNext = document.getElementById('bgmBarNext');
var bgmBarMute = document.getElementById('bgmBarMute');
var bgmBarVol = document.getElementById('bgmBarVol');
var bgmBarListBtn = document.getElementById('bgmBarListBtn');
var bgmBarCollapseBtn = document.getElementById('bgmBarCollapseBtn');
var bgmPillPlay = document.getElementById('bgmPillPlay');
var bgmPillEq = document.getElementById('bgmPillEq');
var bgmPillTitle = document.getElementById('bgmPillTitle');
var bgmPillExpand = document.getElementById('bgmPillExpand');

function updateMainBgmBar() {
  if (!bgmMainAnchor) return;
  const sModal = document.getElementById('settings');
  const settingsCovering = sModal && !sModal.hidden;
  const shouldShow = !SETTINGS_WINDOW && !WIDGET_WINDOW && !settingsCovering && lofiBgmState.showMainBar && !widgetOn();
  bgmMainAnchor.hidden = !shouldShow;
  document.body.classList.toggle('bgm-bar-on', shouldShow);   // 좁은 화면에서 서랍 끝에 플레이어 높이만큼 빈 곳을 둔다(office.css)
  if (!shouldShow) return;

  const isYt = lofiBgmState.source === 'youtube';
  const activeNow = lofiBgmState.enabled;
  const effVol = lofiBgmState.muted ? 0 : Math.max(0, Math.min(100, lofiBgmState.volume));

  if (bgmPlayerBar) bgmPlayerBar.hidden = !!lofiBgmState.barCompact;
  if (bgmCompactPill) bgmCompactPill.hidden = !lofiBgmState.barCompact;
  if (bgmPopover) bgmPopover.hidden = !lofiBgmState.popoverOpen || !!lofiBgmState.barCompact;
  if (bgmBarListBtn) bgmBarListBtn.classList.toggle('open', !!lofiBgmState.popoverOpen);

  if (bgmBarVinyl) bgmBarVinyl.classList.toggle('paused', !activeNow);
  if (bgmBarEq) bgmBarEq.classList.toggle('paused', !activeNow);
  if (bgmPillEq) bgmPillEq.classList.toggle('paused', !activeNow);

  if (bgmBarSrcPill) {
    bgmBarSrcPill.textContent = isYt ? 'YOUTUBE' : 'LO-FI';
    bgmBarSrcPill.classList.toggle('yt', isYt);
  }
  if (bgmBarPlay) bgmBarPlay.textContent = activeNow ? '⏸' : '▶';
  if (bgmPillPlay) bgmPillPlay.textContent = activeNow ? '⏸' : '▶';
  if (bgmBarMute) bgmBarMute.textContent = effVol === 0 ? '🔇' : effVol < 40 ? '🔉' : '🔊';
  if (bgmBarVol && document.activeElement !== bgmBarVol) bgmBarVol.value = String(effVol);

  let title = '';
  if (!isYt) {
    const curTr = getCurLofiTrack();
    title = T(curTr.name, curTr.enName);
    const totalSec = Math.floor(((curTr.totalBars || 72) * (curTr.barDuration || 3333)) / 1000);
    const curSec = Math.min(totalSec, Math.floor((lofiBgmState.barIndex * (curTr.barDuration || 3333)) / 1000));
    const pct = totalSec > 0 ? Math.min(100, Math.round((curSec / totalSec) * 100)) : 0;
    if (bgmBarProg) bgmBarProg.style.width = pct + '%';
    if (bgmBarTime) bgmBarTime.textContent = `${String(Math.floor(curSec / 60)).padStart(2, '0')}:${String(curSec % 60).padStart(2, '0')} / ${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
  } else {
    const curYt = getCurYtTrack();
    title = T(curYt.title, curYt.enTitle);
    if (bgmBarProg) bgmBarProg.style.width = activeNow ? '100%' : '0%';
    if (bgmBarTime) bgmBarTime.textContent = curYt.duration || 'LIVE';
  }
  if (bgmBarTitle) bgmBarTitle.textContent = title;
  if (bgmPillTitle) bgmPillTitle.textContent = title;

  if (bgmPopTabInternal) bgmPopTabInternal.classList.toggle('active', !isYt);
  if (bgmPopTabYoutube) {
    bgmPopTabYoutube.classList.add('yt');
    bgmPopTabYoutube.classList.toggle('active', isYt);
  }

  if (lofiBgmState.popoverOpen && bgmPopList) {
    const tracks = isYt ? YOUTUBE_TRACKS : LOFI_TRACKS;
    const activeIds = isYt ? (lofiBgmState.activeYtTracks || ALL_YT_TRACK_IDS) : (lofiBgmState.activeTracks || [1, 2, 3, 4, 5]);
    const curId = isYt ? lofiBgmState.curYtTrackId : lofiBgmState.curTrackId;
    const eqHtml = '<span class="bgm-eq"><i></i><i></i><i></i></span>';
    bgmPopList.innerHTML = '';
    tracks.forEach((t) => {
      const isAct = activeIds.includes(t.id);
      const isCur = curId === t.id;
      const isPlay = activeNow && isCur;
      const rowEl = document.createElement('div');
      rowEl.className = 'bgm-track-row compact' + (isYt ? ' yt' : '') + (isCur ? ' active' : '') + (!isAct ? ' excluded' : '');
      const chk = document.createElement('button');
      chk.type = 'button';
      chk.className = 'bgm-row-chk' + (isAct ? ' checked' : '');
      chk.textContent = isAct ? '✓' : '';
      chk.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isYt) toggleYtActiveTrack(t.id);
        else toggleLofiActiveTrack(t.id);
      });
      const idx = document.createElement('div');
      idx.className = 'bgm-row-idx';
      idx.innerHTML = isPlay ? eqHtml : String(t.id);
      const info = document.createElement('div');
      info.className = 'bgm-row-info';
      const titleDiv = document.createElement('div');
      titleDiv.className = 'bgm-row-title';
      titleDiv.textContent = isYt ? T(t.title, t.enTitle) : T(t.name, t.enName);
      info.append(titleDiv);
      const dur = document.createElement('span');
      dur.className = 'bgm-row-dur';
      dur.textContent = isYt ? (t.duration || 'LIVE') : '04:00';
      rowEl.append(chk, idx, info, dur);
      rowEl.addEventListener('click', () => {
        if (isYt) selectYtTrack(t.id, true);
        else selectLofiTrack(t.id, true);
      });
      bgmPopList.append(rowEl);
    });
  }
}

if (bgmMainAnchor) {
  bgmBarPlay?.addEventListener('click', () => setBgmPlaying(!lofiBgmState.enabled));
  bgmPillPlay?.addEventListener('click', () => setBgmPlaying(!lofiBgmState.enabled));
  bgmBarPrev?.addEventListener('click', () => stepBgmTrack(-1));
  bgmBarNext?.addEventListener('click', () => stepBgmTrack(1));
  bgmBarMute?.addEventListener('click', () => toggleBgmMute());
  bgmBarVol?.addEventListener('input', (e) => setBgmVolume(e.target.value));
  bgmBarListBtn?.addEventListener('click', () => {
    lofiBgmState.popoverOpen = !lofiBgmState.popoverOpen;
    updateMainBgmBar();
  });
  bgmPopClose?.addEventListener('click', () => {
    lofiBgmState.popoverOpen = false;
    updateMainBgmBar();
  });
  bgmPopTabInternal?.addEventListener('click', () => setBgmSource('internal'));
  bgmPopTabYoutube?.addEventListener('click', () => setBgmSource('youtube'));
  bgmBarCollapseBtn?.addEventListener('click', () => setBgmBarCompact(true));
  bgmPillExpand?.addEventListener('click', () => setBgmBarCompact(false));
  document.addEventListener('pointerdown', (e) => {
    if (lofiBgmState.popoverOpen && bgmMainAnchor && !bgmMainAnchor.contains(e.target)) {
      lofiBgmState.popoverOpen = false;
      updateMainBgmBar();
    }
  });
  updateMainBgmBar();
}

if (typeof settingsBody !== 'undefined' && settingsBody) {
  settingsBody.addEventListener('scroll', () => {
    if (typeof syncYtIframePosition === 'function') syncYtIframePosition();
  }, { passive: true });
}
window.addEventListener('resize', () => {
  if (typeof syncYtIframePosition === 'function') syncYtIframePosition();
});
