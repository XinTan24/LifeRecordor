/* city.js v3 — 记忆详情页完整逻辑
   依赖: Leaflet / Chart.js / localforage / marked / datastore.js
*/
'use strict';

/* ─── 颜色常量 ─── */
const EXP_COLORS  = ['#4facfe','#f093fb','#43e97b','#fa709a','#f9ca24',
                     '#6c5ce7','#fd79a8','#00cec9','#e17055','#74b9ff'];
const NOTE_COLORS = ['#fffde7','#e8f5e9','#e3f2fd','#fce4ec','#f3e5f5','#e0f7fa','#fff3e0'];

/* ─── 全局状态 ─── */
let _cityData  = null;
let _visitData = null;
let _bgMap     = null;
let _routeMap  = null;
let _expChart  = null;
let _mdEditId  = null;
let _mdNoteColor = NOTE_COLORS[0];
let _bgRouteLayers = [];
let _routeLayers = [];
let _routeDraftMarker = null;
let _routeSearchTimer = null;
let _routeSuggestions = [];
let _routeDraftRequest = 0;
let _activeSection = '';
let _mdPreviewTimer = null;

/* ─── Lightbox 缩放状态 ─── */
let _lbZoom = 1;
let _lbPan  = { x:0, y:0 };
let _lbDrag = { on:false, sx:0, sy:0, px:0, py:0 };

function _isEditableTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return target.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/* ════════════════════════════════════════════
   初始化
════════════════════════════════════════════ */
async function init() {
  await DS.init();

  const p = new URLSearchParams(window.location.search);
  const cid = p.get('city'), vid = p.get('visit');
  if (!cid) { location.href = 'index.html'; return; }

  _cityData = DS.getCity(cid);
  if (!_cityData) { location.href = 'index.html'; return; }

  const visits = _cityData.visits || [];
  _visitData   = vid ? (visits.find(v => String(v.id) === String(vid)) || visits[0]) : visits[0];

  if (!_visitData) {
    _visitData = {
      id: DS.genId('vis'), title:'未命名旅程', date:'', duration:'',
      people:[], tags:[], route:[],
      expenses:{ total:0, breakdown:{} }, mediaFiles:[], notes:[]
    };
    _cityData.visits = [_visitData];
    DS.saveCity(_cityData);
  }

  // 初始化 marked 自定义渲染器（支持 IMKEY: 引用缩略图）
  _setupMarkedRenderer();

  _renderInfoPanel();
  _updateDirStatus();
  _initBgMap();
  _bindSectionPills();
  _bindModalClose();
  _bindLightbox();
  _initVideoPlayer();
  _bindMdEditor();
  _bindCommonShortcuts();
  _updateCounts();
}

/* ─── 信息面板 ─── */
function _renderInfoPanel() {
  document.getElementById('topbar-city-name').textContent =
    _visitData.title || '—';
  document.getElementById('ip-title').textContent = _visitData.title || '—';
  document.getElementById('ip-city').textContent =
    (_cityData.name || '') + (_cityData.englishName ? '  ' + _cityData.englishName : '');
  const metaParts = [
    _visitData.date,
    _visitData.duration ? _visitData.duration + '天' : '',
    (_visitData.people || []).join('、')
  ].filter(Boolean);
  document.getElementById('ip-meta').textContent = metaParts.join(' · ');
  document.getElementById('ip-tags').innerHTML =
    (_visitData.tags || []).map(t => `<span class="ip-tag">${t}</span>`).join('');
}

/* ─── 目录状态 ─── */
async function _updateDirStatus() {
  const btn = document.getElementById('dir-status-btn');
  const s   = DS.getDirStatus();
  if (s === 'unsupported') return;
  btn.style.display = '';
  if (s === 'active') {
    btn.textContent = '📁 ' + DS.getDirName();
    btn.className   = 'ok';
    btn.onclick     = null;
  } else if (s === 'prompt') {
    btn.textContent = '🔓 重新授权';
    btn.className   = 'warn';
    btn.onclick     = async () => { if (await DS.grantDirPermission()) _updateDirStatus(); };
  } else {
    btn.textContent = '📁 选择目录';
    btn.className   = '';
    btn.onclick     = async () => { if (await DS.selectDir()) _updateDirStatus(); };
  }
}

/* ════════════════════════════════════════════
   背景地图（静态 Leaflet，有路线，无动画）
════════════════════════════════════════════ */
function _initBgMap() {
  const lat = _cityData.lat || 30, lng = _cityData.lng || 116;
  _bgMap = L.map('map-bg', {
    center:[lat, lng], zoom:11,
    zoomControl:false, attributionControl:false
  });
  // 深色 CartoDB 瓦片（与城市页暗色主题搭配）
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    subdomains:'abcd', maxZoom:18
  }).addTo(_bgMap);
  _drawBgRoute();
}

function _drawBgRoute() {
  if (!_bgMap) return;
  _bgRouteLayers.forEach(layer => _bgMap.removeLayer(layer));
  _bgRouteLayers = [];
  const route = _visitData.route || [];
  if (!route.length) {
    const lat = _cityData.lat || 30;
    const lng = _cityData.lng || 116;
    const icon = L.divIcon({
      html:'<div style="width:24px;height:24px;background:radial-gradient(circle at 30% 30%, #8fd8ff 0%, #4facfe 58%, #2279d4 100%);border:2px solid rgba(255,255,255,.96);border-radius:50%;box-shadow:0 0 0 7px rgba(79,172,254,.14),0 10px 20px rgba(0,0,0,.32)"></div>',
      className:'', iconSize:[24,24], iconAnchor:[12,12]
    });
    const marker = L.marker([lat, lng], { icon, keyboard:false }).addTo(_bgMap);
    marker.bindTooltip(_visitData.title || _cityData.name || '当前旅程', {
      permanent:true,
      direction:'top',
      offset:[0, -18],
      className:'bg-stop-tip'
    });
    _bgRouteLayers.push(marker);
    _bgMap.setView([lat, lng], 12, { animate:false });
    return;
  }
  const ll = route.map(r => [r.lat, r.lng]);
  if (ll.length >= 2) {
    const glowLine = L.polyline(ll, { color:'rgba(79,172,254,.22)', weight:12, smoothFactor:2.5, lineCap:'round' }).addTo(_bgMap);
    const mainLine = L.polyline(ll, { color:'#4facfe', weight:4, opacity:.95, smoothFactor:2.5, lineCap:'round' }).addTo(_bgMap);
    _bgRouteLayers.push(glowLine, mainLine);
  }
  route.forEach((s, i) => {
    const icon = L.divIcon({
      html:`<div style="width:30px;height:30px;background:radial-gradient(circle at 30% 30%, #8fd8ff 0%, #4facfe 55%, #2279d4 100%);border:2px solid rgba(255,255,255,.96);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;box-shadow:0 0 0 7px rgba(79,172,254,.14),0 10px 20px rgba(0,0,0,.32)">${i+1}</div>`,
      className:'', iconSize:[30,30], iconAnchor:[15,15]
    });
    const marker = L.marker([s.lat, s.lng], { icon, keyboard:false }).addTo(_bgMap);
    marker.bindTooltip(`${i + 1}. ${s.name}`, {
      permanent:true,
      direction:'top',
      offset:[0, -20],
      className:'bg-stop-tip'
    });
    _bgRouteLayers.push(marker);
  });
  if (ll.length >= 2) {
    _bgMap.fitBounds(L.latLngBounds(ll), { padding:[80,80] });
  } else {
    _bgMap.setView(ll[0], 13, { animate:false });
  }
}

