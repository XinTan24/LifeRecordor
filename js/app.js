/* app.js — LifeRecordor 主页地图逻辑（平面世界地图版）
   依赖: Leaflet / localforage / datastore.js
*/
'use strict';

const PIN_COLORS = [
  'linear-gradient(135deg,#4facfe,#00f2fe)',
  'linear-gradient(135deg,#f093fb,#f5576c)',
  'linear-gradient(135deg,#43e97b,#38f9d7)',
  'linear-gradient(135deg,#fa709a,#fee140)',
  'linear-gradient(135deg,#a18cd1,#fbc2eb)',
  'linear-gradient(135deg,#ffecd2,#fcb69f)',
];
const COLOR_HEX = ['#4facfe','#f093fb','#43e97b','#fa709a','#a18cd1','#fcb69f'];

let _map        = null;
let _miniMap    = null;
let _miniMarker = null;
let _selColor   = COLOR_HEX[0];
let _markers    = new Map();   // cityId → L.Marker
let _cluster    = null;        // L.MarkerClusterGroup
let _searchTimer = null;

function _isEditableTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return target.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function _isButtonLikeTarget(target) {
  return target instanceof HTMLElement && !!target.closest('button, a, [role="button"]');
}

function _isDirDialogVisible() {
  const dialog = document.getElementById('dir-dialog');
  return !!dialog && getComputedStyle(dialog).display !== 'none';
}

function _closeDirDialog() {
  const dialog = document.getElementById('dir-dialog');
  if (!dialog) return;
  dialog.style.display = 'none';
  _updateDirDisplay();
}

function _handleBackAction() {
  const results = document.getElementById('am-results');
  if (results?.classList.contains('show')) {
    results.classList.remove('show');
    return true;
  }
  const addModal = document.getElementById('add-modal');
  if (addModal?.classList.contains('open')) {
    _closeAddModal();
    return true;
  }
  if (_isDirDialogVisible()) {
    _closeDirDialog();
    return true;
  }
  if (_map) {
    _map.closePopup();
  }
  return false;
}

function _handleConfirmAction(target) {
  if (target instanceof HTMLElement && (target.tagName === 'TEXTAREA' || target.isContentEditable)) return false;
  if (_isButtonLikeTarget(target)) return false;

  const addModal = document.getElementById('add-modal');
  if (addModal?.classList.contains('open')) {
    const results = document.getElementById('am-results');
    const locationInput = document.getElementById('am-location');
    if (target === locationInput && results?.classList.contains('show')) {
      const first = results.querySelector('.am-result-item');
      if (first) {
        first.click();
        return true;
      }
    }
    _submitAddMemory();
    return true;
  }

  if (_isDirDialogVisible()) {
    const primary = document.getElementById('dlg-primary');
    const skip = document.getElementById('dlg-skip');
    if (primary && getComputedStyle(primary).display !== 'none') primary.click();
    else skip?.click();
    return true;
  }

  return false;
}

function _bindCommonShortcuts() {
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;

    if (e.key === 'Escape') {
      if (_handleBackAction()) e.preventDefault();
      return;
    }

    if (e.key === 'Backspace') {
      if (_isEditableTarget(e.target)) return;
      if (_handleBackAction()) e.preventDefault();
      return;
    }

    if (e.key === 'Enter') {
      if (_handleConfirmAction(e.target)) e.preventDefault();
    }
  });
}

/* ══════════════════════════════════════════════
   入口
══════════════════════════════════════════════ */
async function init() {
  await DS.init();
  _initMap();
  _renderPins();
  _renderRecentPanel();
  await _checkDirDialog();
  _bindTopBar();
  _initAddModal();
  _bindCommonShortcuts();
}

/* ══════════════════════════════════════════════
   平面地图初始化
══════════════════════════════════════════════ */
function _initMap() {
  // 以最近出游城市为中心
  const cities = DS.getCities();
  let clat = 35, clng = 105, zoom = 5;
  if (cities.length) {
    const latest = cities.slice().sort((a, b) =>
      (b.lastVisit || '').localeCompare(a.lastVisit || '')
    )[0];
    if (latest?.lat && latest?.lng) { clat = latest.lat; clng = latest.lng; zoom = 8; }
  }

  _map = L.map('map', {
    center: [clat, clng], zoom,
    zoomControl: true, attributionControl: true
  });

  // CartoDB Positron（浅色，有中文标注）
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
    subdomains: 'abcd', maxZoom: 19,
    attribution: '© <a href="https://carto.com">CARTO</a> © <a href="https://openstreetmap.org">OSM</a>'
  }).addTo(_map);
}

