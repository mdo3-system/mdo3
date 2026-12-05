/**
 * viewer-ui.js
 * デュアルビューア UIレンダリング＆イベント委譲コントローラー
 * - 単一責任: #modePaneDualViewer 内のDOM描画とユーザー操作のディスパッチのみ
 */
window.DualViewerUI = (function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[m]));
  }

  function store() { return window.DualViewerStore; }
  function data() { return window.DualViewerData; }
  function pdfMgr() { return window.DualViewerPdf; }

  function showToast(msg) {
    const el = $('dvToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function renderAll() {
    const s = store().state;
    const cnt = Object.keys(pdfMgr().pdfs).length;
    const badge = $('dvPdfCountBadge');
    if (badge) badge.textContent = `${cnt}/8`;

    document.querySelectorAll('.dv-layout-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.layout === s.layout);
    });

    const sidebar = $('dvSidebar');
    if (sidebar) sidebar.classList.toggle('hidden', !s.sidebarOpen);

    const triple = $('dvTripleNotesPane');
    if (triple) triple.classList.toggle('hidden', s.layout !== 'triple');

    const dual = $('dvDualContainer');
    if (dual) dual.classList.toggle('hidden', s.layout === 'text');

    const detail = $('dvTextDetailView');
    if (detail) detail.classList.toggle('hidden', s.layout !== 'text');

    renderSidebar();
    renderLeftPane();
    renderRightPane();
    if (s.layout === 'triple') renderTripleNotesPane();
    if (s.layout === 'text') renderTextDetailView();
  }

  function renderSidebar() {
    const s = store().state;
    const { DOC_DEFS, CHAPTERS } = data();
    const listEl = $('dvSidebarList');
    if (!listEl) return;

    const isFwd = s.navMode === 'forward';
    $('dvNavForward')?.classList.toggle('active', isFwd);
    $('dvNavReverse')?.classList.toggle('active', !isFwd);
    $('dvFilterChips')?.classList.toggle('hidden', !isFwd);

    if (isFwd) {
      const items = store().getFilteredItems();
      if (!items.length) {
        listEl.innerHTML = `<div class="dv-empty-msg">該当項目がありません</div>`;
        return;
      }
      listEl.innerHTML = CHAPTERS.map((ch) => {
        const chItems = items.filter((i) => i.ch === ch.id);
        if (!chItems.length) return '';
        const open = s.openChapters.has(ch.id) || s.searchQuery !== '' || s.activeFilter !== 'all';
        return `
          <div class="dv-ch-group">
            <button type="button" class="dv-ch-btn" data-dv-action="toggle-ch" data-ch="${ch.id}">
              <span class="dv-truncate">${esc(ch.name)}</span>
              <span class="dv-ch-range">${ch.range} ${open ? '▾' : '▸'}</span>
            </button>
            <div class="dv-ch-list ${open ? '' : 'hidden'}">
              ${chItems.map((item) => {
                const sel = item.id === s.selectedItemId;
                const bm = s.bookmarks.has(item.id);
                return `
                  <div class="dv-nav-item ${sel ? 'active' : ''}" data-dv-action="select-item" data-id="${item.id}">
                    <span class="dv-page-pill">${esc(item.pageLabel)}</span>
                    <div class="dv-nav-item-body">
                      <div class="dv-nav-item-title">${esc(item.title)}</div>
                      <div class="dv-nav-item-tags">
                        ${item.errata.length ? `<span class="dv-mini-tag dv-tag-amber">正誤${item.errata.length}</span>` : ''}
                        ${item.qa2025.length ? `<span class="dv-mini-tag dv-tag-purple">質疑${item.qa2025.length}</span>` : ''}
                        ${item.tags.includes('2025new') ? `<span class="dv-mini-tag dv-tag-indigo">2025新</span>` : ''}
                      </div>
                    </div>
                    <button type="button" class="dv-bm-btn ${bm ? 'on' : ''}" data-dv-action="toggle-bm" data-id="${item.id}">★</button>
                  </div>`;
              }).join('')}
            </div>
          </div>`;
      }).join('');
      return;
    }

    const q = s.searchQuery.trim().toLowerCase();
    const groups = { gray1: [], gray2: [], gray3: [], gray4: [], gray5: [] };
    data().MANUAL_ITEMS.forEach((item) => {
      item.links.forEach((l) => { if (groups[l.doc]) groups[l.doc].push({ ...l, item }); });
    });

    const html = Object.entries(groups).map(([docKey, arr]) => {
      const def = DOC_DEFS[docKey];
      const filtered = arr
        .filter((x) => !q || `${x.sec} ${x.title} ${x.item.title} p.${x.page}`.toLowerCase().includes(q))
        .sort((a, b) => a.page - b.page);
      if (!filtered.length) return '';
      return `
        <div class="dv-ch-group">
          <div class="dv-ch-btn dv-ch-static">
            <span>${def.badge} ${esc(def.label.split('（')[1]?.replace('）', '') || '')}</span>
            <span class="dv-ch-range">${filtered.length}</span>
          </div>
          <div class="dv-ch-list">
            ${filtered.map((x) => `
              <div class="dv-rev-item" data-dv-action="select-item-doc" data-id="${x.item.id}" data-doc="${x.doc}" data-sec="${esc(x.sec)}">
                <div class="dv-rev-top">
                  <span class="dv-badge ${def.badgeClass}">${esc(x.sec)}</span>
                  <span class="dv-ch-range">P.${x.page} → 説${esc(x.item.pageLabel)}</span>
                </div>
                <div class="dv-rev-title">${esc(x.title)}</div>
              </div>`).join('')}
          </div>
        </div>`;
    }).join('');
    listEl.innerHTML = html || `<div class="dv-empty-msg">該当項目がありません</div>`;
  }

  function renderPdfBody(side, docKey, pdfPage) {
    const bodyEl = $(side === 'left' ? 'dvLeftPaneBody' : 'dvRightPaneBody');
    if (!bodyEl) return;
    const pdfObj = pdfMgr().pdfs[docKey];
    if (!pdfObj) {
      const def = data().DOC_DEFS[docKey];
      bodyEl.innerHTML = `
        <div class="dv-pdf-placeholder">
          <div class="dv-pdf-placeholder-card">
            <span class="dv-badge ${def.badgeClass}">${def.badge}</span>
            <h4>${esc(def.label)} が未読込です</h4>
            <p>このエリアにPDFファイルを直接ドラッグ＆ドロップするか、「PDF一括読込」から登録すると、自動的に <strong>PDF P.${pdfPage}</strong> を表示します。</p>
            <div class="dv-placeholder-actions">
              <button type="button" class="btn btn-primary btn-sm" data-dv-action="open-pdf-modal">PDFを一括登録</button>
              <button type="button" class="btn btn-secondary btn-sm" data-dv-action="switch-tab" data-side="${side}" data-tab="text">要点解説を見る</button>
            </div>
          </div>
        </div>`;
      return;
    }

    const s = store().state;
    if (s.pdfEngine === 'native') {
      pdfMgr().renderNativeFrame(bodyEl, pdfObj, pdfPage);
    } else {
      pdfMgr().renderCanvasPage(side, bodyEl, pdfObj, pdfPage, side === 'left' ? s.leftZoom : s.rightZoom);
    }
  }

  function buildPdfToolbarHtml(side, docKey, curPage) {
    const s = store().state;
    const pdfObj = pdfMgr().pdfs[docKey];
    const total = (pdfObj && pdfObj.numPages) || (data().DOC_DEFS[docKey] && data().DOC_DEFS[docKey].totalPages) || '?';
    const zoom = side === 'left' ? s.leftZoom : s.rightZoom;
    const adj = Number(s.userOffsets[docKey] || 0);
    const url = pdfObj ? `${pdfObj.url}#page=${curPage}` : '#';
    return `
      <div class="dv-tb-group">
        <button type="button" class="dv-tb-btn" data-dv-action="step-page" data-side="${side}" data-delta="-1" title="前頁">◀</button>
        <input type="number" min="1" value="${curPage}" class="dv-tb-page-in" data-dv-change="set-page" data-side="${side}" />
        <span class="dv-tb-muted">/ ${total}</span>
        <button type="button" class="dv-tb-btn" data-dv-action="step-page" data-side="${side}" data-delta="1" title="次頁">▶</button>
      </div>
      <div class="dv-tb-group">
        <button type="button" class="dv-tb-btn" data-dv-action="zoom" data-side="${side}" data-val="-0.15" title="縮小">－</button>
        <button type="button" class="dv-tb-btn ${zoom === 'fit' ? 'active' : ''}" data-dv-action="zoom" data-side="${side}" data-val="fit">幅フィット</button>
        <button type="button" class="dv-tb-btn" data-dv-action="zoom" data-side="${side}" data-val="0.15" title="拡大">＋</button>
      </div>
      <div class="dv-tb-group">
        <span class="dv-tb-muted">補正:</span>
        <select class="dv-tb-select" data-dv-change="set-offset" data-doc="${docKey}">
          ${[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((v) => `<option value="${v}" ${v === adj ? 'selected' : ''}>${v >= 0 ? '+' + v : v}</option>`).join('')}
        </select>
        <button type="button" class="dv-tb-btn" data-dv-action="toggle-engine">${s.pdfEngine === 'pdfjs' ? 'PDF.js' : '標準PDF'}</button>
        ${pdfObj ? `<a href="${url}" target="_blank" rel="noopener" class="dv-tb-btn dv-tb-link">別タブ↗</a>` : ''}
      </div>`;
  }

  function renderLeftPane() {
    const s = store().state;
    const item = store().getCurrentItem();
    const head = $('dvLeftPaneHeading');
    if (head) head.textContent = `P.${s.leftManualBookPage} ${item.title}`;

    $('dvLeftTabPdf')?.classList.toggle('active', s.leftTab === 'pdf');
    $('dvLeftTabText')?.classList.toggle('active', s.leftTab === 'text');

    const subBar = $('dvLeftSubPagesBar');
    if (subBar) {
      if (item.subPages && item.subPages.length > 0) {
        subBar.classList.remove('hidden');
        subBar.innerHTML = `<span class="dv-subbar-lbl">該当頁:</span>` +
          item.subPages.map((sp) => `<button type="button" class="dv-sub-pill ${s.leftManualBookPage === sp.p ? 'active' : ''}" data-dv-action="jump-sub" data-p="${sp.p}">${esc(sp.label)}</button>`).join('');
      } else {
        subBar.classList.add('hidden');
      }
    }

    const toolbar = $('dvLeftPdfToolbar');
    if (s.leftTab === 'pdf') {
      toolbar?.classList.remove('hidden');
      if (toolbar) toolbar.innerHTML = buildPdfToolbarHtml('left', 'manual', s.leftCurrentPdfPage);
      renderPdfBody('left', 'manual', s.leftCurrentPdfPage);
      return;
    }

    toolbar?.classList.add('hidden');
    const bodyEl = $('dvLeftPaneBody');
    const ch = data().CHAPTERS.find((c) => c.id === item.ch);
    const isBm = s.bookmarks.has(item.id);
    const pdfP = store().calcPdfPage('manual', s.leftManualBookPage, pdfMgr().pdfs);

    bodyEl.innerHTML = `
      <div class="dv-explain-wrap">
        <div class="dv-explain-head">
          <div>
            <div class="dv-explain-meta">
              <span class="dv-badge dv-badge-blue">説明書 ${esc(item.pageLabel)}</span>
              <span class="dv-badge dv-badge-muted">PDF物理頁: P.${pdfP}</span>
              <span class="dv-meta-txt">${esc(ch ? ch.name : '')}</span>
            </div>
            <h3 class="dv-explain-title">${esc(item.title)}</h3>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-dv-action="toggle-bm" data-id="${item.id}">
            ${isBm ? '★ 保存済' : '☆ お気に入り'}
          </button>
        </div>
        <div class="dv-box dv-box-info">
          <div class="dv-box-lbl">説明書の記載内容・出力要点</div>
          <p>${esc(item.summary)}</p>
        </div>
        <div class="dv-box">
          <div class="dv-box-lbl">ARCHITREND ZERO 設定・入力箇所</div>
          <div class="dv-box-val">${esc(item.config)}</div>
        </div>
        ${item.formulas.length ? `
          <div class="dv-box dv-box-formula">
            <div class="dv-box-lbl">主要計算式・判定基準</div>
            ${item.formulas.map((f) => `<div class="dv-formula-line">${esc(f)}</div>`).join('')}
          </div>` : ''}
        <div class="dv-box">
          <div class="dv-box-lbl-row">
            <span class="dv-box-lbl">実務メモ（自動保存）</span>
            <span id="dvLeftMemoHint" class="dv-memo-hint hidden">保存済</span>
          </div>
          <textarea rows="3" class="dv-memo-ta" data-dv-memo="${item.id}" data-hint="dvLeftMemoHint" placeholder="確認申請での指摘事項・社内ルールなどを記録...">${esc(s.memos[item.id] || '')}</textarea>
        </div>
        ${pdfMgr().pdfs.manual
          ? `<button type="button" class="btn btn-primary full-width" data-dv-action="switch-tab" data-side="left" data-tab="pdf">説明書 実PDFページ（P.${pdfP}）を表示する</button>`
          : `<div class="dv-drop-hint">手元の説明書PDFをここにドラッグ＆ドロップすると、即座に実ページ（P.${pdfP}）を表示できます。</div>`}
      </div>`;
  }

  function renderRightPane() {
    const s = store().state;
    const item = store().getCurrentItem();
    const refs = store().getItemRefs(item);
    if (s.rightRefIdx >= refs.length) s.rightRefIdx = 0;
    const activeRef = refs[s.rightRefIdx];

    const badgeEl = $('dvRightDocBadge');
    const headEl = $('dvRightPaneHeading');
    if (activeRef) {
      const def = data().DOC_DEFS[activeRef.doc];
      if (badgeEl) {
        badgeEl.className = `dv-badge ${def.badgeClass}`;
        badgeEl.textContent = def.badge;
      }
      if (headEl) headEl.textContent = `${activeRef.sec} ${activeRef.title} (P.${activeRef.bookPage})`;
    }

    $('dvRightTabPdf')?.classList.toggle('active', s.rightTab === 'pdf');
    $('dvRightTabText')?.classList.toggle('active', s.rightTab === 'text');

    const pillsEl = $('dvRightRefPills');
    if (pillsEl) {
      pillsEl.innerHTML = refs.map((r, idx) => {
        const def = data().DOC_DEFS[r.doc];
        const loaded = !!pdfMgr().pdfs[r.doc];
        return `
          <button type="button" class="dv-ref-pill ${idx === s.rightRefIdx ? 'active' : ''}" data-dv-action="select-ref" data-idx="${idx}">
            <span class="dv-badge ${def.badgeClass}">${def.badge}</span>
            <span>${esc(r.sec)} P.${r.bookPage}</span>
            ${loaded ? '<span class="dv-dot-ok">●</span>' : ''}
          </button>`;
      }).join('');
    }

    const toolbar = $('dvRightPdfToolbar');
    if (!activeRef) {
      toolbar?.classList.add('hidden');
      $('dvRightPaneBody').innerHTML = `<div class="dv-empty-msg">参照リンクがありません</div>`;
      return;
    }

    if (s.rightTab === 'pdf') {
      toolbar?.classList.remove('hidden');
      if (toolbar) toolbar.innerHTML = buildPdfToolbarHtml('right', activeRef.doc, s.rightCurrentPdfPage);
      renderPdfBody('right', activeRef.doc, s.rightCurrentPdfPage);
      return;
    }

    toolbar?.classList.add('hidden');
    const def = data().DOC_DEFS[activeRef.doc];
    const pdfP = store().calcPdfPage(activeRef.doc, activeRef.bookPage, pdfMgr().pdfs);
    $('dvRightPaneBody').innerHTML = `
      <div class="dv-explain-wrap">
        <div class="dv-box">
          <div class="dv-box-lbl-row">
            <span class="dv-badge ${def.badgeClass}">${def.badge} ${esc(activeRef.sec)}</span>
            <span class="dv-meta-txt">書籍P.${activeRef.bookPage} / PDF P.${pdfP}</span>
          </div>
          <h3 class="dv-explain-title">${esc(activeRef.title)}</h3>
          <p class="dv-mt-6">${esc(activeRef.summary)}</p>
          ${pdfMgr().pdfs[activeRef.doc] ? `<div class="dv-mt-8"><button type="button" class="btn btn-primary btn-sm" data-dv-action="switch-tab" data-side="right" data-tab="pdf">実PDFページ（P.${pdfP}）を表示</button></div>` : ''}
        </div>
        ${item.errata.length ? `
          <div class="dv-box dv-box-warn">
            <div class="dv-box-lbl">⚠️ 関連する正誤表（H29.3 第1版）</div>
            ${item.errata.map((e) => `
              <div class="dv-sub-card">
                <div><strong>${esc(e.no)}</strong> <span class="dv-meta-txt">${esc(e.note)}</span></div>
                <div class="dv-err-wrong">誤: ${esc(e.wrong)}</div>
                <div class="dv-err-right">正: ${esc(e.right)}</div>
              </div>`).join('')}
          </div>` : ''}
        ${item.qa2025.length ? `
          <div class="dv-box dv-box-qa">
            <div class="dv-box-lbl">💬 関連する2025年版 質疑回答（2026/7/30更新）</div>
            ${item.qa2025.map((qa) => `
              <div class="dv-sub-card">
                <div><strong>${esc(qa.no)} ${esc(qa.title)}</strong></div>
                <div>Q: ${esc(qa.q)}</div>
                <div class="dv-qa-ans">A: ${esc(qa.a)}</div>
              </div>`).join('')}
          </div>` : ''}
        ${!pdfMgr().pdfs[activeRef.doc] ? `<div class="dv-drop-hint">手元の「${esc(def.label)}」PDFをここにドラッグ＆ドロップすると、即座に実ページ（P.${pdfP}）を表示できます。</div>` : ''}
      </div>`;
  }

  function renderTripleNotesPane() {
    const s = store().state;
    const item = store().getCurrentItem();
    const isBm = s.bookmarks.has(item.id);
    const bmBtn = $('dvTripleBmBtn');
    if (bmBtn) {
      bmBtn.textContent = isBm ? '★ 保存済' : '☆ お気に入り';
      bmBtn.dataset.id = item.id;
    }
    const content = $('dvTripleNotesContent');
    if (!content) return;
    content.innerHTML = `
      <div class="dv-explain-wrap dv-compact">
        <span class="dv-badge dv-badge-blue">説明書 ${esc(item.pageLabel)}</span>
        <h4 class="dv-explain-title">${esc(item.title)}</h4>
        <p class="dv-meta-txt">${esc(item.summary)}</p>
        ${item.formulas.length ? `<div class="dv-box dv-box-formula">${item.formulas.map((f) => `<div class="dv-formula-line">${esc(f)}</div>`).join('')}</div>` : ''}
        ${item.errata.length ? `<div class="dv-box dv-box-warn"><div class="dv-box-lbl">⚠️ 正誤表</div>${item.errata.map((e) => `<div><b>${esc(e.no)}:</b> ${esc(e.wrong)} → ${esc(e.right)}</div>`).join('')}</div>` : ''}
        ${item.qa2025.length ? `<div class="dv-box dv-box-qa"><div class="dv-box-lbl">💬 2025質疑</div>${item.qa2025.map((q) => `<div><b>${esc(q.no)}</b> ${esc(q.title)}</div>`).join('')}</div>` : ''}
        <div class="dv-box">
          <div class="dv-box-lbl">実務メモ</div>
          <textarea rows="4" class="dv-memo-ta" data-dv-memo="${item.id}">${esc(s.memos[item.id] || '')}</textarea>
        </div>
      </div>`;
  }

  function renderTextDetailView() {
    const item = store().getCurrentItem();
    const refs = store().getItemRefs(item);
    const el = $('dvTextDetailContent');
    if (!el) return;
    el.innerHTML = `
      <div class="dv-detail-grid">
        <div class="card">
          <div class="card-head space-between">
            <span class="dv-badge dv-badge-blue">説明書 ${esc(item.pageLabel)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-dv-action="set-layout" data-layout="dual">2画面並列へ戻る →</button>
          </div>
          <h3 class="dv-explain-title">${esc(item.title)}</h3>
          <p class="dv-mt-6">${esc(item.summary)}</p>
          <div class="dv-box dv-mt-8"><div class="dv-box-lbl">ソフト設定</div><div class="dv-box-val">${esc(item.config)}</div></div>
          ${item.formulas.length ? `<div class="dv-box dv-box-formula dv-mt-8">${item.formulas.map((f) => `<div class="dv-formula-line">${esc(f)}</div>`).join('')}</div>` : ''}
        </div>
        <div class="card">
          <div class="card-head"><h3>対応するグレー本・法規・計算例・正誤表・2025質疑</h3></div>
          <div class="dv-ref-list">
            ${refs.map((r) => {
              const def = data().DOC_DEFS[r.doc];
              return `
                <div class="dv-box">
                  <div class="dv-box-lbl-row">
                    <span class="dv-badge ${def.badgeClass}">${def.badge} ${esc(r.sec)}</span>
                    <span class="dv-meta-txt">P.${r.bookPage}</span>
                  </div>
                  <div class="dv-box-val dv-mt-6">${esc(r.title)}</div>
                  <div class="dv-meta-txt dv-mt-6">${esc(r.summary)}</div>
                </div>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }

  function renderPdfModalGrid() {
    const grid = $('dvPdfModalGrid');
    if (!grid) return;
    grid.innerHTML = Object.values(data().DOC_DEFS).map((def) => {
      const info = pdfMgr().pdfs[def.key];
      return `
        <div class="dv-modal-file ${info ? 'loaded' : ''}">
          <div class="dv-min0">
            <div class="dv-box-lbl-row">
              <span class="dv-badge ${def.badgeClass}">${def.badge}</span>
              <span class="dv-box-val dv-truncate">${esc(def.label)}</span>
            </div>
            <div class="dv-meta-txt dv-truncate dv-mt-6">
              ${info ? `✓ ${esc(info.name)}（${info.numPages}頁）` : `未登録（基本補正: ${def.baseOffset >= 0 ? '+' + def.baseOffset : def.baseOffset}頁）`}
            </div>
          </div>
          <div class="dv-tb-group">
            <label class="btn btn-secondary btn-sm">
              選択
              <input type="file" accept="application/pdf" class="hidden" data-dv-file-doc="${def.key}" />
            </label>
            ${info ? `<button type="button" class="btn btn-ghost btn-sm" data-dv-action="remove-pdf" data-doc="${def.key}">解除</button>` : ''}
          </div>
        </div>`;
    }).join('');
  }

  function openMatrixModal() {
    const tbody = $('dvMatrixTableBody');
    if (tbody) {
      tbody.innerHTML = data().MANUAL_ITEMS.map((item) => {
        const ch = data().CHAPTERS.find((c) => c.id === item.ch);
        const gb12 = item.links.filter((l) => l.doc === 'gray1' || l.doc === 'gray2').map((l) => `[${l.sec}] ${l.title} (P.${l.page})`).join('<br/>');
        const law = item.links.filter((l) => l.doc === 'gray3').map((l) => `${l.sec} (P.${l.page})`).join('<br/>');
        const ex = item.links.filter((l) => l.doc === 'gray4' || l.doc === 'gray5').map((l) => `${l.sec} (P.${l.page})`).join('<br/>');
        const notes = [
          ...item.errata.map((e) => `<span class="dv-mini-tag dv-tag-amber">正誤 ${esc(e.no)}</span>`),
          ...item.qa2025.map((q) => `<span class="dv-mini-tag dv-tag-purple">質疑 ${esc(q.no)}</span>`),
        ].join(' ');
        return `
          <tr class="dv-matrix-row" data-dv-action="matrix-pick" data-id="${item.id}">
            <td><strong>${esc(item.pageLabel)}</strong></td>
            <td><div class="dv-meta-txt">${esc(ch ? ch.name : '')}</div><div>${esc(item.title)}</div></td>
            <td>${gb12 || '-'}</td>
            <td>${law || '-'}</td>
            <td>${ex || '-'}</td>
            <td>${notes || '-'}</td>
          </tr>`;
      }).join('');
    }
    $('dvMatrixModal')?.classList.remove('hidden');
  }

  async function handlePdfFiles(fileList, forcedKey = null) {
    const registered = [];
    for (const file of Array.from(fileList || [])) {
      const k = await pdfMgr().registerPdfFile(file, forcedKey);
      if (k) registered.push(k);
    }
    if (!registered.length) return;
    const s = store().state;
    if (registered.includes('manual')) {
      s.leftCurrentPdfPage = store().calcPdfPage('manual', s.leftManualBookPage, pdfMgr().pdfs);
      s.leftTab = 'pdf';
    }
    const activeRef = store().getItemRefs(store().getCurrentItem())[s.rightRefIdx];
    if (activeRef && registered.includes(activeRef.doc)) {
      s.rightCurrentPdfPage = store().calcPdfPage(activeRef.doc, activeRef.bookPage, pdfMgr().pdfs);
      s.rightTab = 'pdf';
    }
    renderPdfModalGrid();
    renderAll();
    showToast(`${registered.length}件のPDFを読み込みました`);
  }

  function initSplitter() {
    const splitter = $('dvPaneSplitter');
    const leftPane = $('dvLeftPane');
    const rightPane = $('dvRightPane');
    const container = $('dvDualContainer');
    if (!splitter || !leftPane || !rightPane || !container) return;
    let dragging = false;

    splitter.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      splitter.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const rect = container.getBoundingClientRect();
      const pct = Math.min(80, Math.max(20, ((e.clientX - rect.left) / rect.width) * 100));
      leftPane.style.flex = `0 0 ${pct}%`;
      rightPane.style.flex = `1 1 ${100 - pct}%`;
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('dragging');
      document.body.style.cursor = '';
      const s = store().state;
      if (s.leftTab === 'pdf' && s.leftZoom === 'fit') renderLeftPane();
      if (s.rightTab === 'pdf' && s.rightZoom === 'fit') renderRightPane();
    });
  }

  function attachDropTarget(el) {
    if (!el) return;
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('dv-drop-active'); });
    el.addEventListener('dragleave', () => el.classList.remove('dv-drop-active'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('dv-drop-active');
      handlePdfFiles(e.dataTransfer.files);
    });
  }

  function jumpByPageNumber() {
    const num = parseInt($('dvPageJumpInput')?.value, 10);
    if (isNaN(num)) return;
    const found = data().MANUAL_ITEMS.find((i) => num >= i.pStart && num <= i.pEnd);
    if (!found) {
      showToast(`P.${num} は範囲外です（P.2〜P.120）`);
      return;
    }
    store().selectItem(found.id, pdfMgr().pdfs, num);
    store().state.openChapters.add(found.ch);
    renderAll();
    showToast(`説明書 P.${num}「${found.title}」へ移動しました`);
  }

  function bindEvents() {
    const root = $('modePaneDualViewer');
    if (!root) return;

    root.addEventListener('click', (e) => {
      const target = e.target.closest('[data-dv-action]');
      if (!target) return;
      const act = target.dataset.dvAction;
      const s = store().state;

      if (act === 'toggle-ch') { store().toggleChapter(Number(target.dataset.ch)); renderSidebar(); }
      else if (act === 'select-item') { store().selectItem(target.dataset.id, pdfMgr().pdfs); renderAll(); }
      else if (act === 'select-item-doc') { store().selectItemWithDoc(target.dataset.id, target.dataset.doc, target.dataset.sec, pdfMgr().pdfs); renderAll(); }
      else if (act === 'toggle-bm') { e.stopPropagation(); store().toggleBookmark(target.dataset.id); renderAll(); }
      else if (act === 'jump-sub') {
        const p = Number(target.dataset.p);
        s.leftManualBookPage = p;
        s.leftCurrentPdfPage = store().calcPdfPage('manual', p, pdfMgr().pdfs);
        if (pdfMgr().pdfs.manual) s.leftTab = 'pdf';
        renderLeftPane();
      }
      else if (act === 'select-ref') {
        s.rightRefIdx = Number(target.dataset.idx);
        const r = store().getItemRefs(store().getCurrentItem())[s.rightRefIdx];
        if (r) {
          s.rightCurrentPdfPage = store().calcPdfPage(r.doc, r.bookPage, pdfMgr().pdfs);
          s.rightTab = pdfMgr().pdfs[r.doc] ? 'pdf' : 'text';
        }
        renderRightPane();
      }
      else if (act === 'switch-tab') {
        if (target.dataset.side === 'left') { s.leftTab = target.dataset.tab; renderLeftPane(); }
        else { s.rightTab = target.dataset.tab; renderRightPane(); }
      }
      else if (act === 'step-page') {
        const side = target.dataset.side;
        const delta = Number(target.dataset.delta);
        if (side === 'left') {
          const maxP = (pdfMgr().pdfs.manual && pdfMgr().pdfs.manual.numPages) || data().DOC_DEFS.manual.totalPages;
          s.leftCurrentPdfPage = Math.min(maxP, Math.max(1, s.leftCurrentPdfPage + delta));
          renderLeftPane();
        } else {
          const r = store().getItemRefs(store().getCurrentItem())[s.rightRefIdx];
          const maxP = (r && ((pdfMgr().pdfs[r.doc] && pdfMgr().pdfs[r.doc].numPages) || (data().DOC_DEFS[r.doc] && data().DOC_DEFS[r.doc].totalPages))) || 999;
          s.rightCurrentPdfPage = Math.min(maxP, Math.max(1, s.rightCurrentPdfPage + delta));
          renderRightPane();
        }
      }
      else if (act === 'zoom') {
        const side = target.dataset.side;
        const val = target.dataset.val;
        if (val === 'fit') {
          if (side === 'left') s.leftZoom = 'fit'; else s.rightZoom = 'fit';
        } else {
          const cur = side === 'left' ? (s.leftZoom === 'fit' ? 1.15 : s.leftZoom) : (s.rightZoom === 'fit' ? 1.15 : s.rightZoom);
          const next = Math.min(2.5, Math.max(0.5, Math.round((cur + Number(val)) * 100) / 100));
          if (side === 'left') s.leftZoom = next; else s.rightZoom = next;
        }
        if (side === 'left') renderLeftPane(); else renderRightPane();
      }
      else if (act === 'toggle-engine') {
        s.pdfEngine = s.pdfEngine === 'pdfjs' ? 'native' : 'pdfjs';
        showToast(`PDF表示エンジンを「${s.pdfEngine === 'pdfjs' ? 'PDF.js (Canvas)' : 'ブラウザ標準PDF'}」に切り替えました`);
        renderLeftPane();
        renderRightPane();
      }
      else if (act === 'open-pdf-modal') { renderPdfModalGrid(); $('dvPdfModal')?.classList.remove('hidden'); }
      else if (act === 'remove-pdf') { pdfMgr().removePdf(target.dataset.doc); renderPdfModalGrid(); renderAll(); showToast('PDF連携を解除しました'); }
      else if (act === 'matrix-pick') { $('dvMatrixModal')?.classList.add('hidden'); store().selectItem(target.dataset.id, pdfMgr().pdfs); renderAll(); }
      else if (act === 'set-layout') { s.layout = target.dataset.layout; renderAll(); }
    });

    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.dvChange === 'set-page') {
        const num = parseInt(el.value, 10);
        if (isNaN(num)) return;
        if (el.dataset.side === 'left') { store().state.leftCurrentPdfPage = Math.max(1, num); renderLeftPane(); }
        else { store().state.rightCurrentPdfPage = Math.max(1, num); renderRightPane(); }
      } else if (el.dataset.dvChange === 'set-offset') {
        store().setUserOffset(el.dataset.doc, el.value, pdfMgr().pdfs);
        renderLeftPane();
        renderRightPane();
      } else if (el.dataset.dvFileDoc) {
        handlePdfFiles(el.files, el.dataset.dvFileDoc);
      }
    });

    root.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.dvMemo) {
        store().saveMemo(el.dataset.dvMemo, el.value);
        const hint = el.dataset.hint ? $(el.dataset.hint) : null;
        if (hint) {
          hint.classList.remove('hidden');
          clearTimeout(hint._t);
          hint._t = setTimeout(() => hint.classList.add('hidden'), 1000);
        }
      }
    });

    $('dvToggleSidebarBtn')?.addEventListener('click', () => {
      store().state.sidebarOpen = !store().state.sidebarOpen;
      renderAll();
    });
    document.querySelectorAll('.dv-layout-btn').forEach((btn) => {
      btn.addEventListener('click', () => { store().state.layout = btn.dataset.layout; renderAll(); });
    });
    $('dvNavForward')?.addEventListener('click', () => { store().state.navMode = 'forward'; renderSidebar(); });
    $('dvNavReverse')?.addEventListener('click', () => { store().state.navMode = 'reverse'; renderSidebar(); });

    const searchIn = $('dvGlobalSearch');
    const clearBtn = $('dvClearSearchBtn');
    searchIn?.addEventListener('input', (e) => {
      store().state.searchQuery = e.target.value;
      clearBtn?.classList.toggle('hidden', !store().state.searchQuery);
      renderSidebar();
    });
    clearBtn?.addEventListener('click', () => {
      store().state.searchQuery = '';
      if (searchIn) searchIn.value = '';
      clearBtn.classList.add('hidden');
      renderSidebar();
    });

    document.querySelectorAll('.dv-filter-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        store().state.activeFilter = btn.dataset.filter;
        document.querySelectorAll('.dv-filter-chip').forEach((b) => b.classList.toggle('active', b.dataset.filter === store().state.activeFilter));
        renderSidebar();
      });
    });

    $('dvPageJumpBtn')?.addEventListener('click', jumpByPageNumber);
    $('dvPageJumpInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') jumpByPageNumber(); });
    $('dvLeftTabPdf')?.addEventListener('click', () => { store().state.leftTab = 'pdf'; renderLeftPane(); });
    $('dvLeftTabText')?.addEventListener('click', () => { store().state.leftTab = 'text'; renderLeftPane(); });
    $('dvRightTabPdf')?.addEventListener('click', () => { store().state.rightTab = 'pdf'; renderRightPane(); });
    $('dvRightTabText')?.addEventListener('click', () => { store().state.rightTab = 'text'; renderRightPane(); });

    $('dvOpenPdfModalBtn')?.addEventListener('click', () => { renderPdfModalGrid(); $('dvPdfModal')?.classList.remove('hidden'); });
    $('dvClosePdfModalBtn')?.addEventListener('click', () => $('dvPdfModal')?.classList.add('hidden'));
    $('dvOpenMatrixBtn')?.addEventListener('click', openMatrixModal);
    $('dvCloseMatrixModalBtn')?.addEventListener('click', () => $('dvMatrixModal')?.classList.add('hidden'));
    $('dvExportCsvBtn')?.addEventListener('click', () => {
      const csv = store().buildCsvContent();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `木造構造計算説明書_グレー本対応マトリクス_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      showToast('CSVをダウンロードしました（Excel対応 BOM付UTF-8）');
    });

    const modalDrop = $('dvModalDropZone');
    const modalInput = $('dvModalFileInput');
    modalDrop?.addEventListener('click', () => modalInput?.click());
    modalInput?.addEventListener('change', (e) => handlePdfFiles(e.target.files));
    attachDropTarget(modalDrop);
    attachDropTarget($('dvLeftPaneBody'));
    attachDropTarget($('dvRightPaneBody'));

    initSplitter();
  }

  function init() {
    if (!$('modePaneDualViewer')) return;
    bindEvents();
    store().selectItem('p5', pdfMgr().pdfs);
    renderAll();

    pdfMgr().restoreFromDb().then((restoredKeys) => {
      if (!restoredKeys || !restoredKeys.length) return;
      store().selectItem(store().state.selectedItemId, pdfMgr().pdfs, store().state.leftManualBookPage);
      renderPdfModalGrid();
      renderAll();
    });
  }

  function onShow() {
    const s = store().state;
    if (s.leftTab === 'pdf' && s.leftZoom === 'fit') renderLeftPane();
    if (s.rightTab === 'pdf' && s.rightZoom === 'fit') renderRightPane();
  }

  document.addEventListener('DOMContentLoaded', init);
  return { onShow, renderAll };
})();
