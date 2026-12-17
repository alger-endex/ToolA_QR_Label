/* ToolA QR label generator — SN rule must match ToolA_SN_WebApp parseSN():
   16 chars, no comma, last 5 chars digits (fixture serial). */
'use strict';

const LS_CFG = 'toola_qrlabel_cfg';
const LS_HIST = 'toola_qrlabel_hist';
const LS_PRINTED = 'toola_qrlabel_printed';
const MAX_COUNT = 500;
const PRINTER_MAX_W = 105.7;    // TSC TTP-345 max print width (mm)

const DEFAULTS = {
  company: 'ENDEX', url: 'www.endex.com.tw', pn: 'MVS15-NCL-PX-01', volt: '48V', amp: '10A',
  lines: 'Model: {PN}\nRated Voltage: {V}\nMax Current: {A}\nNO: {NO}',
  code: 'MVS15', date: '', start: 1, count: 10,
  snTpl: '{P}{YYMMDD}{SEQ5}', noTpl: '{YYYYMMDD}-{SEQ3}', qrTpl: 'SN={SN};PN={PN};NO={NO}',
  w: 50, h: 25, qrmm: 18, pt: 6.5, ecl: 'M', mode: 'roll', margin: 8, gap: 2, edge: 0, rot: '0', pageAuto: false,
  snUnder: false, border: false, qrOnly: false, textOnly: false, urlPos: 'right',
  logoMode: 'none', logoH: 4, qrLogo: false, qrLogoPct: 22, qrLogoSrc: 'icon',
};
const LS_LOGO = 'toola_qrlabel_logo';
const LOGO_MAX_PX = 800;        // longest side after downscale
const LOGO_MAX_FILE = 5 << 20;  // 5 MB upload limit
const FIELDS = Object.keys(DEFAULTS);

const $ = id => document.getElementById(id);
function loadJSON(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage off */ } }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// first visit in this browser (nothing saved yet): the built-in template is applied below
const firstRun = (() => { try { return localStorage.getItem(LS_CFG) === null; } catch (e) { return false; } })();
let cfg = Object.assign({}, DEFAULTS, loadJSON(LS_CFG, {}));
let autoDay = today();           // day the date field was filled in automatically
cfg.date = autoDay;              // never reuse the date saved by an earlier session
let hist = loadJSON(LS_HIST, []);
let printed = new Set(loadJSON(LS_PRINTED, []));
let items = [];
// only embedded images may reach innerHTML (template files come from outside)
const safeImg = v => typeof v === 'string' && /^data:image\/(png|jpeg|gif|webp|bmp|svg\+xml);base64,[A-Za-z0-9+\/=]+$/.test(v) ? v : '';
let logo = (() => { try { return safeImg(localStorage.getItem(LS_LOGO)); } catch (e) { return ''; } })();

/* ---------- logo ---------- */
let logoAR = 1; // logo width / height, needed to size the QR center box
function measureLogo() {
  if (!logo) return;
  const im = new Image();
  im.onload = () => { const ar = (im.naturalWidth || 1) / (im.naturalHeight || 1); if (ar !== logoAR) { logoAR = ar; if (cfg.qrLogo) render(); } };
  im.src = logo;
}
function showLogo() {
  measureLogo();
  $('logoPrev').innerHTML = logo ? `<img src="${logo}" alt="logo">` : '無 Logo';
  $('btnLogoClear').style.display = logo ? '' : 'none';
}
function setLogo(dataUrl) {
  logo = dataUrl;
  try { if (logo) localStorage.setItem(LS_LOGO, logo); else localStorage.removeItem(LS_LOGO); }
  catch (e) { alert('Logo 太大，無法保存到瀏覽器（本次仍可使用）。請改用較小的圖片。'); }
  if (logo && $('logoMode').value === 'none') $('logoMode').value = 'replace';
  if (!logo) $('logoMode').value = 'none';
  showLogo(); render();
}
/* ---------- square icon for the QR center (separate from header logo) ---------- */
const LS_ICON = 'toola_qrlabel_qricon';
let qrIcon = (() => { try { return safeImg(localStorage.getItem(LS_ICON)); } catch (e) { return ''; } })();
let iconAR = 1;
function showIcon() {
  if (qrIcon) {
    const im = new Image();
    im.onload = () => { const ar = (im.naturalWidth || 1) / (im.naturalHeight || 1); if (ar !== iconAR) { iconAR = ar; if (cfg.qrLogo) render(); } };
    im.src = qrIcon;
  }
  $('iconPrev').innerHTML = qrIcon ? `<img src="${qrIcon}" alt="icon">` : '無圖示';
  $('btnIconClear').style.display = qrIcon ? '' : 'none';
}
function setIcon(dataUrl) {
  qrIcon = dataUrl;
  try { if (qrIcon) localStorage.setItem(LS_ICON, qrIcon); else localStorage.removeItem(LS_ICON); }
  catch (e) { alert('圖示太大，無法保存到瀏覽器（本次仍可使用）。請改用較小的圖片。'); }
  if (qrIcon) { $('qrLogoSrc').value = 'icon'; $('qrLogo').checked = true; }
  showIcon(); render();
}
// image used in the QR center: preferred source first, the other as fallback
function qrCenterImg() {
  const I = qrIcon ? { src: qrIcon, ar: iconAR, name: '方形圖示' } : null;
  const L = logo ? { src: logo, ar: logoAR, name: '標籤 Logo' } : null;
  return cfg.qrLogoSrc === 'logo' ? (L || I) : (I || L);
}