/* ══════════════════════════════════════════════
   图钉渲染
══════════════════════════════════════════════ */
function _renderPins() {
  if (_cluster) {
    _cluster.clearLayers();
  } else {
    _cluster = L.markerClusterGroup({
      maxClusterRadius: 55,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: function(cluster) {
        const count = cluster.getChildCount();
        return L.divIcon({
          html: `<div class="lr-cluster"><span>${count > 99 ? '99+' : count}</span></div>`,
          className: '', iconSize: [42, 42], iconAnchor: [21, 21]
        });
      }
    });
    _map.addLayer(_cluster);
  }
  _markers.clear();
  DS.getCities().forEach(city => { if (city.lat && city.lng) _addPin(city); });
}

function _addPin(city) {
  const color = city.coverColor || COLOR_HEX[0];
  const count = city.memoriesCount || 1;
  const icon = L.divIcon({
    html: `<div class="lr-pin">
      <div class="ph" style="background:${color}">
        <span class="num">${count > 9 ? '9+' : count}</span>
      </div>
      <div class="pt"></div>
    </div>`,
    className: '', iconSize: [32, 42], iconAnchor: [16, 42]
  });

  const marker = L.marker([city.lat, city.lng], { icon, title: city.name });
  _markers.set(city.id, marker);
  if (_cluster) _cluster.addLayer(marker); else marker.addTo(_map);

  // 悬浮展示旅程列表
  const popup = L.popup({
    className: 'lr-popup', closeButton: false,
    offset: [0, -42], maxWidth: 270, autoPan: false
  });

  let _popTimeout = null;
  marker.on('mouseover', () => {
    clearTimeout(_popTimeout);
    popup.setContent(_buildPopup(city));
    marker.bindPopup(popup).openPopup();
  });
  marker.on('mouseout', () => {
    _popTimeout = setTimeout(() => {
      const el = document.querySelector('.lr-popup');
      if (!el || !el.matches(':hover')) marker.closePopup();
    }, 280);
  });
  marker.on('popupopen', () => {
    setTimeout(() => {
      document.querySelectorAll('.pop-trip[data-cid]').forEach(el => {
        el.addEventListener('click', (e) => {
          if (e.target.classList.contains('pop-del-trip')) return;
          window.location.href = `city.html?city=${el.dataset.cid}&visit=${el.dataset.vid}`;
        });
      });
      // 删除单条旅程
      document.querySelectorAll('.pop-del-trip[data-vid]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const vTitle = DS.getVisit(btn.dataset.cid, btn.dataset.vid)?.title || '此旅程';
          if (!confirm(`确定删除「${vTitle}」？`)) return;
          await DS.deleteVisitCascade(btn.dataset.cid, btn.dataset.vid);
          const updated = DS.getCity(btn.dataset.cid);
          marker.closePopup();
          if (_markers.has(city.id)) {
            const old = _markers.get(city.id);
            if (_cluster) _cluster.removeLayer(old); else _map.removeLayer(old);
            _markers.delete(city.id);
          }
          if (updated?.visits?.length) {
            _addPin(updated);
          } else {
            await DS.deleteCityCascade(btn.dataset.cid);
          }
          _renderRecentPanel();
        });
      });
      const addBtn = document.querySelector('.pop-add[data-cid]');
      if (addBtn) addBtn.addEventListener('click', () => {
        marker.closePopup();
        _openAddModalForCity(city);
      });

      // popup 内鼠标停留时保持打开
      const popEl = document.querySelector('.lr-popup');
      if (popEl) {
        popEl.addEventListener('mouseenter', () => clearTimeout(_popTimeout));
        popEl.addEventListener('mouseleave', () => { marker.closePopup(); });
      }
    }, 50);
  });
}