function _escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ════════════════════════════════════════════
   功能卡片 / Modal 开关
════════════════════════════════════════════ */
function _bindSectionPills() {
  document.querySelectorAll('.sec-card[data-sec]').forEach(card => {
    card.addEventListener('click', () => _openModal(card.dataset.sec));
  });
}

function _openModal(sec) {
  _activeSection = sec;
  document.body.classList.add('detail-open');
  document.querySelectorAll('.sec-card[data-sec]').forEach(card => {
    card.classList.toggle('active', card.dataset.sec === sec);
  });
  document.querySelectorAll('.modal-panel').forEach(p => p.classList.remove('active'));
  const panel = document.getElementById('modal-' + sec);
  if (!panel) return;
  panel.classList.add('active');
  document.getElementById('modal-overlay').classList.add('active');
  ({ route:_loadRoute, album:_loadAlbum, expense:_loadExpense,
     video:_loadVideo, materials:_loadMaterials }[sec] || (() => {}))();
}

function _closeModal() {
  _activeSection = '';
  _closeMdEditor({ resetForm:false });
  document.body.classList.remove('detail-open');
  document.getElementById('modal-overlay').classList.remove('active');
  document.querySelectorAll('.modal-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.sec-card[data-sec]').forEach(card => card.classList.remove('active'));
}

function _bindModalClose() {
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', _closeModal));
  const overlay = document.getElementById('modal-overlay');
  overlay?.addEventListener('click', e => {
    if (e.target === overlay) _closeModal();
  });
}

function _saveVisit() {
  DS.updateVisit(_cityData.id, _visitData);
  _cityData = DS.getCity(_cityData.id);
  _updateCounts();
}

function _updateCounts() {
  const mf     = _visitData.mediaFiles || [];
  const photos = mf.filter(m => m.type === 'photo');
  const videos = mf.filter(m => m.type === 'video');
  const mats   = mf.filter(m => m.type === 'material');
  const notes  = _visitData.notes || [];
  const route  = _visitData.route || [];
  const bd     = (_visitData.expenses || {}).breakdown || {};
  const total  = Object.values(bd).reduce((a,b)=>a+b,0);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('cnt-route',   route.length  ? route.length+'站'    : '');
  set('cnt-album',   photos.length ? photos.length+'张'   : '');
  set('cnt-expense', total         ? '¥'+total.toLocaleString() : '');
  set('cnt-video',   videos.length ? videos.length+'个'   : '');
  set('cnt-mat',     notes.length ? notes.length+'篇' : (mats.length ? mats.length+'项' : ''));
}

/* ════════════════════════════════════════════
   路线 Modal
════════════════════════════════════════════ */
function _loadRoute() {
  document.getElementById('route-sub').textContent =
    `${_visitData.title} · ${(_visitData.route||[]).length} 个打卡地`;
  if (!_routeMap) {
    _routeMap = L.map('route-map', { center:[_cityData.lat||30, _cityData.lng||116], zoom:10,
      zoomControl:true, attributionControl:false });
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      { subdomains:'abcd', maxZoom:18 }).addTo(_routeMap);
    _routeMap.on('click', _handleRouteMapClick);
  }
  _ensureRouteDefaultDraft();
  _refreshRouteMap();
  _renderStops();
  _bindRouteForm();
  _hideRouteSuggestions();
  _setRouteHint((_visitData.route || []).length
    ? '可先搜索地点候选，也可直接点击地图选点。'
    : '已默认带入当前子页面地点，可直接添加，也可改搜其他地点。');
  setTimeout(() => { if (_routeMap) _routeMap.invalidateSize(); }, 180);
}

function _refreshRouteMap(options = {}) {
  if (!_routeMap) return;
  const { preserveView = false } = options;
  _routeLayers.forEach(layer => _routeMap.removeLayer(layer));
  _routeLayers = [];
  const route = _visitData.route || [];
  const ll = route.map(r => [r.lat, r.lng]);
  if (ll.length >= 2) {
    const glowLine = L.polyline(ll, { color:'rgba(79,172,254,.18)', weight:9, lineCap:'round' }).addTo(_routeMap);
    const mainLine = L.polyline(ll, { color:'#4facfe', weight:3.2, lineCap:'round' }).addTo(_routeMap);
    _routeLayers.push(glowLine, mainLine);
  }
  route.forEach((s, i) => {
    const icon = L.divIcon({
      html:`<div style="width:22px;height:22px;background:rgba(79,172,254,.9);border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff">${i+1}</div>`,
      className:'', iconSize:[22,22], iconAnchor:[11,11]
    });
    const marker = L.marker([s.lat,s.lng],{icon}).addTo(_routeMap).bindTooltip(s.name,{direction:'top',opacity:.9});
    _routeLayers.push(marker);
  });
  if (_routeDraftMarker) _routeDraftMarker.addTo(_routeMap);
  if (preserveView) return;
  if (ll.length >= 2) _routeMap.fitBounds(L.latLngBounds(ll), {padding:[40,40]});
  else if (ll.length === 1) _routeMap.setView(ll[0], 13, { animate:false });
  else if (_routeDraftMarker) _routeMap.setView(_routeDraftMarker.getLatLng(), 13, { animate:false });
  else _routeMap.setView([_cityData.lat||30, _cityData.lng||116], 11, { animate:false });
}

function _renderStops() {
  const el = document.getElementById('route-stops');
  const route = _visitData.route || [];
  el.innerHTML = route.map((s,i) => `
    <div class="stop-item">
      <div class="stop-num">${i+1}</div>
      <div class="stop-name">${s.name}</div>
      <button class="btn-s d" style="padding:2px 7px;font-size:.62rem;margin-top:2px" data-di="${i}">×</button>
    </div>`).join('');
  el.querySelectorAll('[data-di]').forEach(b => {
    b.onclick = () => {
      _visitData.route.splice(parseInt(b.dataset.di), 1);
      _saveVisit();
      _ensureRouteDefaultDraft();
      _refreshRouteMap();
      _renderStops();
      _drawBgRoute();
    };
  });
}

function _ensureRouteDefaultDraft() {
  const route = _visitData.route || [];
  const latInput = document.getElementById('rs-lat');
  const lngInput = document.getElementById('rs-lng');
  const hasDraftCoords = !!latInput?.value.trim() && !!lngInput?.value.trim();
  if (route.length || hasDraftCoords || _routeDraftMarker) return;
  _applyRouteDraft({
    lat: Number(_cityData.lat || 30),
    lng: Number(_cityData.lng || 116),
    name: _cityData.name || _visitData.title || '当前地点',
    focus: false
  });
}