function loadLogoFile(file, done = setLogo) {
  if (!file) return;
  if (!/^image\//.test(file.type)) { alert('請選擇圖片檔（PNG / JPG / SVG …）'); return; }
  if (file.size > LOGO_MAX_FILE) { alert('圖片超過 5 MB，請先縮小。'); return; }
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      // downscale to keep localStorage small; keep transparency (PNG)
      let w = img.naturalWidth || 400, h = img.naturalHeight || 200;
      const k = Math.min(1, LOGO_MAX_PX / Math.max(w, h));
      w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      done(cv.toDataURL('image/png'));
    };
    img.onerror = () => alert('無法讀取這張圖片。');
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
}

/* ---------- config <-> form ---------- */
function toForm() {
  for (const k of FIELDS) {
    const el = $(k);
    if (el.type === 'checkbox') el.checked = !!cfg[k]; else el.value = cfg[k];
  }
}
function fromForm() {
  for (const k of FIELDS) {
    const el = $(k);
    if (el.type === 'checkbox') cfg[k] = el.checked;
    else if (el.type === 'number') cfg[k] = el.value === '' ? DEFAULTS[k] : Number(el.value);
    else cfg[k] = el.value;
  }
  saveJSON(LS_CFG, cfg);
}

/* ---------- label size presets ---------- */
const LS_PRESETS = 'toola_qrlabel_presets';
const BUILTIN_PRESETS = [
  { name: '50 × 25 mm（文字＋QR）', w: 50, h: 25, qrmm: 18, pt: 6.5, qrOnly: false },
  { name: '40 × 30 mm（文字＋QR）', w: 40, h: 30, qrmm: 16, pt: 6, qrOnly: false },
  { name: '60 × 40 mm（文字＋QR）', w: 60, h: 40, qrmm: 26, pt: 8.5, qrOnly: false },
  { name: '70 × 50 mm（文字＋QR）', w: 70, h: 50, qrmm: 32, pt: 10, qrOnly: false },
  { name: '100 × 50 mm（文字＋QR）', w: 100, h: 50, qrmm: 40, pt: 12, qrOnly: false },
  { name: '30 × 20 mm（文字＋QR）', w: 30, h: 20, qrmm: 14, pt: 4.5, qrOnly: false },
  { name: '25 × 25 mm（只 QR）', w: 25, h: 25, qrmm: 22, pt: 5, qrOnly: true },
  { name: '20 × 20 mm（只 QR）', w: 20, h: 20, qrmm: 17, pt: 5, qrOnly: true },
  { name: '15 × 15 mm（只 QR）', w: 15, h: 15, qrmm: 13, pt: 4, qrOnly: true },
];
let userPresets = loadJSON(LS_PRESETS, []);
const allPresets = () => BUILTIN_PRESETS.concat(userPresets);

function fillPresetSelect() {
  const opt = (p, i, tag) => `<option value="${i}">${esc(tag + p.name)}</option>`;
  $('sizePreset').innerHTML = '<option value="">自訂（直接改下方寬高）</option>' +
    `<optgroup label="常見尺寸">${BUILTIN_PRESETS.map((p, i) => opt(p, i, '')).join('')}</optgroup>` +
    (userPresets.length ? `<optgroup label="我的常用尺寸">${userPresets.map((p, i) => opt(p, BUILTIN_PRESETS.length + i, '★ ')).join('')}</optgroup>` : '');
}
// select the preset matching the current form values, else "custom"
function syncPreset() {
  const i = allPresets().findIndex(p => p.w === cfg.w && p.h === cfg.h && p.qrmm === cfg.qrmm && p.pt === cfg.pt && p.qrOnly === !!cfg.qrOnly && !!p.textOnly === !!cfg.textOnly);
  $('sizePreset').value = i < 0 ? '' : String(i);
  $('btnDelPreset').style.display = i >= BUILTIN_PRESETS.length ? '' : 'none';
}
function applyPreset() {
  const p = allPresets()[Number($('sizePreset').value)];
  if (!p || $('sizePreset').value === '') return;
  $('w').value = p.w; $('h').value = p.h; $('qrmm').value = p.qrmm; $('pt').value = p.pt; $('qrOnly').checked = p.qrOnly; $('textOnly').checked = !!p.textOnly;
}
function savePreset() {
  fromForm();
  const def = `${cfg.w} × ${cfg.h} mm${cfg.qrOnly ? '（只 QR）' : cfg.textOnly ? '（只文字）' : ''}`;
  const name = prompt('常用尺寸名稱（例如：客戶A 銘牌）', def);
  if (!name) return;
  userPresets = userPresets.filter(p => p.name !== name.trim());
  userPresets.push({ name: name.trim(), w: cfg.w, h: cfg.h, qrmm: cfg.qrmm, pt: cfg.pt, qrOnly: !!cfg.qrOnly, textOnly: !!cfg.textOnly });
  saveJSON(LS_PRESETS, userPresets);
  fillPresetSelect(); syncPreset();
}
function delPreset() {
  const i = Number($('sizePreset').value) - BUILTIN_PRESETS.length;
  if (i < 0 || !userPresets[i] || !confirm(`刪除常用尺寸「${userPresets[i].name}」？`)) return;
  userPresets.splice(i, 1);
  saveJSON(LS_PRESETS, userPresets);
  fillPresetSelect(); syncPreset();
}

/* ---------- template ---------- */
function fill(tpl, v, seq) {
  return tpl.replace(/\{([A-Z]+?)(\d*)\}/g, (m, k, n) => {
    if (k === 'SEQ') return n ? String(seq).padStart(Number(n), '0') : String(seq);
    return (k + n) in v ? v[k + n] : m;
  });
}
function dateVars(ds) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ds || '') || [null, '0000', '00', '00'];
  const [, Y, M, D] = m;
  return { YYYY: Y, YY: Y.slice(2), MM: M, DD: D, YYMMDD: Y.slice(2) + M + D, YYYYMMDD: Y + M + D };
}
function checkSN(sn) {
  if (sn.length !== 16) return `SN 長度 ${sn.length} 字，需要 16 字`;
  if (!/^[\x20-\x2B\x2D-\x7E]{11}\d{5}$/.test(sn)) return 'SN 須為英數字（不可有逗號），最後 5 碼為數字';
  return null;
}

