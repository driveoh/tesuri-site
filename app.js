// ==========================================
// Supabase 設定（ご自身の値に書き換えてください）
// ==========================================
const SUPABASE_URL = 'https://vxnbzbszpvxtudyzvenf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_xdxRt760MATR69nbjeKiLg_RU1raaGY';
const STORAGE_BUCKET = 'tesuri-images';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ==========================================
// 出力解像度・ズーム・ペン色設定
// ==========================================
const EXPORT_SIZE = 1000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const SHAPE_PEN_COLORS = {
  1: '#0000ff',
  2: '#96ff28',
  3: '#f4d60a'
};

function getPenColorByShape(shapeId) {
  return SHAPE_PEN_COLORS[Number(shapeId)] || SHAPE_PEN_COLORS[1];
}

// ==========================================
// 状態管理
// ==========================================
const state = {
  nickname: localStorage.getItem('tesuri_nickname') || '',
  isFirstPostFlow: false,
  selection: {
    bg: 1,
    shape: 1,
    genre: 1,
    attach: 1,
    fullUrl: ''
  },
  tempCompletedImage: '',
  posts: [],
  isSubmitting: false,
  isPanZoomMode: false
};

let fabricCanvas = null;
let manifestData = null;

// ==========================================
// manifest.json / 背景ID解決 / 仮画像ヘルパー
// ==========================================
async function loadManifest() {
  try {
    const res = await fetch('./manifest.json', { cache: 'no-store' });
    if (!res.ok) {
      console.warn('manifest.json のHTTPステータス異常:', res.status);
      return;
    }
    manifestData = await res.json();
  } catch (err) {
    console.warn('manifest.json の読み込みに失敗したため仮素材を使用します:', err);
  }
}

function resolveItemBg(item) {
  if (item && typeof item.bg === 'number') return item.bg;
  return manifestData?.defaultBg ?? state.selection.bg ?? 1;
}

// manifest.json が読めないときのフォールバック用（.webp に統一）
const AVAILABLE_IMAGES = new Set([
  'images/bg1_shape1_wall_001.webp'
]);

function getSituationImageUrl(bg, shape, attach) {
  const padded = String(attach).padStart(3, '0');
  const webpPath = `images/bg${bg}_shape${shape}_wall_${padded}.webp`;
  if (AVAILABLE_IMAGES.has(webpPath)) {
    return webpPath;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');

  const bgColors = ['#eef6f0', '#eef2f8', '#fdf5ec'];
  ctx.fillStyle = bgColors[(bg - 1) % bgColors.length];
  ctx.fillRect(0, 0, 600, 600);

  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 600; i += 60) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 600); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(600, i); ctx.stroke();
  }

  ctx.strokeStyle = '#666666';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const offsetY = attach === 1 ? 380 : attach === 2 ? 280 : 180;
  if (shape === 1) {
    ctx.moveTo(150, offsetY);
    ctx.lineTo(450, offsetY);
  } else if (shape === 2) {
    ctx.moveTo(150, offsetY + 40);
    ctx.quadraticCurveTo(300, offsetY - 80, 450, offsetY + 40);
  } else {
    ctx.moveTo(150, offsetY);
    ctx.bezierCurveTo(225, offsetY - 70, 375, offsetY + 70, 450, offsetY);
  }
  ctx.stroke();

  ctx.fillStyle = '#888888';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`仮素材: 背景${bg} / 形${shape} / つき方${attach}`, 24, 44);

  return canvas.toDataURL('image/png');
}

// Data URL（base64）を Blob に変換してStorageへアップロードしやすくする
function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)[1];
  const binary = atob(parts[1]);
  const len = binary.length;
  const u8arr = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    u8arr[i] = binary.charCodeAt(i);
  }
  return new Blob([u8arr], { type: mime });
}

// ==========================================
// 初期化処理
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  updateNicknameUI();
  setupEventListeners();
  await loadManifest();
  await fetchPostsFromSupabase();
});

// Supabaseから投稿一覧を取得（新着順）
async function fetchPostsFromSupabase() {
  const { data, error } = await supabaseClient
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('投稿の取得に失敗しました:', error);
    return;
  }

  state.posts = data || [];
  renderPostList();
}

// ==========================================
// 画面遷移・モーダル制御
// ==========================================
function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  document.getElementById(screenId).classList.add('active');
  window.scrollTo(0, 0);
}

function openModal(modalId) {
  document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.add('hidden');
}

// ==========================================
// ニックネーム管理
// ==========================================
function updateNicknameUI() {
  const badge = document.getElementById('btn-edit-nickname');
  badge.textContent = state.nickname ? state.nickname : '未設定';
}

function openNicknameModal(proceedToSelectAfter) {
  state.isFirstPostFlow = proceedToSelectAfter;
  const input = document.getElementById('input-nickname');
  const saveBtn = document.getElementById('btn-save-nickname');
  input.value = state.nickname;
  saveBtn.disabled = input.value.trim().length === 0;
  openModal('modal-nickname');
  input.focus();
}