function _bindRouteForm() {
  const nameInput = document.getElementById('rs-name');
  const latInput  = document.getElementById('rs-lat');
  const lngInput  = document.getElementById('rs-lng');
  const addBtn    = document.getElementById('rs-add');
  const searchBtn = document.getElementById('route-search-btn');

  nameInput.oninput = () => {
    _routeDraftRequest += 1;
    clearTimeout(_routeSearchTimer);
    const keyword = nameInput.value.trim();
    if (!keyword) {
      _routeSuggestions = [];
      _hideRouteSuggestions();
      return;
    }
    _routeSearchTimer = setTimeout(() => { _searchRoutePlaces(keyword); }, 260);
  };
  nameInput.onfocus = () => {
    if (_routeSuggestions.length) _renderRouteSuggestions(_routeSuggestions);
  };
  nameInput.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (_routeSuggestions.length) _selectRouteSuggestion(_routeSuggestions[0]);
      else _searchRoutePlaces(nameInput.value.trim());
    }
  };
  latInput.oninput = () => _setRouteHint('已手动填写坐标，可直接添加地点。');
  lngInput.oninput = () => _setRouteHint('已手动填写坐标，可直接添加地点。');
  searchBtn.onclick = () => {
    const keyword = nameInput.value.trim();
    if (!keyword) {
      _setRouteHint('请先输入地点名称，再进行搜索。');
      return;
    }
    _searchRoutePlaces(keyword);
  };
  addBtn.onclick = _addRouteStopFromForm;
}