// variables in a template that fill() cannot replace
function unknownVars(tpl, v) {
  return (tpl.match(/\{[A-Za-z]+\d*\}/g) || []).filter(m => !/^\{SEQ\d*\}$/.test(m) && !(m.slice(1, -1) in v));
}
const DATE_VAR = /\{(YYYY|YY|MM|DD|YYMMDD|YYYYMMDD)\}/;
function validDate(ds) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ds || '');
  return !!m && Number(m[1]) >= 2000;
}
// SN as the scan station reads it; keep in step with ToolA_SN_WebApp parseSN()
function scannedSN(raw) {
  const s = raw.replace(/^\][A-Za-z][0-9A-Za-z]/, '').trim(), f = {};
  if (s.startsWith('{')) {
    try { const o = JSON.parse(s); for (const k of Object.keys(o)) f[k.toUpperCase()] = String(o[k]); } catch (e) { /* not JSON */ }
  }
  if (f.SN === undefined && /^https?:\/\//i.test(s)) {
    try { new URL(s).searchParams.forEach((v, k) => { f[k.toUpperCase()] = v; }); } catch (e) { /* bad URL */ }
  }
  if (f.SN === undefined && /[=:]/.test(s)) {
    for (const part of s.split(/[;,&|\t\r\n]+/)) {
      const m = part.match(/^\s*([A-Za-z_]+)\s*[=:]\s*(.*?)\s*$/);
      if (m) f[m[1].toUpperCase()] = m[2];
    }
  }
  return (f.SN === undefined ? s : f.SN).trim();
}

const countOver = () => cfg.count > MAX_COUNT;
function build() {
  const base = Object.assign({ P: cfg.code, PN: cfg.pn, V: cfg.volt, A: cfg.amp }, dateVars(cfg.date));
  const count = Math.max(1, Math.min(MAX_COUNT, Math.floor(cfg.count) || 1));
  const start = Math.max(0, Math.floor(cfg.start) || 0);
  const out = [], seen = new Set();
  const lineTpls = cfg.qrOnly ? [] : cfg.lines.split(/\r?\n/);
  const usesDate = DATE_VAR.test([cfg.snTpl, cfg.noTpl, cfg.textOnly ? '' : cfg.qrTpl, ...lineTpls].join('\n'));
  for (let i = 0; i < count; i++) {
    const seq = start + i;
    const v = Object.assign({}, base);
    const errs = [], unk = unknownVars(cfg.snTpl, v);
    v.SN = fill(cfg.snTpl, v, seq);
    unk.push(...unknownVars(cfg.noTpl, v));
    v.NO = fill(cfg.noTpl, v, seq);
    const qr = fill(cfg.qrTpl, v, seq);
    if (!cfg.textOnly) unk.push(...unknownVars(cfg.qrTpl, v));
    for (const l of lineTpls) unk.push(...unknownVars(l, v));
    if (usesDate && !validDate(cfg.date)) errs.push('生產日期空白或不正確');
    const e = checkSN(v.SN); if (e) errs.push(e);
    if (seq > 99999) errs.push('流水號超過 99999');
    if (unk.length) errs.push(`不認得的變數 ${[...new Set(unk)].join(' ')}`);
    if (seen.has(v.SN)) errs.push('同一批 SN 重複（SN 樣板要有 {SEQ5}）');
    seen.add(v.SN);
    if (!cfg.textOnly && scannedSN(qr) !== v.SN) errs.push('掃描站讀不到 QR 裡的 SN（QR 內容請用 SN={SN}）');
    out.push({ seq, sn: v.SN, no: v.NO, qr, lines: cfg.lines.split(/\r?\n/).map(l => fill(l, v, seq)), errs });
  }
  return out;
}

/* ---------- QR ---------- */
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
const QUIET = 2; // modules of quiet zone drawn inside the SVG
function qrSvg(text, mm) {
  const q = qrcode(0, cfg.ecl);
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount(), size = n + QUIET * 2;
  // center logo: clear a module-aligned box (relies on error correction to recover it)
  let box = null, img = '';
  const ci = cfg.qrLogo ? qrCenterImg() : null;
  if (ci) {
    const fit = (v) => { let k = Math.max(3, Math.round(v)); if ((n - k) % 2) k++; return Math.min(k, n - 16); };
    const s = n * cfg.qrLogoPct / 100, ar = ci.ar;
    const bw = fit(ar >= 1 ? s : s * ar), bh = fit(ar >= 1 ? s / ar : s);
    box = { c0: (n - bw) / 2, r0: (n - bh) / 2, bw, bh };
    const pad = 0.6;
    img = `<image href="${ci.src}" x="${box.c0 + QUIET + pad}" y="${box.r0 + QUIET + pad}" width="${bw - 2 * pad}" height="${bh - 2 * pad}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  const inBox = (r, c) => box && r >= box.r0 && r < box.r0 + box.bh && c >= box.c0 && c < box.c0 + box.bw;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c) && !inBox(r, c)) d += `M${c + QUIET} ${r + QUIET}h1v1h-1z`;
  const cover = box ? box.bw * box.bh / (n * n) : 0;
  return { n, cover, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${mm}mm" height="${mm}mm" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/>${img}</svg>` };
}

