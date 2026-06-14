/* datastore.js v3 — LifeRecordor 本地数据管理层
   文件组织: <root>/<城市名>/<旅程名>/photos|videos|materials|notes/
   城市元数据 → localStorage + lr_data.json
   媒体文件   → 有序目录（File System Access API）or IndexedDB fallback
*/'use strict';

class DataStore {
  constructor() {
    this.KEY            = 'lr_cities_v1';
    this._dirHandle     = null;   // FileSystemDirectoryHandle（已授权）
    this._mediaDir      = null;   // 旧 flat media/ 目录（向后兼容）
    this._pendingHandle = null;   // 待授权 handle
  }

  /* ════════════════════════════════════════════
     目录管理
  ════════════════════════════════════════════ */
  async initDir() {
    if (!window.showDirectoryPicker) return 'unsupported';
    try {
      const h = await localforage.getItem('lr_dir_handle');
      if (!h) return 'none';
      const perm = await h.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        this._dirHandle = h;
        this._mediaDir  = await h.getDirectoryHandle('media', { create: true }).catch(() => null);
        return 'active';
      }
      if (perm === 'prompt') { this._pendingHandle = h; return 'prompt'; }
    } catch (e) { console.warn('initDir:', e); }
    return 'none';
  }

  async selectDir() {
    if (!window.showDirectoryPicker) return false;
    try {
      const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'lr-data' });
      this._dirHandle     = h;
      this._pendingHandle = null;
      this._mediaDir      = await h.getDirectoryHandle('media', { create: true });
      await localforage.setItem('lr_dir_handle', h);
      await this._saveDataFile();
      return true;
    } catch (e) { if (e.name !== 'AbortError') console.error('selectDir:', e); return false; }
  }

  async grantDirPermission() {
    if (!this._pendingHandle) return false;
    try {
      const perm = await this._pendingHandle.requestPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        this._dirHandle     = this._pendingHandle;
        this._pendingHandle = null;
        this._mediaDir      = await this._dirHandle.getDirectoryHandle('media', { create: true });
        const saved = await this._loadDataFile();
        if (saved?.cities?.length) localStorage.setItem(this.KEY, JSON.stringify(saved.cities));
        return true;
      }
    } catch (e) { console.warn('grantDirPermission:', e); }
    return false;
  }

  hasDir()      { return !!this._dirHandle; }
  getDirName()  { return this._dirHandle?.name || ''; }
  getDirStatus() {
    if (!window.showDirectoryPicker) return 'unsupported';
    if (this._dirHandle)     return 'active';
    if (this._pendingHandle) return 'prompt';
    return 'none';
  }

  /* ── JSON 数据文件 ── */
  async _saveDataFile() {
    if (!this._dirHandle) return;
    try {
      const fh = await this._dirHandle.getFileHandle('lr_data.json', { create: true });
      const w  = await fh.createWritable();
      await w.write(JSON.stringify({ cities: this.getCities() }, null, 2));
      await w.close();
    } catch (e) { console.warn('_saveDataFile:', e); }
  }

  async _loadDataFile() {
    if (!this._dirHandle) return null;
    try {
      const fh = await this._dirHandle.getFileHandle('lr_data.json');
      return JSON.parse(await (await fh.getFile()).text());
    } catch { return null; }
  }

  /* ── 文件夹名清理（支持中文，过滤非法字符） ── */
  _safeName(name) {
    return (name || '未命名').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || '未命名';
  }

  /* ── 获取/创建嵌套目录 ── */
  async _getDir(...parts) {
    if (!this._dirHandle) throw new Error('No dir');
    let dir = this._dirHandle;
    for (const p of parts) dir = await dir.getDirectoryHandle(this._safeName(p), { create: true });
    return dir;
  }

  async _removeDir(...parts) {
    if (!this._dirHandle || !parts.length) return;
    const safeParts = parts.map(part => this._safeName(part));
    const leaf = safeParts.pop();
    let dir = this._dirHandle;
    try {
      for (const part of safeParts) dir = await dir.getDirectoryHandle(part);
      await dir.removeEntry(leaf, { recursive: true });
    } catch {}
  }

  _getVisitFolderNames(cityName, visit) {
    const names = new Set([visit?.title || '未命名']);
    (visit?.mediaFiles || []).forEach(item => {
      try {
        const ctx = JSON.parse(localStorage.getItem('lr_ctx_' + item.key) || 'null');
        if (ctx?.cityName === cityName && ctx.visitTitle) names.add(ctx.visitTitle);
      } catch {}
    });
    return [...names];
  }

  _getCityFolderNames(city) {
    const names = new Set([city?.name || '未命名']);
    (city?.visits || []).forEach(visit => {
      (visit?.mediaFiles || []).forEach(item => {
        try {
          const ctx = JSON.parse(localStorage.getItem('lr_ctx_' + item.key) || 'null');
          if (ctx?.cityName) names.add(ctx.cityName);
        } catch {}
      });
    });
    return [...names];
  }

  _collectVisitMediaKeys(visit) {
    const keys = new Set(
      (visit?.mediaFiles || [])
        .map(item => item.key)
        .filter(Boolean)
    );
    (visit?.notes || []).forEach(note => {
      const content = note?.content || '';
      for (const match of content.matchAll(/!\[[^\]]*\]\((?:IMKEY|VKEY):([\w-]+)\)/g)) {
        keys.add(match[1]);
      }
    });
    return [...keys];
  }

  async _cleanupVisitAssets(cityName, visit) {
    if (!visit) return;
    if (this._dirHandle) {
      for (const folderName of this._getVisitFolderNames(cityName, visit)) {
        await this._removeDir(cityName, folderName);
      }
    }
    for (const key of this._collectVisitMediaKeys(visit)) {
      await this.deleteBlob(key);
      this.deleteThumb(key);
    }
  }

  /* ════════════════════════════════════════════
     初始化
  ════════════════════════════════════════════ */
  async init() {
    await this.initDir();
    if (this._dirHandle) {
      const saved   = await this._loadDataFile();
      const fromFile = saved?.cities || [];
      const fromLS   = this.getCities();
      if (fromFile.length > 0 && fromLS.length === 0) {
        // localStorage 为空，用文件数据初始化
        localStorage.setItem(this.KEY, JSON.stringify(fromFile));
      } else if (fromFile.length > fromLS.length) {
        // 文件比 localStorage 多城市（如在另一台设备添加了）
        localStorage.setItem(this.KEY, JSON.stringify(fromFile));
      } else if (fromLS.length > 0) {
        // localStorage 有数据且不少于文件 → 以 localStorage 为准，并同步到文件
        this._saveDataFile();
      } else {
        // 两者均为空，加载种子数据
        localStorage.setItem(this.KEY, JSON.stringify(JSON.parse(JSON.stringify(CITIES_DATA))));
        this._saveDataFile();
      }
      return;
    }
    if (!localStorage.getItem(this.KEY)) {
      localStorage.setItem(this.KEY, JSON.stringify(JSON.parse(JSON.stringify(CITIES_DATA))));
      if (this._dirHandle) this._saveDataFile();
    }
  }

  /* ════════════════════════════════════════════
     城市 CRUD
  ════════════════════════════════════════════ */
  getCities() { try { return JSON.parse(localStorage.getItem(this.KEY)) || []; } catch { return []; } }
  getCity(id) { return this.getCities().find(c => c.id === id) || null; }

  saveCity(city) {
    const list = this.getCities(), i = list.findIndex(c => c.id === city.id);
    if (i >= 0) list[i] = city; else list.push(city);
    localStorage.setItem(this.KEY, JSON.stringify(list));
    return this._saveDataFile(); // 返回 Promise，调用方可 await
  }

  deleteCity(id) {
    localStorage.setItem(this.KEY, JSON.stringify(this.getCities().filter(c => c.id !== id)));
    this._saveDataFile();
  }

  /* ════════════════════════════════════════════
     记忆（Visit）CRUD
  ════════════════════════════════════════════ */
  getVisit(cityId, visitId) { return this.getCity(cityId)?.visits?.find(v => v.id === visitId) || null; }

  updateVisit(cityId, visitData) {
    const cities = this.getCities(), city = cities.find(c => c.id === cityId);
    if (!city) return;
    city.visits = city.visits || [];
    const i = city.visits.findIndex(v => v.id === visitData.id);
    if (i >= 0) city.visits[i] = visitData; else city.visits.push(visitData);
    city.memoriesCount = city.visits.length;
    city.lastVisit = city.visits.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0]?.date || city.lastVisit;
    localStorage.setItem(this.KEY, JSON.stringify(cities));
    this._saveDataFile();
  }

  deleteVisit(cityId, visitId) {
    const cities = this.getCities(), city = cities.find(c => c.id === cityId);
    if (!city?.visits) return;
    city.visits = city.visits.filter(v => v.id !== visitId);
    city.memoriesCount = city.visits.length;
    localStorage.setItem(this.KEY, JSON.stringify(cities));
    this._saveDataFile();
  }

  async deleteVisitCascade(cityId, visitId) {
    const city = this.getCity(cityId);
    const visit = this.getVisit(cityId, visitId);
    if (!city || !visit) return false;
    await this._cleanupVisitAssets(city.name, visit);
    this.deleteVisit(cityId, visitId);
    return true;
  }

  async deleteCityCascade(id) {
    const city = this.getCity(id);
    if (!city) return false;
    for (const visit of city.visits || []) await this._cleanupVisitAssets(city.name, visit);
    if (this._dirHandle) {
      for (const cityName of this._getCityFolderNames(city)) {
        await this._removeDir(cityName);
      }
    }
    this.deleteCity(id);
    return true;
  }

  /* ════════════════════════════════════════════
     有序媒体文件（新接口）
     路径: <root>/<城市名>/<旅程名>/<type>/<key+ext>
  ════════════════════════════════════════════ */
  /**
   * 保存媒体文件到有序目录
   * @param {string} cityName  城市名
   * @param {string} visitTitle 旅程标题
   * @param {string} type  'photos' | 'videos' | 'materials' | 'notes'
   * @param {File}   file  文件对象
   * @returns {{ key:string, filename:string }}
   */
  async saveMediaFile(cityName, visitTitle, type, file) {
    const prefix = type === 'photos' ? 'ph' : type === 'videos' ? 'vid' : 'mat';
    const key    = this.genId(prefix);
    // 使用原始文件名，冲突时加数字后缀
    let fname = file.name;
    if (this._dirHandle) {
      const dir = await this._getDir(cityName, visitTitle, type);
      let counter = 0;
      let candidate = fname;
      while (counter < 999) {
        try {
          await dir.getFileHandle(candidate);
          // 文件已存在，加后缀
          counter++;
          const dot = fname.lastIndexOf('.');
          candidate = dot > 0
            ? fname.slice(0, dot) + `(${counter})` + fname.slice(dot)
            : fname + `(${counter})`;
        } catch { fname = candidate; break; }
      }
      const fh = await dir.getFileHandle(fname, { create: true });
      const w  = await fh.createWritable();
      await w.write(file);
      await w.close();
      localStorage.setItem('lr_ctx_' + key,
        JSON.stringify({ cityName, visitTitle, type, filename: fname }));
    } else {
      await localforage.setItem('lr_b_' + key, file);
    }
    return { key, filename: fname };
  }

  /** 扫描有序目录文件列表（用于文件夹变动同步） */
  async scanMediaFolder(cityName, visitTitle, type) {
    if (!this._dirHandle) return [];
    try {
      const dir = await this._getDir(cityName, visitTitle, type);
      const files = [];
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'file') {
          const file = await handle.getFile();
          files.push({ name, size: file.size, lastModified: file.lastModified, file });
        }
      }
      return files;
    } catch { return []; }
  }

  /** 从有序目录删除特定文件 */
  async deleteMediaFile(cityName, visitTitle, type, filename) {
    if (!this._dirHandle) return;
    try {
      const dir = await this._getDir(cityName, visitTitle, type);
      await dir.removeEntry(filename);
    } catch {}
  }

  /* ════════════════════════════════════════════
     便签/游记 .md 文件
  ════════════════════════════════════════════ */
  async saveNoteFile(cityName, visitTitle, noteId, content) {
    if (!this._dirHandle) return;
    try {
      const dir = await this._getDir(cityName, visitTitle, 'notes');
      const fh  = await dir.getFileHandle(`${noteId}.md`, { create: true });
      const w   = await fh.createWritable();
      await w.write(content);
      await w.close();
    } catch (e) { console.warn('saveNoteFile:', e); }
  }

  async readNoteFile(cityName, visitTitle, noteId) {
    if (!this._dirHandle) return null;
    try {
      const dir = await this._getDir(cityName, visitTitle, 'notes');
      const fh  = await dir.getFileHandle(`${noteId}.md`);
      return await (await fh.getFile()).text();
    } catch { return null; }
  }

  async deleteNoteFile(cityName, visitTitle, noteId) {
    if (!this._dirHandle) return;
    try {
      const dir = await this._getDir(cityName, visitTitle, 'notes');
      await dir.removeEntry(`${noteId}.md`);
    } catch {}
  }

  /* ════════════════════════════════════════════
     旧 Blob 接口（向后兼容 + fallback）
  ════════════════════════════════════════════ */
  _getExt(filename) {
    const m = (filename || '').match(/\.([a-zA-Z0-9]+)$/);
    return m ? '.' + m[1].toLowerCase() : '';
  }

  async saveBlob(key, blobOrFile) {
    if (this._mediaDir) {
      const ext = blobOrFile.name ? this._getExt(blobOrFile.name) : '';
      const fname = key + ext;
      localStorage.setItem('lr_fn_' + key, fname);
      const fh = await this._mediaDir.getFileHandle(fname, { create: true });
      const w  = await fh.createWritable();
      await w.write(blobOrFile);
      await w.close();
      return key;
    }
    await localforage.setItem('lr_b_' + key, blobOrFile);
    return key;
  }

  async getBlob(key) {
    // 1. 有序目录（新方式）
    const ctxStr = localStorage.getItem('lr_ctx_' + key);
    if (ctxStr && this._dirHandle) {
      try {
        const { cityName, visitTitle, type, filename } = JSON.parse(ctxStr);
        const dir = await this._getDir(cityName, visitTitle, type);
        return await (await dir.getFileHandle(filename)).getFile();
      } catch {}
    }
    // 2. 旧 flat media/ 目录
    if (this._mediaDir) {
      const fname = localStorage.getItem('lr_fn_' + key);
      if (fname) {
        try { return await (await this._mediaDir.getFileHandle(fname)).getFile(); } catch {}
      }
    }
    // 3. IndexedDB fallback
    return localforage.getItem('lr_b_' + key);
  }

  async deleteBlob(key) {
    const ctxStr = localStorage.getItem('lr_ctx_' + key);
    if (ctxStr && this._dirHandle) {
      try {
        const { cityName, visitTitle, type, filename } = JSON.parse(ctxStr);
        await this.deleteMediaFile(cityName, visitTitle, type, filename);
      } catch {}
      localStorage.removeItem('lr_ctx_' + key);
      return;
    }
    if (this._mediaDir) {
      const fname = localStorage.getItem('lr_fn_' + key);
      if (fname) {
        try { await this._mediaDir.removeEntry(fname); } catch {}
        localStorage.removeItem('lr_fn_' + key);
        return;
      }
    }
    return localforage.removeItem('lr_b_' + key);
  }

  /* ════════════════════════════════════════════
     缩略图（localStorage base64）
  ════════════════════════════════════════════ */
  saveThumb(key, dataURL) { try { localStorage.setItem('lr_t_' + key, dataURL); } catch {} }
  getThumb(key)    { return localStorage.getItem('lr_t_' + key); }
  deleteThumb(key) { localStorage.removeItem('lr_t_' + key); }

  /* ════════════════════════════════════════════
     图片 / 视频 处理工具
  ════════════════════════════════════════════ */
  readAsDataURL(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = e => res(e.target.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  async makeImageThumb(file, maxW = 480) {
    const src = await this.readAsDataURL(file);
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        const ratio = Math.min(maxW / img.width, 1);
        const c = document.createElement('canvas');
        c.width  = Math.round(img.width  * ratio);
        c.height = Math.round(img.height * ratio);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => res(src);
      img.src = src;
    });
  }

  makeVideoThumb(file) {
    return new Promise(res => {
      const url = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.src = url; vid.muted = true; vid.preload = 'metadata';
      vid.addEventListener('loadedmetadata', () => { vid.currentTime = Math.min(vid.duration * 0.1, 2) || 0; });
      vid.addEventListener('seeked', () => {
        const w = Math.min(vid.videoWidth || 640, 640);
        const h = vid.videoWidth ? Math.round(vid.videoHeight / vid.videoWidth * w) : 360;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(vid, 0, 0, w, h);
        URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.8));
      }, { once: true });
      vid.addEventListener('error', () => { URL.revokeObjectURL(url); res(null); });
    });
  }

  /* ════════════════════════════════════════════
     工具
  ════════════════════════════════════════════ */
  genId(prefix = 'mem') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  fmtSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024)       return bytes + ' B';
    if (bytes < 1024*1024)  return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }
}

window.DS = new DataStore();