async function _searchRoutePlaces(keyword) {
  const query = keyword.trim();
  if (!query) {
    _hideRouteSuggestions();
    return;
  }
  _setRouteHint(`正在搜索“${query}”...`);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(query)}`;
    const result = await fetch(url, { headers:{ 'Accept-Language':'zh-CN,zh;q=0.9,en;q=0.6' } }).then(r => r.json());
    _routeSuggestions = Array.isArray(result) ? result : [];
    if (!_routeSuggestions.length) {
      _hideRouteSuggestions();
      _setRouteHint('未找到候选地点，可继续手动输入坐标或点击地图选点。');
      return;
    }
    _renderRouteSuggestions(_routeSuggestions);
    _setRouteHint('请选择候选地点，或继续点击地图选点。');
  } catch {
    _hideRouteSuggestions();
    _setRouteHint('地点搜索失败，可改用地图选点或手动填写坐标。');
  }
}

function _renderRouteSuggestions(items) {
  const list = document.getElementById('route-suggest-list');
  list.innerHTML = items.map((item, index) => {
    const name = _escapeHtml(item.name || item.display_name?.split(',')[0] || `候选地点 ${index + 1}`);
    const meta = _escapeHtml(item.display_name || '');
    return `
      <button class="route-suggest-item" type="button" data-si="${index}">
        <span class="route-suggest-name">${name}</span>
        <span class="route-suggest-meta">${meta}</span>
      </button>`;
  }).join('');
  list.classList.add('show');
  list.querySelectorAll('[data-si]').forEach(btn => {
    btn.onclick = () => _selectRouteSuggestion(items[parseInt(btn.dataset.si, 10)]);
  });
}

function _hideRouteSuggestions() {
  const list = document.getElementById('route-suggest-list');
  if (!list) return;
  list.classList.remove('show');
  list.innerHTML = '';
}

function _selectRouteSuggestion(item) {
  if (!item) return;
  _routeDraftRequest += 1;
  const lat = parseFloat(item.lat);
  const lng = parseFloat(item.lon);
  const name = item.name || item.display_name?.split(',')[0] || '未命名地点';
  _applyRouteDraft({ lat, lng, name, focus:true });
  _hideRouteSuggestions();
  _setRouteHint('已选择候选地点，可直接添加到路线。');
}

function _applyRouteDraft({ lat, lng, name, focus = false }) {
  if (Number.isNaN(lat) || Number.isNaN(lng)) return;
  document.getElementById('rs-lat').value = lat.toFixed(6);
  document.getElementById('rs-lng').value = lng.toFixed(6);
  if (name) document.getElementById('rs-name').value = name;
  _renderRouteDraftMarker(lat, lng, name);
  if (focus && _routeMap) _routeMap.setView([lat, lng], Math.max(_routeMap.getZoom(), 13), { animate:true });
}

function _renderRouteDraftMarker(lat, lng, name) {
  if (!_routeMap) return;
  if (_routeDraftMarker) _routeMap.removeLayer(_routeDraftMarker);
  const icon = L.divIcon({
    html:'<div style="width:20px;height:20px;background:#ffd166;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 6px rgba(255,209,102,.18)"></div>',
    className:'', iconSize:[20,20], iconAnchor:[10,10]
  });
  _routeDraftMarker = L.marker([lat, lng], { icon });
  if (name) _routeDraftMarker.bindTooltip(`待添加：${name}`, { direction:'top', opacity:.95 }).openTooltip();
  _refreshRouteMap({ preserveView:true });
}

async function _handleRouteMapClick(e) {
  const requestId = ++_routeDraftRequest;
  const lat = Number(e.latlng.lat.toFixed(6));
  const lng = Number(e.latlng.lng.toFixed(6));
  _applyRouteDraft({ lat, lng, name:'', focus:false });
  document.getElementById('rs-name').value = '';
  _hideRouteSuggestions();
  _setRouteHint('已从地图选择坐标，正在尝试识别地点名称...');
  const placeName = await _reverseGeocode(lat, lng);
  if (requestId !== _routeDraftRequest) return;
  if (placeName) {
    document.getElementById('rs-name').value = placeName;
    _renderRouteDraftMarker(lat, lng, placeName);
    _setRouteHint('已从地图选点并识别地点，可直接添加到路线。');
  } else {
    _setRouteHint('已从地图选点，可补充地点名称后添加到路线。');
  }
}

async function _reverseGeocode(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const result = await fetch(url, { headers:{ 'Accept-Language':'zh-CN,zh;q=0.9,en;q=0.6' } }).then(r => r.json());
    const addr = result?.address || {};
    return result?.name
      || addr.attraction
      || addr.tourism
      || addr.road
      || addr.neighbourhood
      || addr.suburb
      || addr.city
      || addr.town
      || addr.village
      || '';
  } catch {
    return '';
  }
}

function _setRouteHint(text) {
  const hint = document.getElementById('route-pick-hint');
  if (hint) hint.textContent = text;
}

function _clearRouteDraft() {
  _routeDraftRequest += 1;
  document.getElementById('rs-name').value = '';
  document.getElementById('rs-lat').value = '';
  document.getElementById('rs-lng').value = '';
  _routeSuggestions = [];
  _hideRouteSuggestions();
  if (_routeMap && _routeDraftMarker) {
    _routeMap.removeLayer(_routeDraftMarker);
    _routeDraftMarker = null;
  }
  _setRouteHint('可先搜索地点候选，也可直接点击地图选点。');
}

async function _addRouteStopFromForm() {
  const name = document.getElementById('rs-name').value.trim();
  const lat = parseFloat(document.getElementById('rs-lat').value);
  const lng = parseFloat(document.getElementById('rs-lng').value);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    _setRouteHint('请先选择候选地点、点击地图，或手动填写坐标。');
    return;
  }
  const finalName = name || (await _reverseGeocode(lat, lng)) || `地点 ${(_visitData.route || []).length + 1}`;
  (_visitData.route = _visitData.route || []).push({ lat, lng, name:finalName });
  _saveVisit();
  _refreshRouteMap();
  _renderStops();
  _drawBgRoute();
  _clearRouteDraft();
}

/* ════════════════════════════════════════════
   相册 Modal（含文件夹同步）
════════════════════════════════════════════ */
async function _loadAlbum() {
  document.getElementById('album-sub').textContent = `${_visitData.title} · 照片管理`;
  await _syncFolder('photos');
  _renderAlbum();
  document.getElementById('album-input').onchange = async (e) => {
    for (const f of Array.from(e.target.files)) await _uploadPhoto(f);
    e.target.value = '';
    _renderAlbum(); _updateCounts();
  };
}

/** 扫描指定类型文件夹，同步 mediaFiles 元数据 */
async function _syncFolder(type) {
  if (!DS.hasDir()) return;
  const files   = await DS.scanMediaFolder(_cityData.name, _visitData.title, type);
  // 确定 mediaFiles 中对应的 type 字段
  const mtype   = type === 'photos' ? 'photo' : type === 'videos' ? 'video' : 'material';
  const stored  = (_visitData.mediaFiles||[]).filter(m => m.type === mtype);

  // 磁盘有但元数据没有 → 新增
  for (const f of files) {
    const exists = stored.some(s => s.filename === f.name);
    if (!exists) {
      const prefix = type === 'photos' ? 'ph' : type === 'videos' ? 'vid' : 'mat';
      const key   = DS.genId(prefix);
      const thumb = type === 'photos'
        ? await DS.makeImageThumb(f.file, 480)
        : type === 'videos'
          ? await DS.makeVideoThumb(f.file)
          : await DS.makeImageThumb(f.file, 480);
      if (thumb) DS.saveThumb(key, thumb);
      localStorage.setItem('lr_ctx_' + key, JSON.stringify({
        cityName: _cityData.name, visitTitle: _visitData.title, type, filename: f.name
      }));
      (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
        type: mtype, key,
        name: f.name, filename: f.name, size: DS.fmtSize(f.size),
        added: new Date(f.lastModified).toLocaleDateString('zh-CN')
      });
    }
  }
  // 元数据有但磁盘没有（有 filename 的条目）→ 移除
  const fileNames = new Set(files.map(f => f.name));
  _visitData.mediaFiles = (_visitData.mediaFiles||[]).filter(m => {
    if (m.type !== mtype) return true;
    if (!m.filename) return true;  // 旧 IndexedDB 条目保留
    return fileNames.has(m.filename);
  });
  _saveVisit();
}

async function _uploadPhoto(file) {
  const { key, filename } = await DS.saveMediaFile(_cityData.name, _visitData.title, 'photos', file);
  const thumb = await DS.makeImageThumb(file, 480);
  if (thumb) DS.saveThumb(key, thumb);
  (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
    type:'photo', key, name:file.name, filename, size:DS.fmtSize(file.size),
    added: new Date().toLocaleDateString('zh-CN')
  });
  _saveVisit();
}

function _renderAlbum() {
  const grid   = document.getElementById('album-grid');
  const photos = (_visitData.mediaFiles||[]).filter(m=>m.type==='photo');
  grid.innerHTML = '';
  const zone = document.createElement('div');
  zone.className = 'upload-zone';
  zone.innerHTML = '<span>📷</span><p>点击上传照片<br>支持多选</p>';
  zone.onclick = () => document.getElementById('album-input').click();
  grid.appendChild(zone);
  photos.forEach(item => {
    const thumb = DS.getThumb(item.key);
    const div = document.createElement('div');
    div.className = 'alb-item';
    div.innerHTML = `
      <img src="${thumb||''}" alt="${item.name}" />
      <div class="alb-ovl">
        <span style="font-size:.66rem;color:rgba(255,255,255,.6)">${item.name||''}</span>
        <button class="del-ph" data-key="${item.key}">删除</button>
      </div>`;
    div.querySelector('img').onclick = () => _openLightbox(thumb, item.key);
    div.querySelector('.del-ph').onclick = (e) => {
      e.stopPropagation();
      _deleteMedia(item);
      _renderAlbum(); _updateCounts();
    };
    grid.appendChild(div);
  });
}

/* ════════════════════════════════════════════
   Lightbox（滚轮缩放 + 拖动平移）
════════════════════════════════════════════ */
function _bindLightbox() {
  const lb    = document.getElementById('lightbox');
  const wrap  = document.getElementById('lb-img-wrap');
  const img   = document.getElementById('lb-img');

  document.getElementById('lb-close').onclick = _closeLightbox;
  lb.addEventListener('click', e => { if (e.target === lb || e.target === wrap) _closeLightbox(); });

  // 滚轮缩放
  wrap.addEventListener('wheel', e => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.15 : 0.87;
    _lbZoom = Math.max(0.5, Math.min(8, _lbZoom * delta));
    _applyLbTransform();
  }, { passive: false });

  // 拖动平移
  wrap.addEventListener('mousedown', e => {
    if (_lbZoom <= 1) return;
    _lbDrag.on = true;
    _lbDrag.sx = e.clientX; _lbDrag.sy = e.clientY;
    _lbDrag.px = _lbPan.x; _lbDrag.py = _lbPan.y;
    wrap.style.cursor = 'grabbing';
  });
  document.addEventListener('mousemove', e => {
    if (!_lbDrag.on) return;
    _lbPan.x = _lbDrag.px + (e.clientX - _lbDrag.sx);
    _lbPan.y = _lbDrag.py + (e.clientY - _lbDrag.sy);
    _applyLbTransform();
  });
  document.addEventListener('mouseup', () => {
    _lbDrag.on = false;
    if (document.getElementById('lightbox').classList.contains('active'))
      wrap.style.cursor = _lbZoom > 1 ? 'grab' : 'zoom-in';
  });

  // 双击重置
  wrap.addEventListener('dblclick', () => {
    _lbZoom = 1; _lbPan = { x:0, y:0 };
    _applyLbTransform();
  });

  // 触摸捏合缩放
  let _t0 = null, _tDist = 0, _tZoom0 = 1;
  wrap.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      _t0    = e.touches;
      _tDist = Math.hypot(e.touches[0].clientX-e.touches[1].clientX, e.touches[0].clientY-e.touches[1].clientY);
      _tZoom0 = _lbZoom;
    }
  });
  wrap.addEventListener('touchmove', e => {
    if (e.touches.length !== 2 || !_t0) return;
    e.preventDefault();
    const d = Math.hypot(e.touches[0].clientX-e.touches[1].clientX, e.touches[0].clientY-e.touches[1].clientY);
    _lbZoom = Math.max(0.5, Math.min(8, _tZoom0 * (d / _tDist)));
    _applyLbTransform();
  }, { passive:false });

  // ESC 关闭
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (document.getElementById('lightbox').classList.contains('active')) _closeLightbox();
    }
  });
}

function _openLightbox(thumbSrc, key) {
  _lbZoom = 1; _lbPan = { x:0, y:0 };
  const img = document.getElementById('lb-img');
  const wrap = document.getElementById('lb-img-wrap');
  img.src = thumbSrc || '';
  img.style.transform = '';
  wrap.style.cursor = 'zoom-in';
  document.getElementById('lightbox').classList.add('active');
  DS.getBlob(key).then(blob => {
    if (blob) img.src = URL.createObjectURL(blob);
  }).catch(()=>{});
}

function _closeLightbox() {
  const img = document.getElementById('lb-img');
  if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
  img.src = '';
  document.getElementById('lightbox').classList.remove('active');
}

function _applyLbTransform() {
  const img  = document.getElementById('lb-img');
  const wrap = document.getElementById('lb-img-wrap');
  img.style.transform = `translate(${_lbPan.x}px,${_lbPan.y}px) scale(${_lbZoom})`;
  wrap.style.cursor = _lbZoom > 1 ? (_lbDrag.on ? 'grabbing' : 'grab') : 'zoom-in';
}

/* ════════════════════════════════════════════
   开销 Modal
════════════════════════════════════════════ */
function _loadExpense() {
  document.getElementById('expense-sub').textContent = `${_visitData.title} · 开销管理`;
  _renderExpense();
  document.getElementById('exp-add').onclick = () => {
    const cat = document.getElementById('exp-cat-in').value.trim();
    const amt = parseFloat(document.getElementById('exp-amt-in').value);
    if (!cat || isNaN(amt) || amt <= 0) return;
    (_visitData.expenses = _visitData.expenses||{}).breakdown = _visitData.expenses.breakdown||{};
    _visitData.expenses.breakdown[cat] = (_visitData.expenses.breakdown[cat]||0) + amt;
    _visitData.expenses.total = Object.values(_visitData.expenses.breakdown).reduce((a,b)=>a+b,0);
    _saveVisit(); _renderExpense();
    document.getElementById('exp-cat-in').value = '';
    document.getElementById('exp-amt-in').value = '';
  };
}

function _renderExpense() {
  const bd      = ((_visitData.expenses||{}).breakdown)||{};
  const entries = Object.entries(bd);
  const total   = entries.reduce((a,[,v])=>a+v,0);
  document.getElementById('exp-total').textContent = `¥${total.toLocaleString()}`;
  document.getElementById('expense-sub').textContent = `${_visitData.title} · ¥${total.toLocaleString()}`;

  const ctx = document.getElementById('expense-chart');
  if (_expChart) { _expChart.destroy(); _expChart = null; }
  if (entries.length) {
    _expChart = new Chart(ctx, {
      type:'doughnut',
      data:{
        labels: entries.map(([k])=>k),
        datasets:[{ data:entries.map(([,v])=>v),
          backgroundColor:entries.map((_,i)=>EXP_COLORS[i%EXP_COLORS.length]),
          borderWidth:2, borderColor:'rgba(12,18,44,.9)' }]
      },
      options:{ plugins:{legend:{display:false}}, cutout:'68%', animation:{duration:500} }
    });
  }

  const list = document.getElementById('exp-list');
  list.innerHTML = '';
  entries.forEach(([cat, amt], i) => {
    const pct   = total > 0 ? (amt/total*100).toFixed(1) : 0;
    const color = EXP_COLORS[i % EXP_COLORS.length];
    const row   = document.createElement('div');
    row.className = 'exp-row';
    row.innerHTML = `
      <div class="exp-dot" style="background:${color}"></div>
      <input class="exp-cat-in" value="${cat}" data-orig="${cat}" />
      <div class="exp-bar-w"><div class="exp-bar-f" style="width:${pct}%;background:${color}"></div></div>
      <input class="exp-amt-in" value="${amt}" type="number" min="0" />
      <span style="font-size:.68rem;color:rgba(255,255,255,.28)">${pct}%</span>
      <button class="btn-s d" style="padding:3px 7px;font-size:.68rem" data-de="${cat}">×</button>`;
    row.querySelector('.exp-amt-in').onchange = (e) => {
      const v = parseFloat(e.target.value);
      if (isNaN(v)||v<0) return;
      _visitData.expenses.breakdown[cat] = v;
      _visitData.expenses.total = Object.values(_visitData.expenses.breakdown).reduce((a,b)=>a+b,0);
      _saveVisit(); _renderExpense();
    };
    row.querySelector('.exp-cat-in').onblur = (e) => {
      const nk = e.target.value.trim(), ok = e.target.dataset.orig;
      if (!nk||nk===ok) return;
      const v = _visitData.expenses.breakdown[ok];
      delete _visitData.expenses.breakdown[ok];
      _visitData.expenses.breakdown[nk] = v;
      _saveVisit(); _renderExpense();
    };
    row.querySelector('[data-de]').onclick = () => {
      delete _visitData.expenses.breakdown[cat];
      _visitData.expenses.total = Object.values(_visitData.expenses.breakdown).reduce((a,b)=>a+b,0);
      _saveVisit(); _renderExpense(); _updateCounts();
    };
    list.appendChild(row);
  });
}

/* ════════════════════════════════════════════
   视频 Modal（含文件夹同步）
════════════════════════════════════════════ */
async function _loadVideo() {
  document.getElementById('video-sub').textContent = `${_visitData.title} · 视频管理`;
  await _syncFolder('videos');
  _renderVideoGrid();
  document.getElementById('video-input').onchange = async (e) => {
    for (const f of Array.from(e.target.files)) await _uploadVideo(f);
    e.target.value = '';
    _renderVideoGrid(); _updateCounts();
  };
}

async function _uploadVideo(file) {
  const { key, filename } = await DS.saveMediaFile(_cityData.name, _visitData.title, 'videos', file);
  const thumb = await DS.makeVideoThumb(file);
  if (thumb) DS.saveThumb(key, thumb);
  (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
    type:'video', key, name:file.name, filename, size:DS.fmtSize(file.size),
    added: new Date().toLocaleDateString('zh-CN')
  });
  _saveVisit();
}

function _renderVideoGrid() {
  const grid   = document.getElementById('video-grid');
  const videos = (_visitData.mediaFiles||[]).filter(m=>m.type==='video');
  grid.innerHTML = '';
  const addCard = document.createElement('div');
  addCard.className = 'vid-add-card';
  addCard.innerHTML = '<span>🎬</span><p>点击上传视频</p>';
  addCard.onclick = () => document.getElementById('video-input').click();
  grid.appendChild(addCard);
  videos.forEach(item => {
    const thumb = DS.getThumb(item.key);
    const card  = document.createElement('div');
    card.className = 'vid-card';
    card.innerHTML = `
      <div class="vid-thumb">
        ${thumb ? `<img src="${thumb}" alt="${item.name}"/>` : '<div class="vid-no-thumb">▶</div>'}
        <div class="vid-play-btn"><div class="play-circ">▶</div></div>
      </div>
      <div class="vid-info">
        <div class="vid-title">${item.name}<button class="vid-del" data-key="${item.key}">🗑</button></div>
        <div class="vid-meta">${item.size||''} · ${item.added||''}</div>
      </div>`;
    card.querySelector('.vid-play-btn').onclick = () => _playVideo(item.key, item.name);
    card.querySelector('.vid-del').onclick = (e) => {
      e.stopPropagation();
      _deleteMedia(item);
      _renderVideoGrid(); _updateCounts();
    };
    grid.appendChild(card);
  });
}

function _initVideoPlayer() {
  document.getElementById('vp-close').onclick = _closeVideoPlayer;
}

async function _playVideo(key, title) {
  const overlay = document.getElementById('vp-overlay');
  const vid     = document.getElementById('vp-video');
  document.getElementById('vp-title').textContent = title || '';
  vid.src = '';
  overlay.classList.add('active');
  const blob = await DS.getBlob(key);
  if (blob) { vid.src = URL.createObjectURL(blob); vid.play().catch(()=>{}); }
  else { alert('视频加载失败'); overlay.classList.remove('active'); }
}

function _closeVideoPlayer() {
  const vid = document.getElementById('vp-video');
  vid.pause();
  if (vid.src.startsWith('blob:')) URL.revokeObjectURL(vid.src);
  vid.src = '';
  document.getElementById('vp-overlay').classList.remove('active');
}

/* ════════════════════════════════════════════
   通用删除媒体文件（同步磁盘 + metadata）
════════════════════════════════════════════ */
function _deleteMedia(item) {
  // 删磁盘文件
  if (item.filename && DS.hasDir()) {
    const typeMap = { photo:'photos', video:'videos', material:'materials' };
    DS.deleteMediaFile(_cityData.name, _visitData.title, typeMap[item.type]||'photos', item.filename);
  }
  DS.deleteBlob(item.key);
  DS.deleteThumb(item.key);
  _visitData.mediaFiles = (_visitData.mediaFiles||[]).filter(m=>m.key!==item.key);
  _saveVisit();
}

/* ════════════════════════════════════════════
   素材墙 Modal
════════════════════════════════════════════ */
async function _loadMaterials() {
  document.getElementById('mat-sub').textContent = `${_visitData.title} · 游记与配图`;
  await _syncFolder('materials');
  _renderMatWall();
  _closeMdEditor({ resetForm:false });

  document.getElementById('mat-add-note').onclick = () => {
    _mdEditId = null; _mdNoteColor = NOTE_COLORS[0];
    document.getElementById('md-note-title').value = '';
    document.getElementById('md-textarea').value   = '';
    document.getElementById('md-preview').innerHTML = '';
    _buildMdColorRow();
    _showMdEditor();
  };

  document.getElementById('mat-add-photo').onclick = () =>
    document.getElementById('mat-img-input').click();

  document.getElementById('mat-img-input').onchange = async (e) => {
    for (const f of Array.from(e.target.files)) {
      const { key, filename } = await DS.saveMediaFile(_cityData.name, _visitData.title, 'materials', f);
      const thumb = await DS.makeImageThumb(f, 600);
      if (thumb) DS.saveThumb(key, thumb);
      (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
        type:'material', key, name:f.name, filename, size:DS.fmtSize(f.size),
        added: new Date().toLocaleDateString('zh-CN')
      });
    }
    e.target.value = '';
    _saveVisit(); _renderMatWall();
  };
}

function _renderMatWall() {
  const wall = document.getElementById('mat-wall');
  wall.innerHTML = '';

  (_visitData.notes||[]).forEach(note => {
    const div = document.createElement('div');
    div.className = 'mat-note';
    div.style.background = note.color || NOTE_COLORS[0];
    const mdHtml = _renderMd(note.content||'');
    div.innerHTML = `
      <button class="mat-del-btn" data-dn="${note.id}">×</button>
      ${note.title ? `<strong style="font-size:.83rem;color:#333;display:block;margin-bottom:5px">${note.title}</strong>` : ''}
      <div class="md-rendered">${mdHtml}</div>
      <div style="font-size:.6rem;color:rgba(0,0,0,.3);margin-top:6px">${note.created||''}</div>`;
    div.onclick = (e) => { if (e.target.dataset.dn) return; _editNote(note.id); };
    div.querySelector('[data-dn]').onclick = (e) => {
      e.stopPropagation();
      _visitData.notes = (_visitData.notes||[]).filter(n=>n.id!==note.id);
      if (DS.hasDir()) DS.deleteNoteFile(_cityData.name, _visitData.title, note.id);
      _saveVisit(); _renderMatWall();
    };
    wall.appendChild(div);
  });

  (_visitData.mediaFiles||[]).filter(m=>m.type==='material').forEach(item => {
    const thumb = DS.getThumb(item.key);
    if (!thumb) return;
    const div = document.createElement('div');
    div.className = 'mat-item';
    div.innerHTML = `<img src="${thumb}" alt="${item.name}" /><button class="mat-del-btn" data-dk="${item.key}">×</button>`;
    div.querySelector('img').onclick = () => _openLightbox(thumb, item.key);
    div.querySelector('[data-dk]').onclick = (e) => {
      e.stopPropagation(); _deleteMedia(item); _renderMatWall();
    };
    wall.appendChild(div);
  });
}

/* ════════════════════════════════════════════
   Markdown 编辑器（含图片插入）
════════════════════════════════════════════ */
function _setupMarkedRenderer() {
  if (typeof marked === 'undefined') return;
  // IMKEY/VKEY 由 _renderMd 预处理，此处仅保留通用图片安全兜底
  marked.use({ breaks: true });
}

function _renderMd(src) {
  if (!src) return '';
  // 直接预处理 IMKEY: 和 VKEY: token，使预览和展示墙都能正确显示图片/视频
  const processed = src
    .replace(/!\[([^\]]*)\]\(IMKEY:([\w-]+)\)/g, (_, alt, key) => {
      const thumb = DS.getThumb(key);
      return thumb
        ? `<img src="${thumb}" alt="${alt||''}" style="max-width:100%;border-radius:6px;margin:4px 0;display:block">`
        : `<span style="display:inline-block;background:#eee;border-radius:4px;padding:3px 8px;font-size:.8em">📷 ${alt||key}</span>`;
    })
    .replace(/!\[([^\]]*)\]\(VKEY:([\w-]+)\)/g, (_, alt, key) => {
      const thumb = DS.getThumb(key);
      const label = alt || '视频';
      return thumb
        ? `<div data-vkey="${key}" style="display:inline-block;cursor:pointer;position:relative;max-width:100%;border-radius:8px;overflow:hidden;margin:4px 0"><img src="${thumb}" alt="${label}" style="display:block;max-width:100%;border-radius:8px"><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.3)"><div style="width:36px;height:36px;background:rgba(255,255,255,.85);border-radius:50%;display:flex;align-items:center;justify-content:center">▶</div></div></div>`
        : `<div data-vkey="${key}" style="display:inline-flex;align-items:center;gap:6px;background:#eee;border-radius:5px;padding:6px 12px;cursor:pointer;font-size:.8em">▶ ${label}</div>`;
    });
  if (typeof marked === 'undefined') return processed.replace(/\n/g, '<br>');
  try { return marked.parse(processed); } catch { return processed.replace(/\n/g, '<br>'); }
}