function _buildPopup(city) {
  const visits = (city.visits || []).slice().sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  );
  const tripsHtml = visits.map(v => `
    <div class="pop-trip" data-cid="${city.id}" data-vid="${v.id}">
      <div class="pop-trip-inner">
        <div class="pop-trip-title">${v.title || '未命名旅程'}</div>
        <div class="pop-trip-meta">${v.date || '—'}${v.duration ? ' · ' + v.duration + '天' : ''}</div>
      </div>
      <button class="pop-del-trip" data-cid="${city.id}" data-vid="${v.id}" title="删除此旅程">×</button>
    </div>`).join('');

  return `<div class="pop-hd">
    <div class="pop-dot" style="background:${city.coverColor || COLOR_HEX[0]}"></div>
    <div class="pop-city">${city.name || '—'}</div>
  </div>
  <div class="pop-list">${tripsHtml || '<div style="padding:10px 14px;font-size:.75rem;color:#bbb">暂无旅程记录</div>'}</div>
  <div class="pop-add" data-cid="${city.id}">＋ 新增旅程到此地</div>`;
}

/* ══════════════════════════════════════════════
   目录对话框
══════════════════════════════════════════════ */
async function _checkDirDialog() {
  const status  = DS.getDirStatus();
  const dialog  = document.getElementById('dir-dialog');
  const preview = document.getElementById('dlg-dir-preview');
  const ddName  = document.getElementById('ddp-name');
  const ddStat  = document.getElementById('ddp-status');
  const primary = document.getElementById('dlg-primary');
  const second  = document.getElementById('dlg-secondary');
  const desc    = document.getElementById('dlg-desc');

  if (status === 'active') {
    // 已连接，跳过对话框
    _updateDirDisplay();
    dialog.style.display = 'none';
    return;
  }

  if (status === 'unsupported') {
    desc.innerHTML = '您的浏览器不支持本地文件夹访问（需 Chrome 86+）。<br>数据将存储在浏览器中，关闭/清理浏览器数据后会丢失。';
    primary.style.display = 'none';
    document.getElementById('dlg-skip').textContent = '好的，继续使用';
    _setupSkipBtn();
    return;
  }

  if (status === 'prompt') {
    const h = await localforage.getItem('lr_dir_handle');
    ddName.textContent = h?.name || '上次目录';
    ddStat.textContent = '需重新授权';
    ddStat.className   = 'ddp-status warn';
    preview.style.display = '';
    desc.textContent = '检测到上次使用的数据目录，点击重新授权后即可继续使用。';
    primary.textContent = '🔓 重新授权并继续';
    primary.onclick = async () => {
      const ok = await DS.grantDirPermission();
      if (ok) { _updateDirDisplay(); dialog.style.display = 'none'; _renderPins(); }
      else alert('授权失败，请重试或选择新目录');
    };
    second.textContent  = '选择其他文件夹';
    second.style.display = '';
    second.onclick = async () => {
      const ok = await DS.selectDir();
      if (ok) { _updateDirDisplay(); dialog.style.display = 'none'; }
    };
    _setupSkipBtn();
    return;
  }

  // status === 'none'
  primary.textContent = '📁 选择数据文件夹';
  primary.onclick = async () => {
    const ok = await DS.selectDir();
    if (ok) { _updateDirDisplay(); dialog.style.display = 'none'; }
  };
  _setupSkipBtn();
}

function _setupSkipBtn() {
  document.getElementById('dlg-skip').onclick = () => {
    document.getElementById('dir-dialog').style.display = 'none';
    _updateDirDisplay();
  };
}

function _updateDirDisplay() {
  const s    = DS.getDirStatus();
  const span = document.getElementById('dir-name-span');
  if (s === 'active') {
    span.textContent = '📁 ' + DS.getDirName();
    span.className = 'ok';
  } else if (s === 'prompt') {
    span.textContent = '⚠ 需重新授权';
    span.className = 'warn';
  } else if (s === 'unsupported') {
    span.textContent = '⚠ 浏览器存储（不支持本地目录）';
    span.className = 'warn';
  } else {
    span.textContent = '未连接本地目录';
    span.className = 'none';
  }
}