/* ---------- render ---------- */
function headerHtml() {
  const useLogo = logo && cfg.logoMode !== 'none';
  const img = useLogo ? `<img src="${logo}" alt="" style="height:${cfg.logoH}mm">` : '';
  const co = !useLogo || cfg.logoMode === 'both' ? `<span class="co">${esc(cfg.company)}</span>` : '';
  return `<div class="hd${useLogo ? ' haslogo' : ''}${cfg.urlPos === 'below' ? ' urlbelow' : ''}"><span class="brand">${img}${co}</span><span class="url">${esc(cfg.url)}</span></div>`;
}
function linesHtml(lines) {
  return lines.map(l => `<div class="ln">${l.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ')}</div>`).join('');
}
function labelHtml(it) {
  if (cfg.textOnly) {   // no QR: text uses the whole label, SN (if ticked) is the last line
    it.modules = 0; it.cover = 0;
    const c = ['label', 'textonly', it.errs.length ? 'bad' : '', cfg.border ? 'bordered' : ''].join(' ');
    return `<div class="${c}" style="width:${cfg.w}mm;height:${cfg.h}mm;font-size:${cfg.pt}pt" title="${esc(it.sn)}">
<div class="txt">${headerHtml()}
${linesHtml(cfg.snUnder ? it.lines.concat('SN: ' + it.sn) : it.lines)}</div></div>`;
  }
  let qr = { n: 0, svg: '<div style="color:#c62828">QR 錯誤</div>' };
  try { qr = qrSvg(it.qr, cfg.qrmm); } catch (e) { it.errs.push('QR 內容太長，放不進 QR code'); }
  it.modules = qr.n; it.cover = qr.cover || 0;
  const cls = ['label', it.errs.length ? 'bad' : '', cfg.border ? 'bordered' : '', cfg.qrOnly ? 'qronly' : ''].join(' ');
  const qrBox = `<div class="qr">${qr.svg}${cfg.snUnder ? `<div class="snu">${esc(it.sn)}</div>` : ''}</div>`;
  if (cfg.qrOnly) return `<div class="${cls}" style="width:${cfg.w}mm;height:${cfg.h}mm;font-size:${cfg.pt}pt" title="${esc(it.qr)}">${qrBox}</div>`;
  return `<div class="${cls}" style="width:${cfg.w}mm;height:${cfg.h}mm;font-size:${cfg.pt}pt" title="${esc(it.qr)}">
<div class="txt">${headerHtml()}
${linesHtml(it.lines)}</div>
<div class="qr">${qr.svg}${cfg.snUnder ? `<div class="snu">${esc(it.sn)}</div>` : ''}</div></div>`;
}