function _editNote(noteId) {
  const note = (_visitData.notes||[]).find(n=>n.id===noteId);
  if (!note) return;
  _mdEditId    = noteId;
  _mdNoteColor = note.color || NOTE_COLORS[0];
  document.getElementById('md-note-title').value = note.title || '';
  document.getElementById('md-textarea').value   = note.content || '';
  _buildMdColorRow();
  _showMdEditor();
}

function _buildMdColorRow() {
  const el = document.getElementById('md-color-row');
  el.innerHTML = NOTE_COLORS.map(c =>
    `<div class="md-color-dot${c===_mdNoteColor?' sel':''}" style="background:${c}" data-c="${c}"></div>`
  ).join('');
  el.querySelectorAll('.md-color-dot').forEach(dot => {
    dot.onclick = () => {
      _mdNoteColor = dot.dataset.c;
      el.querySelectorAll('.md-color-dot').forEach(d=>d.classList.remove('sel'));
      dot.classList.add('sel');
    };
  });
}

function _showMdEditor() {
  const panel = document.getElementById('modal-materials');
  panel.classList.add('editing-note');
  _setMdTab('write');
  _renderMdPreview();
  const ta = document.getElementById('md-textarea');
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function _closeMdEditor({ resetForm = false } = {}) {
  const panel = document.getElementById('modal-materials');
  if (panel) panel.classList.remove('editing-note');
  clearTimeout(_mdPreviewTimer);
  if (resetForm) {
    _mdEditId = null;
    _mdNoteColor = NOTE_COLORS[0];
    document.getElementById('md-note-title').value = '';
    document.getElementById('md-textarea').value = '';
    document.getElementById('md-preview').innerHTML = '';
  }
}

function _setMdTab(tab) {
  const finalTab = tab === 'preview' ? 'preview' : 'write';
  document.querySelectorAll('.md-tab-btn[data-md-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mdTab === finalTab);
  });
  document.getElementById('md-write-pane').classList.toggle('active', finalTab === 'write');
  document.getElementById('md-preview-pane').classList.toggle('active', finalTab === 'preview');
  if (finalTab === 'preview') _renderMdPreview();
}