// ==========================================
// 背景・手すり選択モーダル（manifest.json対応）
// ==========================================
function openSelectModal() {
  state.selection = {
    bg: manifestData?.defaultBg ?? 1,
    shape: 1,
    genre: 1,
    attach: 1,
    fullUrl: ''
  };
  renderSelectModalUI();
  openModal('modal-select');
}

function getCurrentShapeObj() {
  if (!manifestData?.shapes) return null;
  return manifestData.shapes.find((s) => s.id === state.selection.shape) || manifestData.shapes[0] || null;
}

function getCurrentGenreObj() {
  const shapeObj = getCurrentShapeObj();
  if (!shapeObj?.genres) return null;
  return shapeObj.genres.find((g) => g.id === state.selection.genre) || shapeObj.genres[0] || null;
}

function createThumbCard(src, id, isSelected, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `thumb-card${isSelected ? ' is-selected' : ''}`;
  btn.setAttribute('aria-label', `バリエーション ${id}`);

  const img = document.createElement('img');
  img.src = src;
  img.alt = `バリエーション ${id}`;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.addEventListener('error', () => {
    console.warn('サムネ読み込み失敗:', src);
  });

  btn.appendChild(img);
  btn.addEventListener('click', onClick);
  return btn;
}

function renderSelectModalUI() {
  const shapeObj = getCurrentShapeObj();

  document.querySelectorAll('#shape-buttons .seg-btn').forEach((btn) => {
    const id = Number(btn.dataset.shape);
    btn.classList.toggle('is-active', id === state.selection.shape);
  });

  const GENRE_DISPLAY_LABELS = {
    1: '壁から',
    2: '床から',
    3: '他から'
  };

  document.querySelectorAll('#genre-tabs .genre-tab').forEach((btn) => {
    const id = Number(btn.dataset.genre);
    if (GENRE_DISPLAY_LABELS[id]) {
      btn.textContent = GENRE_DISPLAY_LABELS[id];
    }
    btn.classList.toggle('is-active', id === state.selection.genre);
  });

  const strip = document.getElementById('thumb-strip');
  if (!strip) return;
  strip.innerHTML = '';

  const genreObj = getCurrentGenreObj();
  const items = genreObj?.items?.length ? genreObj.items : null;

  if (!items) {
    const fallbackUrl = getSituationImageUrl(
      state.selection.bg,
      state.selection.shape,
      state.selection.attach
    );
    state.selection.fullUrl = fallbackUrl;
    strip.appendChild(createThumbCard(fallbackUrl, state.selection.attach, true, () => {
      state.selection.fullUrl = fallbackUrl;
    }));
    return;
  }

  const hasSelected = items.some((it) => it.id === state.selection.attach);
  if (!hasSelected) {
    state.selection.attach = items[0].id;
  }

  items.forEach((item) => {
    const isSelected = item.id === state.selection.attach;
    const fullUrl = item.full || item.thumb;
    if (isSelected) {
      state.selection.bg = resolveItemBg(item);
      state.selection.fullUrl = fullUrl;
    }

    const card = createThumbCard(item.thumb || fullUrl, item.id, isSelected, () => {
      state.selection.bg = resolveItemBg(item);
      state.selection.attach = item.id;
      state.selection.fullUrl = fullUrl;
      renderSelectModalUI();
    });
    strip.appendChild(card);
  });
}

// ==========================================
// 「描く / 動かす」モード切替
// ==========================================
function updateModeUI() {
  const btn = document.getElementById('btn-toggle-mode');
  if (btn) {
    btn.textContent = state.isPanZoomMode ? '    描く    ' : '動かす（拡大・移動）';
    btn.setAttribute('aria-pressed', String(state.isPanZoomMode));
  }

  if (fabricCanvas) {
    fabricCanvas.isDrawingMode = !state.isPanZoomMode;
    fabricCanvas.selection = false;
    fabricCanvas.skipTargetFind = true;
    fabricCanvas.discardActiveObject();
    fabricCanvas.requestRenderAll();
  }
}

function setPanZoomMode(enablePanZoom) {
  state.isPanZoomMode = enablePanZoom;
  updateModeUI();
}

// ==========================================
// ビューポート制限
// ==========================================
function clampViewportTransform(canvas) {
  const zoom = canvas.getZoom();
  const vpt = canvas.viewportTransform;
  const width = canvas.getWidth();
  const height = canvas.getHeight();
  const scaledW = width * zoom;
  const scaledH = height * zoom;

  if (scaledW <= width) {
    vpt[4] = (width - scaledW) / 2;
  } else {
    vpt[4] = Math.min(0, Math.max(width - scaledW, vpt[4]));
  }

  if (scaledH <= height) {
    vpt[5] = (height - scaledH) / 2;
  } else {
    vpt[5] = Math.min(0, Math.max(height - scaledH, vpt[5]));
  }
}

// ==========================================
// 「動かすモード」時のパン＆ピンチズーム設定
// ==========================================
function setupPanZoomHandlers(canvas, upperEl) {
  let isDragging = false;
  let lastPoint = null;
  let isPinching = false;
  let lastPinchDist = 0;
  let lastPinchMid = null;

  function getTouchDistance(t1, t2) {