function render() {
  // center logo needs high error correction
  if ($('qrLogo').checked && ($('ecl').value === 'L' || $('ecl').value === 'M')) $('ecl').value = 'H';
  document.querySelectorAll('.qrlogo-only').forEach(e => { e.style.display = $('qrLogo').checked ? '' : 'none'; });
  fromForm();
  items = build();
  const sheet = $('sheet');
  const htmls = items.map(labelHtml);
  sheet.className = cfg.mode;
  document.querySelectorAll('.a4only').forEach(e => { e.style.display = cfg.mode === 'a4' ? '' : 'none'; });
  document.querySelectorAll('.roll2only').forEach(e => { e.style.display = cfg.mode === 'roll2' ? '' : 'none'; });
  document.querySelectorAll('.gapfield').forEach(e => { e.style.display = cfg.mode === 'roll' ? 'none' : ''; });
  document.querySelectorAll('.rollonly').forEach(e => { e.style.display = cfg.mode === 'a4' ? 'none' : ''; });

  // label printer: optionally rotate each page 90° so the browser sends a portrait page
  // (Chrome sends width > height pages as landscape, which some drivers rotate again)
  const rot = cfg.mode === 'a4' ? 0 : (Number(cfg.rot) || 0);
  const rotWrap = (html, w, h) => {
    if (!rot) return html;
    const t = rot > 0 ? `translateX(${h}mm) rotate(90deg)` : `translateY(${w}mm) rotate(-90deg)`;
    return `<div class="rpage" style="width:${h}mm;height:${w}mm"><div class="rin" style="width:${w}mm;height:${h}mm;transform:${t}">${html}</div></div>`;
  };
  // pageAuto: no @page size, so Chrome uses the driver's paper as-is and does not
  // switch a width > height page to landscape (which the driver then rotates again)
  const pageAuto = cfg.mode !== 'a4' && cfg.pageAuto;
  const pageSize = (w, h) => pageAuto ? null : rot ? `${h}mm ${w}mm` : `${w}mm ${h}mm`;
  const pageRule = (w, h) => { const s = pageSize(w, h); return s ? `@page{size:${s};margin:0}` : '@page{margin:0}'; };
  const rotNote = (rot ? `｜已${rot > 0 ? '順' : '逆'}時針旋轉 90°，瀏覽器送出直向頁面` : '') +
    (pageAuto ? '｜頁面尺寸交給驅動程式：列印對話框「紙張大小」要選這個尺寸的紙張，「版面配置」選直向' : '');

  let pageW = 0;   // label-printer page width (mm); 0 for A4
  if (cfg.mode === 'a4') {
    const cols = Math.max(1, Math.floor((210 - 2 * cfg.margin + cfg.gap) / (cfg.w + cfg.gap)));
    const rows = Math.max(1, Math.floor((297 - 2 * cfg.margin + cfg.gap) / (cfg.h + cfg.gap)));
    const per = cols * rows, pages = [];
    for (let i = 0; i < htmls.length; i += per) {
      pages.push(`<div class="page" style="display:grid;grid-template-columns:repeat(${cols},${cfg.w}mm);gap:${cfg.gap}mm;align-content:start">${htmls.slice(i, i + per).join('')}</div>`);
    }
    sheet.innerHTML = pages.join('');
    $('pageStyle').textContent = `@page{size:A4;margin:${cfg.margin}mm}
@media print{#sheet .page{break-after:page;page-break-after:always}#sheet .page:last-child{break-after:auto;page-break-after:auto}}
@media screen{#sheet .page{background:#fff;padding:${cfg.margin}mm;width:210mm;min-height:297mm;box-shadow:0 1px 4px rgba(0,0,0,.3)}}`;
    $('info').textContent = `A4 每頁 ${cols} × ${rows} = ${per} 張，共 ${pages.length} 頁`;
  } else if (cfg.mode === 'roll2') {
    // two-across label roll: one page = left + right label
    const edge = Math.max(0, cfg.edge), gap = Math.max(0, cfg.gap);
    const pw = +(2 * cfg.w + gap + 2 * edge).toFixed(2);
    pageW = pw;
    const pages = [];
    for (let i = 0; i < htmls.length; i += 2) {
      pages.push(rotWrap(`<div class="page2" style="width:${pw}mm;height:${cfg.h}mm;padding:0 ${edge}mm;gap:${gap}mm">${htmls.slice(i, i + 2).join('')}</div>`, pw, cfg.h));
    }
    sheet.innerHTML = pages.join('');
    $('pageStyle').textContent = pageRule(pw, cfg.h);
    $('info').textContent = `標籤機一排 2 張：紙張尺寸設 ${pw} × ${cfg.h} mm，邊界 0，縮放 100%｜共 ${pages.length} 排` +
      (htmls.length % 2 ? '（最後一排只印左邊）' : '') + rotNote;
  } else {
    pageW = cfg.w;
    sheet.innerHTML = htmls.map(x => rotWrap(x, cfg.w, cfg.h)).join('');
    $('pageStyle').textContent = pageRule(cfg.w, cfg.h);
    $('info').textContent = `標籤機：紙張尺寸設 ${cfg.w} × ${cfg.h} mm，邊界 0，縮放 100%` + rotNote;
  }

  fitText();
  syncPreset();
  tplDirty();
  // logo <img> has no width until decoded: refit once images are ready
  const imgs = [...sheet.querySelectorAll('.brand img')];
  if (imgs.length) Promise.all(imgs.map(i => i.decode().catch(() => {}))).then(() => { fitText(true); warnSmallText(); });

  // module size check (phone camera / 2D imager need roughly >= 0.25 mm)
  const maxMod = Math.max(0, ...items.map(i => i.modules || 0));
  if (maxMod) {
    const mod = cfg.qrmm / (maxMod + QUIET * 2);
    const info = $('info');
    info.textContent += `｜QR ${maxMod}×${maxMod} 模組，每格 ${mod.toFixed(2)} mm`;
    info.className = 'hint' + (mod < 0.25 ? ' warn' : '');
    if (mod < 0.25) info.textContent += '（太小，建議加大 QR 或縮短內容）';
  }
  if (cfg.qrLogo && !cfg.textOnly) {
    const inf = $('info');
    const ci = qrCenterImg();
    if (!ci) { inf.textContent += '｜QR 中間 Logo：請先上傳方形圖示或 Logo'; inf.className = 'hint warn'; }
    else {
      const cov = Math.max(0, ...items.map(i => i.cover || 0));
      const lim = cfg.ecl === 'H' ? 0.09 : 0.05;   // keep well under the EC budget (H≈30%, Q≈25% codewords)
      const fb = (cfg.qrLogoSrc === 'icon') !== (ci.src === qrIcon) ? '（指定的圖片未上傳，暫用另一張）' : '';
      inf.textContent += `｜中間用${ci.name}${fb}，蓋住 ${(cov * 100).toFixed(1)}% 面積`;
      if (ci.ar > 1.6 || ci.ar < 0.6) inf.textContent += '｜圖片不是方形，中間會很小';
      if (cov > lim) { inf.textContent += '（太大，可能掃不到，請調小）'; inf.className = 'hint warn'; }
    }
  }
  const room = cfg.qrOnly ? Math.min(cfg.w, cfg.h) - (cfg.snUnder ? 2.5 : 0) : cfg.h - 2;
  if (!cfg.textOnly && cfg.qrmm > room) { $('info').textContent += '｜QR 比標籤高'; $('info').className = 'hint warn'; }
  if (pageW > PRINTER_MAX_W) {
    $('info').textContent += `｜頁寬 ${pageW} mm 超過標籤機最大列印寬度 ${PRINTER_MAX_W} mm（TSC TTP-345），右側會被切掉，請縮小標籤寬、間距或留白`;
    $('info').className = 'hint warn';
  }

  warnSmallText();

  const bad = items.filter(i => i.errs.length);
  const dup = items.filter(i => printed.has(i.sn));
  const first = items[0], last = items[items.length - 1];
  $('summary').innerHTML = `共 ${items.length} 張｜SN ${esc(first.sn)} ～ ${esc(last.sn)}｜NO ${esc(first.no)} ～ ${esc(last.no)}　` +
    (bad.length ? `<span class="bad">${bad.length} 張有錯誤</span>` : '<span class="ok">格式正確</span>') +
    (countOver() ? `　<span class="bad">張數 ${esc(cfg.count)} 超過一批上限 ${MAX_COUNT}，請分批列印</span>` : '') +
    (validDate(cfg.date) && cfg.date !== today() ? `　<span class="bad">生產日期 ${esc(cfg.date)} 不是今天</span>` : '') +
    (dup.length ? `　<span class="bad">${dup.length} 張已列印過</span>` : '');
  const errs = [];
  for (const i of bad.slice(0, 20)) errs.push(`#${i.seq} ${i.sn}：${i.errs.join('、')}`);
  if (dup.length) errs.push(`已列印過：${dup.slice(0, 10).map(i => i.sn).join('、')}${dup.length > 10 ? ' …' : ''}`);
  $('errors').innerHTML = errs.map(e => `<li>${esc(e)}</li>`).join('');
}