function _renderMdPreview() {
  const prev = document.getElementById('md-preview');
  const ta = document.getElementById('md-textarea');
  prev.innerHTML = `<div class="md-rendered">${_renderMd(ta.value)}</div>`;
}

function _bindMdEditor() {
  const ta = document.getElementById('md-textarea');
  ta.oninput = () => {
    clearTimeout(_mdPreviewTimer);
    _mdPreviewTimer = setTimeout(() => {
      _renderMdPreview();
    }, 220);
  };

  document.querySelectorAll('.md-fmt-btn[data-fmt]').forEach(btn => {
    btn.onclick = () => _applyFormat(btn.dataset.fmt);
  });
  document.querySelectorAll('.md-tab-btn[data-md-tab]').forEach(btn => {
    btn.onclick = () => _setMdTab(btn.dataset.mdTab);
  });

  document.getElementById('md-back').onclick = () => _closeMdEditor({ resetForm:false });
  document.getElementById('md-cancel').onclick = () => _closeMdEditor({ resetForm:false });
  document.getElementById('md-insert-img').onclick = _openImgPicker;
  document.getElementById('md-insert-vid').onclick = _openVidPicker;
  document.getElementById('md-save').onclick = async () => {
    const title = document.getElementById('md-note-title').value.trim();
    const content = ta.value;
    if (!content.trim() && !title) {
      _closeMdEditor({ resetForm:true });
      return;
    }
    _syncMdMedia(content);
    if (_mdEditId) {
      const note = (_visitData.notes||[]).find(n => n.id === _mdEditId);
      if (note) {
        note.title = title;
        note.content = content;
        note.color = _mdNoteColor;
      }
      if (DS.hasDir()) await DS.saveNoteFile(_cityData.name, _visitData.title, _mdEditId, content);
    } else {
      const id = DS.genId('note');
      (_visitData.notes = _visitData.notes||[]).push({
        id,
        title,
        content,
        color:_mdNoteColor,
        created:new Date().toLocaleDateString('zh-CN')
      });
      if (DS.hasDir()) await DS.saveNoteFile(_cityData.name, _visitData.title, id, content);
    }
    _saveVisit();
    _closeMdEditor({ resetForm:true });
    _renderMatWall();
  };
}

