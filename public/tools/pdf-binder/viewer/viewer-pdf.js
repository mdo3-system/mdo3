/**
 * viewer-pdf.js
 * デュアルビューア用 PDF読み込み・自動判別・Canvas/標準PDFレンダリング
 * - 単一責任: ローカルPDFの登録管理とPDF.js/iframe描画のみ（目次やUI状態は保持しない）
 */
window.DualViewerPdf = (function () {
  'use strict';

  const PDFJS_BASE = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174';
  const IDB_NAME = 'mdo3_dual_viewer_pdfs_v1';
  const IDB_STORE = 'docs';
  const IDB_VERSION = 1;
  const pdfs = {};
  const renderTasks = { left: null, right: null };

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'docKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePdfToDb(docKey, name, buffer) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({ docKey, name, buffer: buffer.slice(0), savedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('DualViewer IndexedDB save skipped:', e);
    }
  }

  async function removePdfFromDb(docKey) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(docKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('DualViewer IndexedDB delete skipped:', e);
    }
  }

  async function loadAllRecordsFromDb() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('DualViewer IndexedDB load skipped:', e);
      return [];
    }
  }

  function detectDocKey(fileName) {
    const defs = window.DualViewerData.DOC_DEFS;
    const lower = String(fileName || '').toLowerCase();
    for (const def of Object.values(defs)) {
      if (def.match.some((m) => lower.includes(m.toLowerCase()))) return def.key;
    }
    return 'manual';
  }

  async function mountPdfBuffer(docKey, name, buf) {
    if (pdfs[docKey] && pdfs[docKey].url) URL.revokeObjectURL(pdfs[docKey].url);
    const blob = new Blob([buf], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    let pdfDoc = null;
    let numPages = window.DualViewerData.DOC_DEFS[docKey].totalPages;

    if (window.pdfjsLib) {
      try {
        pdfDoc = await window.pdfjsLib.getDocument({
          data: new Uint8Array(buf.slice(0)),
          cMapUrl: `${PDFJS_BASE}/cmaps/`,
          cMapPacked: true,
        }).promise;
        numPages = pdfDoc.numPages;
      } catch (e) {
        console.warn('DualViewer PDF.js fallback to native:', e);
      }
    }

    pdfs[docKey] = { name, url, pdfDoc, numPages };
    return docKey;
  }

  async function registerPdfFile(file, forcedKey = null) {
    if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) return null;
    const docKey = forcedKey || detectDocKey(file.name);
    const buf = await file.arrayBuffer();
    await savePdfToDb(docKey, file.name, buf);
    return await mountPdfBuffer(docKey, file.name, buf);
  }

  async function restoreFromDb() {
    const records = await loadAllRecordsFromDb();
    const restored = [];
    for (const rec of records) {
      if (!rec || !rec.docKey || !rec.buffer) continue;
      if (!window.DualViewerData.DOC_DEFS[rec.docKey]) continue;
      await mountPdfBuffer(rec.docKey, rec.name || `${rec.docKey}.pdf`, rec.buffer);
      restored.push(rec.docKey);
    }
    return restored;
  }

  function removePdf(docKey) {
    if (pdfs[docKey] && pdfs[docKey].url) URL.revokeObjectURL(pdfs[docKey].url);
    delete pdfs[docKey];
    removePdfFromDb(docKey);
  }

  async function renderCanvasPage(side, bodyEl, pdfObj, pdfPage, zoom) {
    bodyEl.innerHTML = `<div class="dv-canvas-wrap"><canvas id="dvCanvas-${side}"></canvas></div>`;
    if (!pdfObj.pdfDoc) {
      bodyEl.innerHTML = `<div class="dv-empty-msg">PDF.jsが利用できない環境です。ツールバーから「標準PDF」へ切り替えてください。</div>`;
      return;
    }

    try {
      if (renderTasks[side]) {
        try { renderTasks[side].cancel(); } catch (_) {}
        renderTasks[side] = null;
      }
      const safePage = Math.min(pdfObj.pdfDoc.numPages, Math.max(1, pdfPage));
      const page = await pdfObj.pdfDoc.getPage(safePage);
      const canvas = document.getElementById(`dvCanvas-${side}`);
      if (!canvas) return;
      const ctx = canvas.getContext('2d');

      const unscaled = page.getViewport({ scale: 1 });
      const scale = zoom === 'fit'
        ? Math.max(280, bodyEl.clientWidth - 28) / unscaled.width
        : (Number(zoom) || 1.2);

      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: scale * dpr });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${viewport.width / dpr}px`;
      canvas.style.height = `${viewport.height / dpr}px`;

      const task = page.render({ canvasContext: ctx, viewport });
      renderTasks[side] = task;
      await task.promise;
      renderTasks[side] = null;
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') {
        console.error('DualViewer PDF render error:', err);
      }
    }
  }

  function renderNativeFrame(bodyEl, pdfObj, pdfPage) {
    const url = `${pdfObj.url}#page=${pdfPage}&view=FitH`;
    bodyEl.innerHTML = `<iframe src="${url}" class="dv-native-frame"></iframe>`;
  }

  return {
    pdfs,
    registerPdfFile,
    restoreFromDb,
    removePdf,
    renderCanvasPage,
    renderNativeFrame,
  };
})();