/* runs last: the checks above reset the status line's class */
function warnSmallText() {
  const info = $('info');
  info.textContent = info.textContent.replace(/｜最小的字只有[^｜]*/, '');
  if (!minPt || minPt >= MIN_PRINT_PT) return;
  info.textContent += `｜最小的字只有 ${minPt.toFixed(1)} pt，標籤機可能印不清楚（建議 ${MIN_PRINT_PT} pt 以上）：請清空網址${cfg.url && cfg.urlPos !== 'below' ? '或把網址改到下一行' : ''}、縮短內文${cfg.textOnly ? '或調大文字大小' : '或縮小 QR'}`;
  info.className = 'hint warn';
}

/* shrink a label's text block until every line fits (width and height) */
const MIN_PRINT_PT = 4;   // below this, strokes are ~1 dot wide at 300 dpi and print broken
let minPt = 0;            // smallest text on the sheet after fitting (pt)
function shrinkText(t, roomH) {
  let scale = 1;
  t.style.fontSize = '';
  for (let k = 0; k < 12; k++) {
    const over = [...t.querySelectorAll('.ln')].some(e => e.scrollWidth > e.clientWidth + 0.5) || t.scrollHeight > roomH;
    if (!over) break;
    scale *= 0.94;
    t.style.fontSize = (scale * 100).toFixed(1) + '%';
  }
  return scale;
}
/* label printer: SN under the QR as large as the QR width and the label height allow */
function fitSN(list) {
  const room = s => {
    const box = s.parentElement, lab = box.parentElement, svg = box.querySelector('svg');
    if (!svg) return null;
    const cs = getComputedStyle(lab);
    return { box, w: svg.getBoundingClientRect().width, h: lab.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) };
  };
  const fits = (s, r) => s.scrollWidth <= r.w + 0.5 && r.box.scrollHeight <= r.h + 0.5;
  const fit1 = s => {
    const r = room(s);
    if (r) for (let pt = 7; pt >= 3; pt -= 0.1) { s.style.fontSize = pt.toFixed(1) + 'pt'; if (fits(s, r)) break; }
  };
  if (!list.length) return;
  fit1(list[0]);
  const rest = list.slice(1);
  rest.forEach(s => { s.style.fontSize = list[0].style.fontSize; });
  rest.filter(s => { const r = room(s); return r && !fits(s, r); }).forEach(fit1);
}
function fitText(late) {
  const thermal = cfg.mode !== 'a4';
  const roomH = t => {
    const lab = t.parentElement, cs = getComputedStyle(lab);
    return lab.clientHeight - (thermal ? parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) : 0);
  };
  const urlOver = u => u && u.scrollWidth > u.clientWidth + 0.5;
  const fit1 = t => {   // returns true if anything had to shrink
    const h = roomH(t);
    let shrunk = false;
    t.classList.remove('wrap');
    let scale = shrinkText(t, h);
    // label printer: wrapping long lines at spaces keeps the text larger than shrinking them
    if (thermal && scale < 1) {
      t.classList.add('wrap');
      const ws = shrinkText(t, h);
      if (ws > scale) scale = ws;
      else { t.classList.remove('wrap'); scale = shrinkText(t, h); }
    }
    // header URL shrinks on its own so a wide logo does not shrink the body text
    const u = t.querySelector('.hd .url');
    if (u) {
      const b = cfg.urlPos === 'below' ? 1 : 0.8;   // same as .url font-size in style.css
      let us = 1;
      u.style.fontSize = '';
      while (urlOver(u) && us > 0.45) { us *= 0.92; u.style.fontSize = (b * us).toFixed(3) + 'em'; }
      if (us < 1) shrunk = true;
    }
    return shrunk || scale < 1;
  };
  // labels of a batch differ only in the serial: fit the first, copy to the rest in one
  // write pass, check them in one read pass, and refit only those that still overflow
  const txts = [...document.querySelectorAll('#sheet .label .txt')];
  let shrunk = false;
  if (txts.length) {
    const t0 = txts[0], u0 = t0.querySelector('.hd .url');
    shrunk = fit1(t0);
    const rest = txts.slice(1);
    rest.forEach(t => {
      t.className = t0.className; t.style.fontSize = t0.style.fontSize;
      const u = t.querySelector('.hd .url'); if (u && u0) u.style.fontSize = u0.style.fontSize;
    });
    rest.filter(t => [...t.querySelectorAll('.ln')].some(e => e.scrollWidth > e.clientWidth + 0.5) || t.scrollHeight > roomH(t))
      .forEach(t => { if (fit1(t)) shrunk = true; });
  }
  if (thermal) fitSN([...document.querySelectorAll('#sheet .label .snu')]);
  const sizes = [...document.querySelectorAll('#sheet .label .ln, #sheet .label .url, #sheet .label .snu')]
    .filter(e => e.textContent.trim()).map(e => parseFloat(getComputedStyle(e).fontSize) * 0.75);
  minPt = thermal && sizes.length ? Math.min(...sizes) : 0;
  const info = $('info');
  const add = s => { if (!info.textContent.includes(s)) info.textContent += s; };
  if (shrunk) add('｜文字過長，已自動縮小');
  const lg = document.querySelector('#sheet .label .brand img');
  if (lg && late && lg.offsetWidth > lg.closest('.txt').clientWidth * 0.75) {
    add('｜Logo 太寬，請調小 Logo 高度'); info.className = 'hint warn';
  }
}