function _applyFormat(fmt) {
  const ta  = document.getElementById('md-textarea');
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd) || '文字';
  const start = ta.selectionStart;
  let ins = '';
  if (fmt === 'bold')   ins = `**${sel}**`;
  else if (fmt === 'italic') ins = `*${sel}*`;
  else if (fmt === 'h')      ins = `# ${sel}`;
  else if (fmt === 'ul')     ins = `- ${sel}`;
  else if (fmt === 'quote')  ins = `> ${sel}`;
  else if (fmt === 'hr')     ins = `---`;
  ta.value = ta.value.slice(0, start) + ins + ta.value.slice(ta.selectionEnd);
  ta.selectionStart = ta.selectionEnd = start + ins.length;
  ta.focus();
  ta.dispatchEvent(new Event('input'));
}

function _syncMdMedia(content) {
  // 扫描 md 内容中的 IMKEY: 和 VKEY:，确保对应 key 存在于 mediaFiles
  // 只处理已有缩略图的有效 key（防止创建空白占位条目）
  const imKeys  = [...content.matchAll(/!\[([^\]]*)\]\(IMKEY:([\w-]+)\)/g)].map(m=>m[2]);
  const vidKeys = [...content.matchAll(/!\[([^\]]*)\]\(VKEY:([\w-]+)\)/g)].map(m=>m[2]);
  const allKeys = new Set((_visitData.mediaFiles||[]).map(m=>m.key));
  imKeys.forEach(k => {
    if (allKeys.has(k)) return;
    if (!DS.getThumb(k)) return;  // 没有缩略图说明是无效引用
    const ctx = localStorage.getItem('lr_ctx_' + k);
    const meta = ctx ? JSON.parse(ctx) : null;
    (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
      type:'photo', key:k,
      name: meta?.filename || k,
      filename: meta?.filename || '',
      added: new Date().toLocaleDateString('zh-CN')
    });
    allKeys.add(k);
  });
  vidKeys.forEach(k => {
    if (allKeys.has(k)) return;
    if (!DS.getThumb(k)) return;
    const ctx = localStorage.getItem('lr_ctx_' + k);
    const meta = ctx ? JSON.parse(ctx) : null;
    (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
      type:'video', key:k,
      name: meta?.filename || k,
      filename: meta?.filename || '',
      added: new Date().toLocaleDateString('zh-CN')
    });
    allKeys.add(k);
  });
}

/* ── Markdown 图片选择器 ── */
function _openImgPicker() {
  const grid   = document.getElementById('mip-grid');
  const photos = (_visitData.mediaFiles||[]).filter(m=>m.type==='photo'||m.type==='material');
  grid.innerHTML = '';

  // 上传新图片
  const uploadCard = document.createElement('div');
  uploadCard.className = 'mip-upload';
  uploadCard.innerHTML = '<span class="icon">📤</span>上传新图片';
  uploadCard.onclick = () => document.getElementById('mip-new-input').click();
  grid.appendChild(uploadCard);

  // 现有照片
  photos.forEach(item => {
    const thumb = DS.getThumb(item.key);
    if (!thumb) return;
    const div = document.createElement('div');
    div.className = 'mip-photo';
    div.innerHTML = `<img src="${thumb}" alt="${item.name}" />`;
    div.onclick = () => { _insertImgInMd(item.key, item.name); _closeImgPicker(); };
    grid.appendChild(div);
  });

  document.getElementById('md-img-picker-overlay').classList.add('active');

  // 上传新图片处理
  document.getElementById('mip-new-input').onchange = async (e) => {
    for (const f of Array.from(e.target.files)) {
      // 保存到 photos 文件夹（与相册共用）
      const { key, filename } = await DS.saveMediaFile(_cityData.name, _visitData.title, 'photos', f);
      const thumb = await DS.makeImageThumb(f, 480);
      if (thumb) DS.saveThumb(key, thumb);
      (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
        type:'photo', key, name:f.name, filename, size:DS.fmtSize(f.size),
        added: new Date().toLocaleDateString('zh-CN')
      });
      _saveVisit();
      _insertImgInMd(key, f.name);
    }
    e.target.value = '';
    _closeImgPicker();
  };
}