/* ══════════════════════════════════════════════
   顶部栏按钮
══════════════════════════════════════════════ */
function _bindTopBar() {
  document.getElementById('btn-change-dir').onclick = async () => {
    const ok = await DS.selectDir();
    if (ok) { _updateDirDisplay(); _renderPins(); }
  };
  document.getElementById('btn-add-memory').onclick = _openAddModal;
}

/* ══════════════════════════════════════════════
   新增旅程 Modal
══════════════════════════════════════════════ */
function _initAddModal() {
  // 颜色选择器
  const wrap = document.getElementById('am-color-picker');
  wrap.innerHTML = COLOR_HEX.map((c, i) =>
    `<div class="am-color-dot${i === 0 ? ' sel' : ''}" style="background:${c}" data-c="${c}"></div>`
  ).join('');
  wrap.querySelectorAll('.am-color-dot').forEach(dot => {
    dot.onclick = () => {
      wrap.querySelectorAll('.am-color-dot').forEach(d => d.classList.remove('sel'));
      dot.classList.add('sel');
      _selColor = dot.dataset.c;
    };
  });

  document.getElementById('am-close').onclick = _closeAddModal;
  document.getElementById('add-modal').addEventListener('click', e => {
    if (e.target === e.currentTarget) _closeAddModal();
  });

  // 地点搜索防抖
  document.getElementById('am-location').addEventListener('input', e => {
    clearTimeout(_searchTimer);
    const q = e.target.value.trim();
    const res = document.getElementById('am-results');
    if (q.length < 2) { res.classList.remove('show'); return; }
    _searchTimer = setTimeout(() => _searchPlace(q, res), 480);
  });

  document.getElementById('am-submit').onclick = _submitAddMemory;
}

function _openAddModal() {
  ['am-title','am-location','am-lat','am-lng','am-date','am-duration','am-people','am-tags'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('am-results').classList.remove('show');
  document.getElementById('add-modal').classList.add('open');
  setTimeout(_initMiniMap, 80);
}

function _openAddModalForCity(city) {
  _openAddModal();
  document.getElementById('am-location').value = city.name || '';
  document.getElementById('am-lat').value      = city.lat  || '';
  document.getElementById('am-lng').value      = city.lng  || '';
  if (_miniMap && city.lat && city.lng) {
    _miniMap.setView([city.lat, city.lng], 10);
    _setMiniMarker(city.lat, city.lng);
  }
}

function _closeAddModal() {
  document.getElementById('add-modal').classList.remove('open');
}

function _initMiniMap() {
  if (!_miniMap) {
    _miniMap = L.map('am-minimap', { center:[35,105], zoom:4,
      zoomControl:false, attributionControl:false });
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
      { subdomains:'abcd', maxZoom:18 }).addTo(_miniMap);
    _miniMap.on('click', e => {
      _setMiniMarker(e.latlng.lat, e.latlng.lng);
      document.getElementById('am-lat').value = e.latlng.lat.toFixed(5);
      document.getElementById('am-lng').value = e.latlng.lng.toFixed(5);
    });
  }
  _miniMap.invalidateSize();
}

function _setMiniMarker(lat, lng) {
  if (_miniMarker) _miniMap.removeLayer(_miniMarker);
  _miniMarker = L.circleMarker([lat, lng], {
    radius:8, color:'#4facfe', fillColor:'#4facfe', fillOpacity:.75, weight:2
  }).addTo(_miniMap);
}