/* ---------- label templates (all label settings + logo + icon; not the batch fields) ---------- */
const LS_TPL = 'toola_qrlabel_templates';
const LS_TPL_CUR = 'toola_qrlabel_tplcur';
const BATCH_FIELDS = ['start', 'count', 'date'];
const TPL_FIELDS = FIELDS.filter(k => !BATCH_FIELDS.includes(k));
let templates = loadJSON(LS_TPL, []);
// built-in template (default_template.js): listed first, never stored; a saved template
// with the same name takes its place
const BUILTIN_TPL = typeof DEFAULT_TEMPLATE === 'object' && validTemplate(DEFAULT_TEMPLATE) ? DEFAULT_TEMPLATE : null;
if (BUILTIN_TPL && !templates.some(t => t.name === BUILTIN_TPL.name)) templates.unshift(BUILTIN_TPL);
let tplCur = (() => { try { return localStorage.getItem(LS_TPL_CUR) || ''; } catch (e) { return ''; } })();

function makeTemplate(name) {
  fromForm();
  const c = {};
  for (const k of TPL_FIELDS) c[k] = cfg[k];
  return { app: 'ToolA_QR_Label', version: 1, name, savedAt: new Date().toISOString(), cfg: c, logo, qrIcon };
}
function validTemplate(t) {
  return t && t.app === 'ToolA_QR_Label' && typeof t.cfg === 'object' && t.cfg !== null;
}
function fillTplSelect() {
  $('tplSel').innerHTML = templates.length
    ? templates.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')
    : '<option value="">（尚無範本）</option>';
  const i = templates.findIndex(t => t.name === tplCur);
  if (i >= 0) $('tplSel').value = String(i);
  const has = templates.length > 0;
  $('btnTplLoad').disabled = $('btnTplDel').disabled = !has;
  tplDirty();
}
// show whether the form still matches the current template
function tplDirty() {
  const t = templates.find(x => x.name === tplCur);
  let s = '';
  if (t) {
    const same = TPL_FIELDS.every(k => String(k in t.cfg ? t.cfg[k] : DEFAULTS[k]) === String(cfg[k])) && (t.logo || '') === logo && (t.qrIcon || '') === qrIcon;
    s = `目前：${tplCur}${same ? '' : '（已修改，尚未存檔）'}`;
  }
  $('tplCur').textContent = s;
}
function setTplCur(name) {
  tplCur = name;
  try { localStorage.setItem(LS_TPL_CUR, name); } catch (e) { /* ignore */ }
  fillTplSelect();
}
function saveTemplates() {
  try { localStorage.setItem(LS_TPL, JSON.stringify(templates.filter(t => !t.builtin))); return true; }
  catch (e) { alert('瀏覽器空間不足，範本沒有存入清單。\n可改用「匯出範本檔」存成檔案，或刪除舊範本、改用較小的 Logo。'); return false; }
}
function applyTemplate(t) {
  // batch fields (start/count/date) kept; fields missing from an older template
  // (e.g. edge, rot) fall back to defaults instead of keeping the current value
  for (const k of TPL_FIELDS) cfg[k] = k in t.cfg ? t.cfg[k] : DEFAULTS[k];
  logo = safeImg(t.logo); qrIcon = safeImg(t.qrIcon);
  if ((t.logo && !logo) || (t.qrIcon && !qrIcon)) alert('範本裡的圖片格式不正確，已略過圖片。');
  try {
    if (logo) localStorage.setItem(LS_LOGO, logo); else localStorage.removeItem(LS_LOGO);
    if (qrIcon) localStorage.setItem(LS_ICON, qrIcon); else localStorage.removeItem(LS_ICON);
  } catch (e) { /* still usable this session */ }
  toForm(); showLogo(); showIcon();
  setTplCur(t.name);
  render();
}
function tplSaveAs() {
  const name = (prompt('範本名稱（例如：MVS15 50×25 銘牌）', tplCur || cfg.pn) || '').trim();
  if (!name) return;
  const i = templates.findIndex(t => t.name === name);
  if (i >= 0 && !confirm(`範本「${name}」已存在，要覆蓋嗎？`)) return;
  const t = makeTemplate(name);   // a user copy: no builtin flag, so it is stored
  const backup = templates.slice();
  if (i >= 0) templates[i] = t; else templates.push(t);
  if (!saveTemplates()) { templates = backup; return; }
  setTplCur(name);
}
function tplLoad() {
  const t = templates[Number($('tplSel').value)];
  if (t) applyTemplate(t);
}
function tplDelete() {
  const i = Number($('tplSel').value), t = templates[i];
  if (t && t.builtin) { alert('內建範本不能刪除。'); return; }
  if (!t || !confirm(`刪除範本「${t.name}」？`)) return;
  templates.splice(i, 1); saveTemplates();
  if (tplCur === t.name) setTplCur(''); else fillTplSelect();
}
function tplExport() {
  const name = tplCur || cfg.pn || '標籤範本';
  const t = makeTemplate(name);
  const blob = new Blob([JSON.stringify(t, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `標籤範本_${name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function tplImport(file) {
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    let t;
    try { t = JSON.parse(rd.result); } catch (e) { alert('不是有效的範本檔（JSON 格式錯誤）。'); return; }
    if (!validTemplate(t)) { alert('這個檔案不是 QR 標籤範本。'); return; }
    delete t.builtin;   // an imported file is always a user template
    t.name = String(t.name || file.name.replace(/\.json$/i, '')).trim();
    const i = templates.findIndex(x => x.name === t.name);
    if (i < 0 || confirm(`清單中已有範本「${t.name}」，要用匯入的檔案覆蓋嗎？\n（按取消則只套用、不覆蓋清單）`)) {
      const backup = templates.slice();
      if (i >= 0) templates[i] = t; else templates.push(t);
      if (!saveTemplates()) templates = backup;
    }
    applyTemplate(t);
  };
  rd.readAsText(file, 'utf-8');
}

/* ---------- history ---------- */
function renderHist() {
  $('hist').innerHTML = hist.slice().reverse().slice(0, 200).map(h =>
    `<tr><td>${esc(h.time)}</td><td>${esc(h.pn)}</td><td class="mono">${esc(h.first)} ～ ${esc(h.last)}</td><td>${h.count}</td></tr>`).join('');
}
function recordBatch() {
  const t = new Date();
  hist.push({ time: t.toLocaleString('zh-TW', { hour12: false }), pn: cfg.pn, first: items[0].sn, last: items[items.length - 1].sn, count: items.length });
  if (hist.length > 2000) hist = hist.slice(-2000);
  items.forEach(i => printed.add(i.sn));
  let arr = [...printed]; if (arr.length > 100000) { arr = arr.slice(-100000); printed = new Set(arr); }
  saveJSON(LS_HIST, hist); saveJSON(LS_PRINTED, arr);
  renderHist();
}
function nextBatch() {
  $('start').value = items[items.length - 1].seq + 1;
  render();
}

/* ---------- actions ---------- */
let printing = false;
const overMsg = () => `張數 ${cfg.count} 超過一批上限 ${MAX_COUNT} 張，請分批。`;
// page left open past midnight: move the date on, unless the operator picked another one
function rollDate() {
  const d = today();
  if (printing || d === autoDay) return;
  const follow = $('date').value === autoDay;
  autoDay = d;
  if (follow) $('date').value = d;
  render();
}
window.addEventListener('focus', rollDate);
setInterval(rollDate, 60000);
function doPrint() {
  rollDate();
  render();
  if (countOver()) { alert(overMsg()); return; }
  const bad = items.filter(i => i.errs.length);
  if (bad.length) { alert(`有 ${bad.length} 張標籤格式錯誤（紅框），請修正後再列印。\n${bad[0].errs.join('、')}`); return; }
  if (validDate(cfg.date) && cfg.date !== today() && !confirm(`生產日期是 ${cfg.date}，不是今天（${today()}）。\n確定要用這個日期列印？`)) return;
  const dup = items.filter(i => printed.has(i.sn));
  if (dup.length && !confirm(`其中 ${dup.length} 張 SN 已經列印過（例如 ${dup[0].sn}）。\n確定要重印？`)) return;
  printing = true;
  window.print();
}
window.addEventListener('afterprint', () => {
  if (printing !== true) return;
  printing = 'closing';   // keep rollDate() from changing the batch before it is recorded
  setTimeout(() => {
    if (confirm(`列印完成了嗎？\n按「確定」記錄這批（${items[0].sn} ～ ${items[items.length - 1].sn}），並把起始流水號推進到 ${items[items.length - 1].seq + 1}。\n按「取消」則不記錄。`)) {
      recordBatch(); nextBatch();
    }
    printing = false;
  }, 50);
});

function exportCsv() {
  render();
  if (countOver()) { alert(overMsg()); return; }
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [['流水號', 'SN', 'NO', '型號', 'QR內容', '檢查'].map(q).join(',')];
  for (const i of items) rows.push([i.seq, i.sn, i.no, cfg.pn, i.qr, i.errs.join(' / ') || 'OK'].map(q).join(','));
  const blob = new Blob(['﻿' + rows.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `QR標籤_${items[0].sn}_${items.length}張.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

if (firstRun && BUILTIN_TPL) {
  for (const k of TPL_FIELDS) cfg[k] = k in BUILTIN_TPL.cfg ? BUILTIN_TPL.cfg[k] : DEFAULTS[k];
  tplCur = BUILTIN_TPL.name;
  try { localStorage.setItem(LS_TPL_CUR, tplCur); } catch (e) { /* ignore */ }
}
toForm();
if (!logo) $('logoMode').value = cfg.logoMode = 'none';
showLogo();
$('logoFile').addEventListener('change', e => { loadLogoFile(e.target.files[0]); e.target.value = ''; });
$('btnLogoClear').onclick = () => setLogo('');
showIcon();
$('iconFile').addEventListener('change', e => { loadLogoFile(e.target.files[0], setIcon); e.target.value = ''; });
$('btnIconClear').onclick = () => setIcon('');
fillTplSelect();
$('btnTplLoad').onclick = tplLoad;
$('btnTplSave').onclick = tplSaveAs;
$('btnTplDel').onclick = tplDelete;
$('btnTplExport').onclick = tplExport;
$('tplFile').addEventListener('change', e => { tplImport(e.target.files[0]); e.target.value = ''; });
fillPresetSelect();
// the two "only" options exclude each other (before the generic render listener)
$('qrOnly').addEventListener('input', () => { if ($('qrOnly').checked) $('textOnly').checked = false; });
$('textOnly').addEventListener('input', () => { if ($('textOnly').checked) $('qrOnly').checked = false; });
$('sizePreset').addEventListener('input', applyPreset);   // must run before the generic render listener
$('btnSavePreset').onclick = savePreset;
$('btnDelPreset').onclick = delPreset;
document.querySelectorAll('main input, main select, main textarea').forEach(el => el.addEventListener('input', render));
$('btnPrint').onclick = doPrint;
$('btnCsv').onclick = exportCsv;
$('btnNext').onclick = nextBatch;
$('btnClearHist').onclick = () => {
  if (!confirm('清除列印紀錄與「已列印過」名單？')) return;
  hist = []; printed = new Set(); saveJSON(LS_HIST, hist); saveJSON(LS_PRINTED, []); renderHist(); render();
};
render();
renderHist();