function _closeImgPicker() {
  document.getElementById('md-img-picker-overlay').classList.remove('active');
}

function _insertImgInMd(key, name) {
  const ta  = document.getElementById('md-textarea');
  const ins = `![${name}](IMKEY:${key})`;
  const pos = ta.selectionStart;
  ta.value  = ta.value.slice(0, pos) + ins + ta.value.slice(ta.selectionEnd);
  ta.selectionStart = ta.selectionEnd = pos + ins.length;
  ta.focus();
  ta.dispatchEvent(new Event('input'));
}

/* ── Markdown 视频选择器 ── */
function _openVidPicker() {
  const grid   = document.getElementById('mvp-grid');
  const videos = (_visitData.mediaFiles||[]).filter(m=>m.type==='video');
  // 保留上传按钮，清空其他
  grid.innerHTML = '';
  const uploadCard = document.createElement('label');
  uploadCard.className = 'mip-upload';
  uploadCard.innerHTML = '<span class="icon">📂</span>上传新视频<input id="mvp-new-input" type="file" accept="video/*" multiple style="display:none" />';
  grid.appendChild(uploadCard);

  videos.forEach(item => {
    const thumb = DS.getThumb(item.key);
    const div = document.createElement('div');
    div.className = 'mip-photo';
    if (thumb) {
      div.innerHTML = `<img src="${thumb}" alt="${item.name}" />`;
    } else {
      div.innerHTML = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:1.5rem;background:#222;border-radius:8px">▶</div>`;
    }
    div.onclick = () => { _insertVidInMd(item.key, item.name); _closeVidPicker(); };
    grid.appendChild(div);
  });

  document.getElementById('md-vid-picker-overlay').classList.add('active');

  document.getElementById('mvp-new-input').onchange = async (e) => {
    for (const f of Array.from(e.target.files)) {
      const { key, filename } = await DS.saveMediaFile(_cityData.name, _visitData.title, 'videos', f);
      const thumb = await DS.makeVideoThumb(f);
      if (thumb) DS.saveThumb(key, thumb);
      (_visitData.mediaFiles = _visitData.mediaFiles||[]).push({
        type:'video', key, name:f.name, filename, size:DS.fmtSize(f.size),
        added: new Date().toLocaleDateString('zh-CN')
      });
      _saveVisit();
      _insertVidInMd(key, f.name);
    }
    e.target.value = '';
    _closeVidPicker();
  };
}

function _closeVidPicker() {
  document.getElementById('md-vid-picker-overlay').classList.remove('active');
}

function _insertVidInMd(key, name) {
  const ta  = document.getElementById('md-textarea');
  const ins = `![${name}](VKEY:${key})`;
  const pos = ta.selectionStart;
  ta.value  = ta.value.slice(0, pos) + ins + ta.value.slice(ta.selectionEnd);
  ta.selectionStart = ta.selectionEnd = pos + ins.length;
  ta.focus();
  ta.dispatchEvent(new Event('input'));
}

function _handleBackAction() {
  const imgPicker = document.getElementById('md-img-picker-overlay');
  if (imgPicker?.classList.contains('active')) {
    _closeImgPicker();
    return true;
  }

  const vidPicker = document.getElementById('md-vid-picker-overlay');
  if (vidPicker?.classList.contains('active')) {
    _closeVidPicker();
    return true;
  }

  const videoOverlay = document.getElementById('vp-overlay');
  if (videoOverlay?.classList.contains('active')) {
    _closeVideoPlayer();
    return true;
  }

  const lightbox = document.getElementById('lightbox');
  if (lightbox?.classList.contains('active')) {
    _closeLightbox();
    return true;
  }

  const materialsPanel = document.getElementById('modal-materials');
  if (materialsPanel?.classList.contains('editing-note')) {
    _closeMdEditor({ resetForm:false });
    return true;
  }

  const overlay = document.getElementById('modal-overlay');
  if (overlay?.classList.contains('active')) {
    _closeModal();
    return true;
  }

  window.location.href = 'index.html';
  return true;
}

function _handleConfirmAction(target) {
  if (target instanceof HTMLElement && (target.tagName === 'TEXTAREA' || target.isContentEditable)) return false;
  if (target instanceof HTMLElement && target.closest('button, a, [role="button"]')) return false;

  const imgPicker = document.getElementById('md-img-picker-overlay');
  if (imgPicker?.classList.contains('active')) {
    const first = document.querySelector('#mip-grid .mip-photo');
    if (first) {
      first.click();
      return true;
    }
    return false;
  }

  const vidPicker = document.getElementById('md-vid-picker-overlay');
  if (vidPicker?.classList.contains('active')) {
    const first = document.querySelector('#mvp-grid .mip-photo');
    if (first) {
      first.click();
      return true;
    }
    return false;
  }

  const materialsPanel = document.getElementById('modal-materials');
  if (materialsPanel?.classList.contains('editing-note')) {
    if (target instanceof HTMLElement && target.closest('#md-note-title')) return false;
    document.getElementById('md-save')?.click();
    return true;
  }

  const routeModal = document.getElementById('modal-route');
  if (routeModal?.classList.contains('active')) {
    const routeSuggestList = document.getElementById('route-suggest-list');
    if (routeSuggestList?.classList.contains('show')) {
      const first = routeSuggestList.querySelector('.route-suggest-item');
      if (first) {
        first.click();
        return true;
      }
    }
    const routeAddBtn = document.getElementById('rs-add');
    if (routeAddBtn) {
      routeAddBtn.click();
      return true;
    }
  }

  const expenseModal = document.getElementById('modal-expense');
  if (expenseModal?.classList.contains('active')) {
    document.getElementById('exp-add')?.click();
    return true;
  }

  return false;
}

function _bindCommonShortcuts() {
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;

    if (e.key === 'Escape') {
      _handleBackAction();
      e.preventDefault();
      return;
    }

    if (e.key === 'Backspace') {
      if (_isEditableTarget(e.target)) return;
      _handleBackAction();
      e.preventDefault();
      return;
    }

    if (e.key === 'Enter') {
      if (_handleConfirmAction(e.target)) e.preventDefault();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('click', e => {
    const inSearch = e.target.closest('.route-search-wrap');
    if (!inSearch) _hideRouteSuggestions();
  });
  document.getElementById('mip-close').onclick = _closeImgPicker;
  document.getElementById('md-img-picker-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) _closeImgPicker();
  });
  document.getElementById('mvp-close').onclick = _closeVidPicker;
  document.getElementById('md-vid-picker-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) _closeVidPicker();
  });
  document.getElementById('vp-overlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) _closeVideoPlayer();
  });
  // 素材墙中点击视频占位块
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-vkey]');
    if (el) {
      const key  = el.dataset.vkey;
      const name = el.querySelector('img')?.alt || '视频';
      _playVideo(key, name);
    }
  });
});

/* ─── 启动 ─── */
window.addEventListener('DOMContentLoaded', init);
