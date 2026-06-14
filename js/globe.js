/* globe.js — Three.js 3D 地球仪 + 本地数据 + 新增记忆点 */
'use strict';

(function () {
  function latLngToVec3(lat, lng, r) {
    const phi   = (90 - lat)  * (Math.PI / 180);
    const theta = (lng + 180) * (Math.PI / 180);
    return new THREE.Vector3(
      -r * Math.sin(phi) * Math.cos(theta),
       r * Math.cos(phi),
       r * Math.sin(phi) * Math.sin(theta)
    );
  }

  const MARKER_COLORS = [
    '#FF6B6B','#4ECDC4','#45B7D1','#96CEB4','#FFEAA7',
    '#DDA0DD','#87CEEB','#98D8C8','#FFB347','#B0E0E6',
    '#F0A500','#7EC8E3'
  ];

  class GlobeApp {
    constructor() {
      this.canvas     = document.getElementById('globe-canvas');
      this.tooltip    = document.getElementById('city-tooltip');
      this.markers    = [];
      this.hitboxes   = [];
      this.hoveredMkr = null;
      this.raycaster  = new THREE.Raycaster();
      this.mouse      = new THREE.Vector2(-9, -9);
      this.isDragging = false;
      this.prevMouse  = { x: 0, y: 0 };
      this.rotY       = 0.4;
      this.rotX       = 0.1;
      this.autoRotate = true;
      this.autoTimer  = null;
      this.introOk    = false;
      this.targetZ    = 2.5;
      this._amMap     = null;
      this._amMarker  = null;
      this._selColor  = MARKER_COLORS[0];

      DS.init().then(() => {
        this._setupMarkers();
        this._buildSideList();
        this._initStats();
        this._setupAddModal();
        this._updateDirStatus();
      });

      this._setupRenderer();
      this._setupScene();
      this._setupGlobe();
      this._setupAtmosphere();
      this._setupStars();
      this._setupEvents();
      this._startIntro();
      this._loop();
    }

    _setupRenderer() {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.setSize(innerWidth, innerHeight);
    }

    _setupScene() {
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x000510);
      this.camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 1000);
      this.camera.position.z = 7;
      this.scene.add(new THREE.AmbientLight(0x223355, 1.2));
      const sun = new THREE.DirectionalLight(0xffffff, 2.0);
      sun.position.set(5, 3, 5);
      this.scene.add(sun);
      const fill = new THREE.DirectionalLight(0x112244, 0.5);
      fill.position.set(-5, -2, -5);
      this.scene.add(fill);
    }

    _setupGlobe() {
      const geo = new THREE.SphereGeometry(1, 64, 64);
      const mat = new THREE.MeshPhongMaterial({ color: 0x1a3a6a, emissive: 0x0a1428, specular: 0x224477, shininess: 25 });
      this.globe = new THREE.Mesh(geo, mat);
      this.scene.add(this.globe);
      const loader = new THREE.TextureLoader();
      const urls = [
        'https://cdn.jsdelivr.net/npm/three-globe@2.31.2/example/img/earth-blue-marble.jpg',
        'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/textures/planets/earth_atmos_2048.jpg'
      ];
      let tried = 0;
      const tryLoad = url => loader.load(url, tex => {
        mat.map = tex; mat.color.set(0xffffff); mat.emissive.set(0); mat.needsUpdate = true;
      }, undefined, () => { if (++tried < urls.length) tryLoad(urls[tried]); });
      tryLoad(urls[0]);

      let pct = 0;
      const bar = document.getElementById('loading-bar');
      const tip = document.getElementById('loading-tip');
      const iv = setInterval(() => {
        pct = Math.min(pct + Math.random() * 14, 92);
        if (bar) bar.style.width = pct + '%';
      }, 180);
      setTimeout(() => {
        clearInterval(iv);
        if (bar) bar.style.width = '100%';
        if (tip) tip.textContent = '出发吧，探索你的记忆版图';
        setTimeout(() => {
          const ls = document.getElementById('loading-screen');
          if (ls) { ls.classList.add('hidden'); setTimeout(() => ls.style.display = 'none', 900); }
        }, 600);
      }, 2200);
    }

    _setupAtmosphere() {
      const vs = `varying vec3 vN; void main(){ vN=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
      const mkAtmo = (r, side, fs) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 64),
          new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs,
            blending: THREE.AdditiveBlending, side, transparent: true, depthWrite: false }));
        this.scene.add(m); return m;
      };
      this.atmoInner = mkAtmo(1.02, THREE.FrontSide,
        `varying vec3 vN; void main(){ float i=pow(.72-dot(vN,vec3(0,0,1)),2.5); gl_FragColor=vec4(.25,.55,1.,1.)*i; }`);
      mkAtmo(1.18, THREE.BackSide,
        `varying vec3 vN; void main(){ float i=pow(.55-dot(vN,vec3(0,0,1)),4.); gl_FragColor=vec4(.1,.3,.8,.4)*i; }`);
    }

    _setupStars() {
      const n = 4000, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const r = 80 + Math.random() * 120, theta = Math.random() * Math.PI * 2, phi = Math.acos(2 * Math.random() - 1);
        pos[i*3] = r*Math.sin(phi)*Math.cos(theta); pos[i*3+1] = r*Math.cos(phi); pos[i*3+2] = r*Math.sin(phi)*Math.sin(theta);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, transparent: true, opacity: 0.75, sizeAttenuation: true }));
      this.scene.add(this.stars);
    }

    _setupMarkers() {
      this.markers.forEach(m => this.globe.remove(m));
      this.markers = []; this.hitboxes = [];
      DS.getCities().forEach((city, i) => this._addMarker(city, i));
    }

    _addMarker(city, i) {
      const pos = latLngToVec3(city.lat, city.lng, 1.0);
      const g   = new THREE.Group();
      g.position.copy(pos);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), pos.clone().normalize());
      const color = new THREE.Color(city.coverColor || MARKER_COLORS[i % MARKER_COLORS.length]);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8),
        new THREE.MeshBasicMaterial({ color }));
      dot.position.z = 0.001;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.026, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.6, depthWrite: false }));
      ring.position.z = 0.001;
      const glow = new THREE.Mesh(new THREE.RingGeometry(0.026, 0.042, 32),
        new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.25, depthWrite: false }));
      glow.position.z = 0.001;
      const hitbox = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8),
        new THREE.MeshBasicMaterial({ visible: false }));
      hitbox.userData = { city };
      g.add(dot, ring, glow, hitbox);
      g.userData = { city, dot, ring, glow, hitbox };
      g.scale.setScalar(0);
      this.globe.add(g);
      this.markers.push(g);
      this.hitboxes.push(hitbox);
      return g;
    }

    _buildSideList() {
      const c = document.getElementById('city-list-btn');
      if (!c) return;
      c.innerHTML = '';
      DS.getCities().forEach(city => {
        const item = document.createElement('div');
        item.className = 'city-list-item';
        item.innerHTML = `
          <span class="city-dot-indicator" style="background:${city.coverColor||'#4facfe'};box-shadow:0 0 6px ${city.coverColor||'#4facfe'}"></span>
          <span class="city-list-name">${city.name}</span>
          <span class="city-list-count">${city.memoriesCount||0}段</span>
          <button class="city-del-btn" data-id="${city.id}" title="删除">✕</button>`;
        item.addEventListener('click', e => {
          if (e.target.classList.contains('city-del-btn')) return;
          window.location.href = `city.html?city=${city.id}`;
        });
        c.appendChild(item);
      });
      c.querySelectorAll('.city-del-btn').forEach(btn => {
        btn.addEventListener('click', async e => {
          e.stopPropagation();
          if (confirm(`确认删除"${btn.dataset.id}"的记忆点？`)) {
            await DS.deleteCityCascade(btn.dataset.id);
            this._setupMarkers(); this._buildSideList(); this._initStats();
          }
        });
      });
    }

    _updateDirStatus() {
      const btn = document.getElementById('dir-status-btn');
      if (!btn) return;
      const status = DS.getDirStatus();
      if (status === 'unsupported') {
        btn.textContent = '⚠ 仅限浏览器存储';
        btn.className = 'dir-status-badge warn';
        btn.style.display = '';
        return;
      }
      if (status === 'active') {
        btn.textContent = '📁 已连接磁盘目录';
        btn.className = 'dir-status-badge active';
        btn.style.display = '';
        btn.onclick = null;
        return;
      }
      if (status === 'prompt') {
        btn.textContent = '🔓 重新授权目录';
        btn.className = 'dir-status-badge warn';
        btn.style.display = '';
        btn.onclick = async () => {
          const ok = await DS.grantDirPermission();
          if (ok) this._updateDirStatus();
        };
        return;
      }
      btn.textContent = '📁 选择数据目录';
      btn.className = 'dir-status-badge';
      btn.style.display = '';
      btn.onclick = async () => {
        const ok = await DS.selectDir();
        if (ok) this._updateDirStatus();
      };
    }

    _initStats() {
      const cities = DS.getCities();
      const total  = cities.reduce((s, c) => s + (c.memoriesCount || 0), 0);
      const elC = document.getElementById('stat-cities');
      const elM = document.getElementById('stat-memories');
      let c = 0, m = 0;
      const iv = setInterval(() => {
        c = Math.min(c + 1, cities.length);
        m = Math.min(m + 2, total);
        if (elC) elC.textContent = c;
        if (elM) elM.textContent = m;
        if (c >= cities.length && m >= total) clearInterval(iv);
      }, 80);
    }

    _startIntro() {
      gsap.to(this.camera.position, { z: this.targetZ, duration: 3.0, ease: 'power2.out',
        onComplete: () => { this.introOk = true; }
      });
      this.markers.forEach((m, i) =>
        gsap.to(m.scale, { x: 1, y: 1, z: 1, duration: 0.6, delay: 2.8 + i * 0.07, ease: 'back.out(2)' })
      );
    }

    /* ══ 新增记忆点 Modal ══ */
    _setupAddModal() {
      const overlay  = document.getElementById('add-modal-overlay');
      const fab      = document.getElementById('fab-add');
      const closeBtn = document.getElementById('am-close-btn');

      // 颜色选择器
      const colorsEl = document.getElementById('am-colors');
      if (colorsEl) {
        MARKER_COLORS.forEach(color => {
          const dot = document.createElement('div');
          dot.className = 'am-color-opt' + (color === this._selColor ? ' selected' : '');
          dot.style.background = color;
          dot.dataset.color = color;
          dot.addEventListener('click', () => {
            colorsEl.querySelectorAll('.am-color-opt').forEach(d => d.classList.remove('selected'));
            dot.classList.add('selected');
            this._selColor = color;
          });
          colorsEl.appendChild(dot);
        });
      }

      fab?.addEventListener('click', () => {
        overlay?.classList.add('active');
        setTimeout(() => this._initAmMap(), 100);
        const dateEl = document.getElementById('am-date');
        if (dateEl && !dateEl.value) dateEl.value = new Date().toISOString().split('T')[0];
      });
      closeBtn?.addEventListener('click', () => overlay?.classList.remove('active'));
      overlay?.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('active'); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape') overlay?.classList.remove('active'); });

      // 地名搜索
      const nameInput = document.getElementById('am-name');
      const results   = document.getElementById('am-search-results');
      let debounce = null;
      nameInput?.addEventListener('input', () => {
        clearTimeout(debounce);
        const q = nameInput.value.trim();
        if (q.length < 2) { results?.classList.remove('show'); return; }
        debounce = setTimeout(() => this._searchLocation(q, results), 500);
      });
      document.addEventListener('click', e => {
        if (results && !results.contains(e.target) && e.target !== nameInput) results.classList.remove('show');
      });

      document.getElementById('am-submit')?.addEventListener('click', () => this._submitNewCity());
    }

    _initAmMap() {
      if (this._amMap) { this._amMap.invalidateSize(); return; }
      const mapEl = document.getElementById('am-loc-map');
      if (!mapEl || typeof L === 'undefined') return;
      this._amMap = L.map(mapEl, { center: [30, 105], zoom: 4, zoomControl: true, attributionControl: false });
      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 19 }).addTo(this._amMap);
      this._amMap.on('click', e => this._setAmLocation(e.latlng.lat, e.latlng.lng));
    }

    _setAmLocation(lat, lng) {
      lat = +parseFloat(lat).toFixed(5); lng = +parseFloat(lng).toFixed(5);
      const latEl = document.getElementById('am-lat');
      const lngEl = document.getElementById('am-lng');
      if (latEl) latEl.value = lat;
      if (lngEl) lngEl.value = lng;
      if (this._amMap) {
        if (this._amMarker) this._amMap.removeLayer(this._amMarker);
        this._amMarker = L.circleMarker([lat, lng], {
          radius: 8, color: this._selColor, fillColor: this._selColor, fillOpacity: 0.8, weight: 2
        }).addTo(this._amMap);
        this._amMap.panTo([lat, lng]);
      }
    }

    async _searchLocation(q, resultsEl) {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=5`, {
          headers: { 'Accept-Language': 'zh-CN,zh' }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!data.length || !resultsEl) return;
        resultsEl.innerHTML = data.map(item => `
          <div class="am-search-item" data-lat="${item.lat}" data-lng="${item.lon}" data-name="${item.display_name.split(',')[0]}">
            ${item.display_name.split(',').slice(0, 3).join(' · ')}
          </div>`).join('');
        resultsEl.classList.add('show');
        resultsEl.querySelectorAll('.am-search-item').forEach(el => {
          el.addEventListener('click', () => {
            const nameEl = document.getElementById('am-name');
            if (nameEl) nameEl.value = el.dataset.name;
            this._setAmLocation(+el.dataset.lat, +el.dataset.lng);
            resultsEl.classList.remove('show');
          });
        });
      } catch { /* 网络错误忽略 */ }
    }

    _submitNewCity() {
      const name  = (document.getElementById('am-name')?.value || '').trim();
      const title = (document.getElementById('am-title')?.value || '').trim();
      const lat   = parseFloat(document.getElementById('am-lat')?.value);
      const lng   = parseFloat(document.getElementById('am-lng')?.value);
      const date  = document.getElementById('am-date')?.value || new Date().toISOString().split('T')[0];
      const dur   = (document.getElementById('am-duration')?.value || '1天').trim();
      const tags  = (document.getElementById('am-tags')?.value || '').split(/[,，]/).map(t => t.trim()).filter(Boolean);

      if (!name)                   { alert('请填写地点名称'); return; }
      if (!title)                  { alert('请填写行程标题'); return; }
      if (isNaN(lat) || isNaN(lng)){ alert('请在地图上选取位置（点击地图或搜索地名）'); return; }

      const cityId  = DS.genId('city');
      const visitId = DS.genId('visit');
      const newCity = {
        id: cityId, name, englishName: name, lat, lng,
        country: '', description: name,
        coverColor: this._selColor,
        memoriesCount: 1,
        lastVisit: date,
        visits: [{
          id: visitId, title, date, duration: dur, tags,
          route: [{ lat, lng, name: `${name}出发点` }],
          expenses: { total: 0, breakdown: {} },
          photos: 0, videos: 0,
          mediaFiles: [], notes: []
        }]
      };
      DS.saveCity(newCity);

      const mkr = this._addMarker(newCity, this.markers.length);
      gsap.from(mkr.scale, { x: 0, y: 0, z: 0, duration: 0.6, ease: 'back.out(2)' });

      this._buildSideList();
      this._initStats();
      document.getElementById('add-modal-overlay')?.classList.remove('active');
      ['am-name','am-title','am-duration','am-tags','am-lat','am-lng'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
      });
      if (this._amMarker && this._amMap) { this._amMap.removeLayer(this._amMarker); this._amMarker = null; }
    }

    /* ── 事件 ── */
    _setupEvents() {
      window.addEventListener('resize', () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.renderer.setSize(innerWidth, innerHeight); });
      this.canvas.addEventListener('mousemove', e => this._onMouseMove(e));
      this.canvas.addEventListener('mousedown', e => { this.isDragging = true; this.prevMouse = { x: e.clientX, y: e.clientY }; });
      window.addEventListener('mouseup', () => {
        if (this.isDragging) { this.isDragging = false; clearTimeout(this.autoTimer); this.autoTimer = setTimeout(() => this.autoRotate = true, 4000); }
      });
      this.canvas.addEventListener('click', e => {
        if (!this.introOk) return;
        this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
        this.mouse.y = -(e.clientY / innerHeight) * 2 + 1;
        this.raycaster.setFromCamera(this.mouse, this.camera);
        this.scene.updateMatrixWorld();
        const hits = this.raycaster.intersectObjects(this.hitboxes);
        if (hits.length) { const city = hits[0].object.userData.city; if (city) window.location.href = `city.html?city=${city.id}`; }
      });
      this.canvas.addEventListener('touchstart', e => { e.preventDefault(); this.isDragging = true; this.prevMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }; this.autoRotate = false; }, { passive: false });
      this.canvas.addEventListener('touchmove',  e => { e.preventDefault(); if (!this.isDragging) return; this.rotY += (e.touches[0].clientX - this.prevMouse.x) * 0.004; this.rotX = Math.max(-1.2, Math.min(1.2, this.rotX + (e.touches[0].clientY - this.prevMouse.y) * 0.003)); this.prevMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: false });
      this.canvas.addEventListener('touchend', () => { this.isDragging = false; clearTimeout(this.autoTimer); this.autoTimer = setTimeout(() => this.autoRotate = true, 4000); });
    }

    _onMouseMove(e) {
      if (this.isDragging) {
        this.rotY += (e.clientX - this.prevMouse.x) * 0.004;
        this.rotX  = Math.max(-1.2, Math.min(1.2, this.rotX + (e.clientY - this.prevMouse.y) * 0.003));
        this.prevMouse = { x: e.clientX, y: e.clientY };
        this.autoRotate = false;
      }
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this.mouse.y = -(e.clientY / innerHeight) * 2 + 1;
      this._checkHover(e);
    }

    _checkHover(e) {
      if (!this.introOk) return;
      this.raycaster.setFromCamera(this.mouse, this.camera);
      this.scene.updateMatrixWorld();
      const hits = this.raycaster.intersectObjects(this.hitboxes);
      if (hits.length) {
        const city = hits[0].object.userData.city;
        if (!city) return;
        this.canvas.style.cursor = 'pointer';
        const tt = this.tooltip;
        if (tt) {
          tt.style.display = 'block';
          tt.style.left    = (e.clientX + 16) + 'px';
          tt.style.top     = (e.clientY - 60) + 'px';
          const el = id => document.getElementById(id);
          if (el('tt-name'))     el('tt-name').textContent     = city.name;
          if (el('tt-memories')) el('tt-memories').textContent = `${city.memoriesCount||0} 段珍贵记忆`;
          if (el('tt-last'))     el('tt-last').textContent     = `最近游览: ${city.lastVisit}`;
          if (el('tt-tags'))     el('tt-tags').innerHTML = (city.visits?.[0]?.tags || []).map(t => `<span class="tooltip-tag">${t}</span>`).join('');
        }
        const mkr = this.markers.find(m => m.userData.city.id === city.id);
        if (mkr && mkr !== this.hoveredMkr) {
          if (this.hoveredMkr) gsap.to(this.hoveredMkr.scale, { x: 1, y: 1, z: 1, duration: 0.2 });
          this.hoveredMkr = mkr;
          gsap.to(mkr.scale, { x: 1.7, y: 1.7, z: 1.7, duration: 0.25, ease: 'power2.out' });
        }
      } else {
        this.canvas.style.cursor = 'grab';
        if (this.tooltip) this.tooltip.style.display = 'none';
        if (this.hoveredMkr) { gsap.to(this.hoveredMkr.scale, { x: 1, y: 1, z: 1, duration: 0.2 }); this.hoveredMkr = null; }
      }
    }

    _loop() {
      requestAnimationFrame(() => this._loop());
      const t = Date.now() * 0.001;
      if (this.autoRotate && !this.isDragging) this.rotY += 0.0018;
      this.globe.rotation.y = this.rotY;
      this.globe.rotation.x = this.rotX;
      this.atmoInner.rotation.y = this.rotY;
      this.atmoInner.rotation.x = this.rotX;
      this.markers.forEach((m, i) => {
        if (m === this.hoveredMkr) return;
        const p = 0.88 + Math.sin(t * 1.8 + i * 0.9) * 0.12;
        m.userData.ring.scale.setScalar(p);
        m.userData.ring.material.opacity = 0.35 + Math.sin(t * 1.8 + i * 0.9) * 0.25;
        m.userData.glow.material.opacity = 0.12 + Math.sin(t * 1.4 + i * 0.7) * 0.13;
      });
      this.stars.rotation.y += 0.00006;
      this.renderer.render(this.scene, this.camera);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new GlobeApp());
  } else {
    new GlobeApp();
  }
})();
