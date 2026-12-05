/**
 * viewer-store.js
 * デュアルビューアの状態管理・永続化・検索/フィルタ・ページ計算
 * - 単一責任: アプリ状態とピュアな参照・ページ計算ロジックのみ（DOM操作なし）
 */
window.DualViewerStore = (function () {
  'use strict';

  const LS_KEYS = {
    BM: 'at_gb_dual_bm_v2',
    MEMO: 'at_gb_dual_memo_v2',
    ADJ: 'at_gb_dual_adj_v2',
  };

  function safeParseJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  const state = {
    layout: 'dual', // 'dual' | 'triple' | 'text'
    sidebarOpen: true,
    navMode: 'forward', // 'forward' | 'reverse'
    searchQuery: '',
    activeFilter: 'all',
    openChapters: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    selectedItemId: 'p5',
    leftManualBookPage: 5,
    rightRefIdx: 0,
    leftTab: 'text',
    rightTab: 'text',
    pdfEngine: 'pdfjs', // 'pdfjs' | 'native'
    leftZoom: 'fit',
    rightZoom: 'fit',
    leftCurrentPdfPage: 7,
    rightCurrentPdfPage: 15,
    bookmarks: new Set(safeParseJson(LS_KEYS.BM, [])),
    memos: safeParseJson(LS_KEYS.MEMO, {}),
    userOffsets: safeParseJson(LS_KEYS.ADJ, {}),
  };

  function getData() {
    return window.DualViewerData;
  }

  function getCurrentItem() {
    const items = getData().MANUAL_ITEMS;
    return items.find((i) => i.id === state.selectedItemId) || items[0];
  }

  function getItemRefs(item) {
    const refs = item.links.map((l) => ({
      doc: l.doc,
      sec: l.sec,
      title: l.title,
      bookPage: l.page,
      summary: l.summary,
      type: 'link',
    }));
    if (item.errata.length > 0) {
      refs.push({
        doc: 'errata',
        sec: `正誤表(${item.errata.length})`,
        title: `関連正誤表: ${item.errata.map((e) => e.no).join(', ')}`,
        bookPage: item.errata[0].page || 1,
        summary: item.errata.map((e) => `${e.no}: ${e.wrong} → ${e.right}`).join(' / '),
        type: 'errata',
        data: item.errata,
      });
    }
    if (item.qa2025.length > 0) {
      refs.push({
        doc: 'qa2025',
        sec: `2025質疑(${item.qa2025.length})`,
        title: `2025年版質疑回答: ${item.qa2025.map((q) => q.no).join(', ')}`,
        bookPage: item.qa2025[0].page || 1,
        summary: item.qa2025.map((q) => `${q.no} ${q.title}`).join(' / '),
        type: 'qa',
        data: item.qa2025,
      });
    }
    return refs;
  }

  function calcPdfPage(docKey, bookPage, pdfRegistry) {
    const def = getData().DOC_DEFS[docKey];
    if (!def) return Math.max(1, Number(bookPage) || 1);
    const adj = Number(state.userOffsets[docKey] || 0);
    const raw = (Number(bookPage) || 1) + def.baseOffset + adj;
    const maxP = (pdfRegistry && pdfRegistry[docKey] && pdfRegistry[docKey].numPages) || def.totalPages || 999;
    return Math.min(maxP, Math.max(1, raw));
  }

  function getFilteredItems() {
    const q = state.searchQuery.trim().toLowerCase();
    return getData().MANUAL_ITEMS.filter((item) => {
      if (state.activeFilter === 'bookmark' && !state.bookmarks.has(item.id)) return false;
      if (state.activeFilter === 'errata' && item.errata.length === 0) return false;
      if (state.activeFilter === 'qa2025' && item.qa2025.length === 0) return false;
      if (['2025new', 'nuno', 'beta', 'hybrid'].includes(state.activeFilter) && !item.tags.includes(state.activeFilter)) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.pageLabel, `p.${item.pStart}`, `p${item.pStart}`,
        item.title, item.summary, item.config, item.formulas.join(' '),
        item.links.map((l) => `${l.sec} ${l.title} ${l.summary} p.${l.page}`).join(' '),
        item.errata.map((e) => `${e.no} ${e.wrong} ${e.right}`).join(' '),
        item.qa2025.map((qa) => `${qa.no} ${qa.title} ${qa.q} ${qa.a}`).join(' '),
        state.memos[item.id] || '',
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function syncTabsForItem(item, pdfRegistry) {
    const refs = getItemRefs(item);
    if (state.rightRefIdx >= refs.length) state.rightRefIdx = 0;
    const activeRef = refs[state.rightRefIdx];
    if (activeRef) {
      state.rightCurrentPdfPage = calcPdfPage(activeRef.doc, activeRef.bookPage, pdfRegistry);
      state.rightTab = pdfRegistry && pdfRegistry[activeRef.doc] ? 'pdf' : 'text';
    }
    state.leftTab = pdfRegistry && pdfRegistry.manual ? 'pdf' : 'text';
  }

  function selectItem(id, pdfRegistry, bookPageOverride) {
    state.selectedItemId = id;
    const item = getCurrentItem();
    state.leftManualBookPage = bookPageOverride != null ? bookPageOverride : item.pStart;
    state.leftCurrentPdfPage = calcPdfPage('manual', state.leftManualBookPage, pdfRegistry);
    state.rightRefIdx = 0;
    syncTabsForItem(item, pdfRegistry);
  }

  function selectItemWithDoc(id, docKey, sec, pdfRegistry) {
    state.selectedItemId = id;
    const item = getCurrentItem();
    state.leftManualBookPage = item.pStart;
    state.leftCurrentPdfPage = calcPdfPage('manual', item.pStart, pdfRegistry);
    const refs = getItemRefs(item);
    const idx = refs.findIndex((r) => r.doc === docKey && r.sec === sec);
    state.rightRefIdx = idx >= 0 ? idx : 0;
    syncTabsForItem(item, pdfRegistry);
  }

  function toggleChapter(chId) {
    if (state.openChapters.has(chId)) state.openChapters.delete(chId);
    else state.openChapters.add(chId);
  }

  function toggleBookmark(id) {
    if (state.bookmarks.has(id)) state.bookmarks.delete(id);
    else state.bookmarks.add(id);
    try { localStorage.setItem(LS_KEYS.BM, JSON.stringify([...state.bookmarks])); } catch {}
  }

  function saveMemo(id, val) {
    state.memos[id] = val;
    try { localStorage.setItem(LS_KEYS.MEMO, JSON.stringify(state.memos)); } catch {}
  }

  function setUserOffset(docKey, val, pdfRegistry) {
    state.userOffsets[docKey] = parseInt(val, 10) || 0;
    try { localStorage.setItem(LS_KEYS.ADJ, JSON.stringify(state.userOffsets)); } catch {}
    if (docKey === 'manual') {
      state.leftCurrentPdfPage = calcPdfPage('manual', state.leftManualBookPage, pdfRegistry);
    } else {
      const r = getItemRefs(getCurrentItem())[state.rightRefIdx];
      if (r && r.doc === docKey) state.rightCurrentPdfPage = calcPdfPage(r.doc, r.bookPage, pdfRegistry);
    }
  }

  function buildCsvContent() {
    const { CHAPTERS, MANUAL_ITEMS } = getData();
    const headers = ['説明書頁', '章', '項目名', '要点', 'ソフト設定', 'グレー本本編/詳細', '関連法規・告示', '計算例1・2', '正誤表', '2025質疑', '実務メモ'];
    const rows = MANUAL_ITEMS.map((item) => {
      const ch = CHAPTERS.find((c) => c.id === item.ch);
      return [
        item.pageLabel,
        ch ? ch.name : '',
        item.title,
        item.summary,
        item.config,
        item.links.filter((l) => l.doc === 'gray1' || l.doc === 'gray2').map((l) => `${l.sec} ${l.title}(P.${l.page})`).join(' / '),
        item.links.filter((l) => l.doc === 'gray3').map((l) => `${l.sec}(P.${l.page})`).join(' / '),
        item.links.filter((l) => l.doc === 'gray4' || l.doc === 'gray5').map((l) => `${l.sec}(P.${l.page})`).join(' / '),
        item.errata.map((e) => `${e.no}: ${e.wrong}→${e.right}`).join(' / '),
        item.qa2025.map((q) => `${q.no} ${q.title}`).join(' / '),
        state.memos[item.id] || '',
      ];
    });
    return '\uFEFF' + [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
  }

  return {
    state,
    getCurrentItem,
    getItemRefs,
    calcPdfPage,
    getFilteredItems,
    selectItem,
    selectItemWithDoc,
    toggleChapter,
    toggleBookmark,
    saveMemo,
    setUserOffset,
    buildCsvContent,
  };
})();