async function _searchPlace(q, resEl) {
  // 定位到输入框正下方（fixed 定位，避免被 overflow 裁剪）
  const inputRect = document.getElementById('am-location').getBoundingClientRect();
  resEl.style.top   = (inputRect.bottom + 3) + 'px';
  resEl.style.left  = inputRect.left + 'px';
  resEl.style.width = inputRect.width + 'px';
  try {
    const data = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=zh-CN,zh&q=${encodeURIComponent(q)}`
    ).then(r => r.json());
    if (!data.length) { resEl.classList.remove('show'); return; }
    resEl.innerHTML = data.map(d => {
      const parts = d.display_name.split(',').slice(0, 3).join(', ');
      const name  = d.display_name.split(',')[0];
      return `<div class="am-result-item" data-lat="${d.lat}" data-lng="${d.lon}" data-name="${name}">${parts}</div>`;
    }).join('');
    resEl.classList.add('show');
    resEl.querySelectorAll('.am-result-item').forEach(el => {
      el.onclick = () => {
        const lat = parseFloat(el.dataset.lat), lng = parseFloat(el.dataset.lng);
        document.getElementById('am-location').value = el.dataset.name;
        document.getElementById('am-lat').value = lat.toFixed(5);
        document.getElementById('am-lng').value = lng.toFixed(5);
        resEl.classList.remove('show');
        if (_miniMap) { _miniMap.setView([lat, lng], 10); _setMiniMarker(lat, lng); }
      };
    });
  } catch { resEl.classList.remove('show'); }
}

async function _submitAddMemory() {
  const title = document.getElementById('am-title').value.trim();
  const loc   = document.getElementById('am-location').value.trim();
  const lat   = parseFloat(document.getElementById('am-lat').value);
  const lng   = parseFloat(document.getElementById('am-lng').value);
  if (!title) { document.getElementById('am-title').focus(); return; }
  if (!loc || isNaN(lat) || isNaN(lng)) { alert('请搜索并选择一个有效地点'); return; }

  const date     = document.getElementById('am-date').value;
  const duration = document.getElementById('am-duration').value;
  const people   = document.getElementById('am-people').value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);
  const tags     = document.getElementById('am-tags').value.split(/[,，]/).map(s=>s.trim()).filter(Boolean);

  // 查找同名城市，或新建
  let city = DS.getCities().find(c => c.name === loc);
  const visitId = DS.genId('vis');
  const visit = {
    id: visitId, title, date, duration, people, tags,
    route: [], expenses: { total:0, breakdown:{} },
    mediaFiles: [], notes: []
  };

  if (!city) {
    city = {
      id: DS.genId('city'), name: loc, englishName: loc,
      lat, lng, country:'', description:'',
      coverColor: _selColor, memoriesCount: 0, lastVisit: date, visits: []
    };
  }
  city.visits = city.visits || [];
  city.visits.push(visit);
  city.memoriesCount = city.visits.length;
  if (date && date > (city.lastVisit || '')) city.lastVisit = date;
  city.coverColor = _selColor;
  city.lat = lat; city.lng = lng;

  // 等待写入 localStorage + lr_data.json 均完成再跳转，避免 city.html 读到旧文件而重定向回主页
  const btn = document.getElementById('am-submit');
  btn.disabled = true;
  btn.textContent = '保存中…';
  try {
    await DS.saveCity(city);
  } catch (e) {
    console.warn('saveCity:', e);
  }

  // 刷新地图标记
  if (_markers.has(city.id)) {
    const old = _markers.get(city.id);
    if (_cluster) _cluster.removeLayer(old); else _map.removeLayer(old);
    _markers.delete(city.id);
  }
  _addPin(city);

  _closeAddModal();
  window.location.href = `city.html?city=${city.id}&visit=${visitId}`;
}

window.addEventListener('DOMContentLoaded', init);

/* ══════════════════════════════════════════════
   最近旅程面板
══════════════════════════════════════════════ */
function _renderRecentPanel() {
  const list = document.getElementById('rp-list');
  if (!list) return;
  const all = DS.getCities()
    .flatMap(c => (c.visits || []).map(v => ({ city: c, visit: v })))
    .filter(x => x.visit.date)
    .sort((a, b) => (b.visit.date || '').localeCompare(a.visit.date || ''))
    .slice(0, 3);
  if (!all.length) {
    list.innerHTML = '<div style="padding:9px 14px;font-size:.73rem;color:#ccc">暂无旅程记录</div>';
    return;
  }
  list.innerHTML = all.map(x => `
    <div class="rp-item" data-cid="${x.city.id}" data-vid="${x.visit.id}">
      <div class="rp-item-city">${x.city.name}</div>
      <div class="rp-item-title">${x.visit.title || '未命名旅程'}</div>
      <div class="rp-item-date">${x.visit.date} · ${x.visit.duration ? x.visit.duration+'天' : '—'}</div>
    </div>`).join('');
  list.querySelectorAll('.rp-item').forEach(el => {
    el.onclick = () => { location.href = `city.html?city=${el.dataset.cid}&visit=${el.dataset.vid}`; };
  });
}
