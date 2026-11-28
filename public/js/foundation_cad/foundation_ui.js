/**
 * foundation_ui.js
 * 基礎梁CAD プロモード UIコントローラー＆イベントバインディング
 */

import { foundationState } from './foundation_state.js?v=20261117_v4';
import { renderFoundationSvg } from './foundation_svg.js?v=20261128_v8';
import { generateAllBeamsDxf } from './foundation_dxf.js?v=20261128_v8';

export class FoundationCadUI {
  constructor() {
    this.view = {
      zoom: 0.82,
      panX: -10,
      panY: 30,
      isPanning: false,
      startX: 0,
      startY: 0
    };
  }

  init() {
    foundationState.autoLoad();
    this.initPanZoom();
    this.bindEvents();
    this.renderTabs();
    this.loadCurrentBeamToInputs();
    this.draw();

    // 状態変更通知の購読
    foundationState.subscribe((eventType) => {
      if (eventType === 'changeBeam' || eventType === 'addBeam' || eventType === 'cloneBeam' || eventType === 'deleteBeam' || eventType === 'loadState') {
        this.renderTabs();
        this.loadCurrentBeamToInputs();
      }
      this.draw();
    });
  }

  setVal(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }

  bindEvents() {
    // 符号追加
    const btnAdd = document.getElementById('btnAddNewBeam');
    if (btnAdd) btnAdd.onclick = () => foundationState.addNewBeam();

    const btnClone = document.getElementById('btnCloneBeam');
    if (btnClone) btnClone.onclick = () => foundationState.cloneCurrentBeam();

    const btnDel = document.getElementById('btnDeleteBeam');
    if (btnDel) {
      btnDel.onclick = () => {
        const cur = foundationState.getCurrentBeam();
        if (!confirm(`${cur.title || cur.id} を削除しますか？`)) return;
        foundationState.deleteCurrentBeam();
      };
    }

    // JSON保存・復元
    const btnSave = document.getElementById('btnSaveProjectJSON');
    if (btnSave) btnSave.onclick = () => foundationState.exportJSON();

    const fileImport = document.getElementById('fileImportJson');
    if (fileImport) {
      fileImport.onchange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
          if (foundationState.importJSON(evt.target.result)) {
            alert('プロジェクト設定を正常に復元しました。');
          } else {
            alert('有効な基礎梁設定データが含まれていません。');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      };
    }

    // DXFエクスポート
    const btnDxf = document.getElementById('btnExportAllDXF');
    if (btnDxf) {
      btnDxf.onclick = () => {
        generateAllBeamsDxf(foundationState.beamList, foundationState.avgGlConfig, foundationState.slabCommon, foundationState.subLayerConfig);
      };
    }

    // SVGエクスポート
    const btnSvg = document.getElementById('btnExportSVG');
    if (btnSvg) {
      btnSvg.onclick = () => this.exportCurrentSvg();
    }

    // ズームリセット
    const btnResetView = document.getElementById('btnResetView');
    if (btnResetView) {
      btnResetView.onclick = () => this.resetView();
    }

    // 入力項目変更バインド
    this.bindInputs();
  }

  bindInputs() {
    const onInput = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', (e) => fn(e.target.value, e.target));
    };
    const onChange = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', (e) => fn(e.target.value, e.target));
    };

    // 符号名編集
    onInput('beamTitleInput', (val) => {
      const b = foundationState.getCurrentBeam();
      if (!b) return;
      const clean = val.trim();
      b.title = val;
      if (clean) b.id = clean;
      foundationState.autoSave();
      this.renderTabs();
      this.draw();
    });

    // 1. 仕様ベース
    onChange('beamBaseSpec', (val) => {
      const b = foundationState.getCurrentBeam();
      b.baseSpec = val;
      const isFG1Family = (val === 'FG1' || val === 'FG1_BOTH');
      const isWideBase = isFG1Family && (b.baseToeWidthType === 'fixed250' || b.baseToeWidthType === 'fixed300');
      b.botSpec = this.updateBotSpecOptions(isWideBase, b.stemArrangement === 'double', b.botSpec);
      foundationState.updateCurrentBeamParam('baseSpec', val);
      this.renderTabs();
      this.loadCurrentBeamToInputs();
    });

    onChange('stemArrangement', (val) => {
      const b = foundationState.getCurrentBeam();
      b.stemArrangement = val;
      const isFG1Family = (b.baseSpec === 'FG1' || b.baseSpec === 'FG1_BOTH');
      const isWideBase = isFG1Family && (b.baseToeWidthType === 'fixed250' || b.baseToeWidthType === 'fixed300');
      const isWideStem = (b.stemW || 150) >= 250;
      const specs = this.syncRebarSpecUI(isWideStem, isWideBase, val === 'double', b.topSpec, b.botSpec);
      b.topSpec = specs.topSpec;
      b.botSpec = specs.botSpec;
      foundationState.updateCurrentBeamParam('stemArrangement', val);
      this.draw();
    });

    onChange('baseToeWidthType', (val) => {
      const b = foundationState.getCurrentBeam();
      b.baseToeWidthType = val;
      const isFG1Family = (b.baseSpec === 'FG1' || b.baseSpec === 'FG1_BOTH');
      const isWideBase = isFG1Family && (val === 'fixed250' || val === 'fixed300');
      const isWideStem = (b.stemW || 150) >= 250;
      const specs = this.syncRebarSpecUI(isWideStem, isWideBase, b.stemArrangement === 'double', b.topSpec, b.botSpec);
      b.topSpec = specs.topSpec;
      b.botSpec = specs.botSpec;
      foundationState.updateCurrentBeamParam('baseToeWidthType', val);
      this.renderTabs();
      this.draw();
    });

    // 2. 平均GL
    const chkAvgGl = document.getElementById('chkShowAvgGl');
    if (chkAvgGl) {
      chkAvgGl.onchange = (e) => {
        foundationState.updateAvgGlParam('show', e.target.checked);
      };
    }
    // スライダー＋1mm数値入力の双方向バインドヘルパー
    const bindRangeAndNumber = (rangeId, numId, min, max, onApply) => {
      const rangeEl = document.getElementById(rangeId);
      const numEl = document.getElementById(numId);
      if (rangeEl) {
        rangeEl.oninput = (e) => {
          const num = parseInt(e.target.value, 10);
          if (!isNaN(num)) {
            if (numEl) numEl.value = num;
            onApply(num);
          }
        };
      }
      if (numEl) {
        numEl.oninput = (e) => {
          const raw = e.target.value.trim();
          if (raw === '' || raw === '-') return;
          const num = parseInt(raw, 10);
          if (!isNaN(num) && num >= min && num <= max) {
            if (rangeEl) rangeEl.value = num;
            onApply(num);
          }
        };
        numEl.onchange = (e) => {
          let num = parseInt(e.target.value, 10);
          if (isNaN(num)) num = parseInt(rangeEl ? rangeEl.value : min, 10) || min;
          num = Math.max(min, Math.min(max, num));
          numEl.value = num;
          if (rangeEl) rangeEl.value = num;
          onApply(num);
        };
      }
    };

    bindRangeAndNumber('avgGlDiff', 'avgGlDiffNum', -600, 600, (num) => {
      foundationState.updateAvgGlParam('diff', num);
    });

    // 3. 躯体寸法
    bindRangeAndNumber('aboveGl', 'aboveGlNum', 0, 1500, (num) => {
      foundationState.updateCurrentBeamParam('aboveGl', num);
    });

    bindRangeAndNumber('embedH', 'embedHNum', 50, 1500, (num) => {
      foundationState.updateCurrentBeamParam('embedH', num);
    });

    onInput('glToSlab', (val) => {
      const num = parseInt(val, 10);
      const txt = document.getElementById('txtGlToSlab');
      if (txt) txt.textContent = '+' + num + ' mm';
      foundationState.updateCurrentBeamParam('glToSlab', num);
    });

    onInput('stemW', (val) => {
      const num = parseInt(val, 10);
      if (!isNaN(num) && num >= 60 && num <= 800) {
        this.onDimensionChange('stemW', num);
      }
    });
    onChange('stemW', (val) => {
      const num = parseInt(val, 10);
      if (!isNaN(num) && num >= 60 && num <= 800) {
        this.onDimensionChange('stemW', num);
      }
    });

    onInput('slabT', (val) => {
      const num = parseInt(val, 10);
      const txt = document.getElementById('txtSlabT');
      if (txt) txt.textContent = num + ' mm';
      this.onDimensionChange('slabT', num);
    });

    onInput('levelerT', (val) => {
      const num = parseInt(val, 10);
      const txt = document.getElementById('txtLeveler');
      if (txt) txt.textContent = num + ' mm';
      foundationState.updateCurrentBeamParam('levelerT', num);
    });

    onChange('centerLinePos', (val) => {
      const wrap = document.getElementById('wrapCenterLineOffset');
      if (wrap) wrap.classList.toggle('hidden', val !== 'custom');
      foundationState.updateCurrentBeamParam('centerLinePos', val);
    });

    onInput('centerLineOffset', (val) => {
      const num = parseInt(val, 10);
      if (!isNaN(num)) {
        foundationState.updateCurrentBeamParam('centerLineOffset', num);
      }
    });

    // 捨てコン・砕石設定（各基礎断面ごとに個別管理）
    const bindSubChk = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.onchange = (e) => foundationState.updateCurrentBeamParam(key, e.target.checked);
    };
    bindSubChk('chkShowSutecon', 'showSutecon');
    bindSubChk('chkShowSaiseki', 'showSaiseki');
    bindSubChk('chkShowSubDims', 'showSubDims');

    onInput('suteconT', (val) => {
      const num = Math.max(0, parseInt(val, 10) || 0);
      foundationState.updateCurrentBeamParam('suteconT', num);
    });
    onInput('saisekiT', (val) => {
      const num = Math.max(0, parseInt(val, 10) || 0);
      foundationState.updateCurrentBeamParam('saisekiT', num);
    });

    // 4. 主筋・スターラップ
    onChange('topSpec', (val) => {
      foundationState.updateCurrentBeamParam('topSpec', val);
    });
    onChange('botSpec', (val) => {
      foundationState.updateCurrentBeamParam('botSpec', val);
    });
    const bindWideRebar = (diaId, countId, specKey) => {
      const updateWide = () => {
        const dia = document.getElementById(diaId)?.value || 'D13';
        const cnt = Math.max(1, Math.min(5, parseInt(document.getElementById(countId)?.value || '2', 10)));
        const spec = cnt === 1 ? `1-${dia}` : `${cnt}-${dia}(並列)`;
        foundationState.updateCurrentBeamParam(specKey, spec);
      };
      onChange(diaId, updateWide);
      onChange(countId, updateWide);
    };
    bindWideRebar('topDia', 'topCount', 'topSpec');
    bindWideRebar('botDia', 'botCount', 'botSpec');
    onChange('stirrupBar', (val) => {
      foundationState.updateCurrentBeamParam('stirrupBar', val);
    });
    onChange('incTopStirrup', (val) => {
      foundationState.updateCurrentBeamParam('incTopStirrup', val === 'true');
    });
    onChange('incBotStirrup', (val) => {
      foundationState.updateCurrentBeamParam('incBotStirrup', val === 'true');
    });

    // 5. スラブ配筋
    onChange('slabArrangement', (val) => {
      foundationState.updateCurrentBeamParam('slabArrangement', val);
    });
    onChange('slabShortBar', (val) => {
      foundationState.updateSlabParam(val, null);
    });
    onChange('slabLongBar', (val) => {
      foundationState.updateSlabParam(null, val);
    });
  }

  onDimensionChange(key, val) {
    const b = foundationState.getCurrentBeam();
    if (!b) return;
    b[key] = val;

    b.stemArrangement = this.updateStemArrangementUI(b.stemW, b.stemArrangement);
    b.slabArrangement = this.updateSlabArrangementUI(b.slabT, b.slabArrangement);

    const isFG1Family = (b.baseSpec === 'FG1' || b.baseSpec === 'FG1_BOTH');
    const isWideBase = isFG1Family && (b.baseToeWidthType === 'fixed250' || b.baseToeWidthType === 'fixed300');
    const isWideStem = (b.stemW || 150) >= 250;
    const specs = this.syncRebarSpecUI(isWideStem, isWideBase, b.stemArrangement === 'double', b.topSpec, b.botSpec);
    b.topSpec = specs.topSpec;
    b.botSpec = specs.botSpec;

    foundationState.autoSave();
    this.renderTabs();
    this.draw();
  }

  updateStemArrangementUI(stemW, currentVal) {
    const isAllowed = (stemW >= 180);
    const opt = document.getElementById('optDoubleStem');
    const notice = document.getElementById('txtDoubleStemDisabled');
    const sel = document.getElementById('stemArrangement');

    if (opt) opt.disabled = !isAllowed;
    if (notice) {
      if (!isAllowed) notice.classList.remove('hidden');
      else notice.classList.add('hidden');
    }

    if (!isAllowed && currentVal === 'double') {
      if (sel) sel.value = 'single';
      return 'single';
    }
    if (sel) sel.value = currentVal || 'single';
    return currentVal || 'single';
  }

  updateSlabArrangementUI(slabT, currentVal) {
    const isAllowed = (slabT >= 180);
    const opt = document.getElementById('optDoubleSlab');
    const notice = document.getElementById('txtDoubleSlabDisabled');
    const sel = document.getElementById('slabArrangement');

    if (opt) opt.disabled = !isAllowed;
    if (notice) {
      if (!isAllowed) notice.classList.remove('hidden');
      else notice.classList.add('hidden');
    }

    if (!isAllowed && currentVal === 'double') {
      if (sel) sel.value = 'single';
      return 'single';
    }
    if (sel) sel.value = currentVal || 'single';
    return currentVal || 'single';
  }

  syncRebarSpecUI(isWideStem, isWideBase, isDoubleStem, topSpec, botSpec) {
    const topSel = document.getElementById('topSpec');
    const botSel = document.getElementById('botSpec');
    const topWide = document.getElementById('topWideControls');
    const botWide = document.getElementById('botWideControls');
    const notice = document.getElementById('txtWideStemNo2Row');

    if (topSel) topSel.classList.toggle('hidden', isWideStem);
    if (botSel) botSel.classList.toggle('hidden', isWideStem);
    if (topWide) topWide.classList.toggle('hidden', !isWideStem);
    if (botWide) botWide.classList.toggle('hidden', !isWideStem);
    if (notice) notice.classList.toggle('hidden', !isWideStem);

    if (isWideStem) {
      const normalizeWide = (spec, diaId, countId) => {
        const s = String(spec || '');
        const dia = s.includes('D19') ? 'D19' : (s.includes('D16') ? 'D16' : 'D13');
        let cnt = 2;
        if (!s.includes('2段') && !s.includes('+')) {
          const m = s.match(/^(\d+)-/);
          if (m) cnt = Math.max(1, Math.min(5, parseInt(m[1], 10)));
        }
        const diaEl = document.getElementById(diaId);
        const cntEl = document.getElementById(countId);
        if (diaEl) diaEl.value = dia;
        if (cntEl) cntEl.value = String(cnt);
        return cnt === 1 ? `1-${dia}` : `${cnt}-${dia}(並列)`;
      };
      return {
        topSpec: normalizeWide(topSpec, 'topDia', 'topCount'),
        botSpec: normalizeWide(botSpec, 'botDia', 'botCount'),
      };
    }

    return {
      topSpec: this.updateTopSpecOptions(isDoubleStem, topSpec),
      botSpec: this.updateBotSpecOptions(isWideBase, isDoubleStem, botSpec),
    };
  }

  updateTopSpecOptions(isDoubleStem, currentVal) {
    const select = document.getElementById('topSpec');
    if (!select) return currentVal;
    select.innerHTML = '';

    let options = [];
    if (isDoubleStem) {
      options = [
        { v: '2-D13', t: '2-D13 (W配筋各1本)' },
        { v: '2-D16', t: '2-D16 (W配筋各1本)' },
        { v: '2-D13+2段2-D13', t: '2段筋 2-D13 + 2段2-D13' },
        { v: '2-D13+2段2-D16', t: '2段筋 2-D13 + 2段2-D16' },
        { v: '2-D16+2段2-D16', t: '2段筋 2-D16 + 2段2-D16' }
      ];
    } else {
      options = [
        { v: '1-D13', t: '1-D13 (1本)' },
        { v: '2-D13', t: '2-D13 (縦2段)' },
        { v: '2-D13(並列)', t: '2-D13 (横配置・並列2本)' },
        { v: '3-D13(並列)', t: '3-D13 (横配置・並列3本)' },
        { v: '1-D16', t: '1-D16 (1本)' },
        { v: '2-D16', t: '2-D16 (縦2段)' },
        { v: '2-D16(並列)', t: '2-D16 (横配置・並列2本)' },
        { v: '3-D16(並列)', t: '3-D16 (横配置・並列3本)' },
        { v: 'D13+D16', t: 'D13 + 2段D16 (縦2段)' }
      ];
    }

    options.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.v;
      o.textContent = opt.t;
      select.appendChild(o);
    });

    let targetVal = currentVal;
    const validValues = options.map(o => o.v);
    if (!validValues.includes(targetVal)) {
      targetVal = isDoubleStem ? '2-D13' : '1-D13';
    }
    select.value = targetVal;
    return targetVal;
  }

  updateBotSpecOptions(is250mm, isDoubleStem, currentVal) {
    const select = document.getElementById('botSpec');
    if (!select) return currentVal;
    select.innerHTML = '';

    let options = [];
    if (isDoubleStem) {
      options = [
        { v: '2-D13', t: '2-D13 (W配筋各1本)' },
        { v: '2-D16', t: '2-D16 (W配筋各1本)' },
        { v: '2-D13+2段2-D13', t: '2段筋 2-D13 + 2段2-D13' },
        { v: '2-D13+2段2-D16', t: '2段筋 2-D13 + 2段2-D16' },
        { v: '2-D16+2段2-D16', t: '2段筋 2-D16 + 2段2-D16' }
      ];
    } else if (is250mm) {
      options = [
        { v: '1-D13', t: '1-D13 (並列1本)' },
        { v: '2-D13', t: '2-D13 (並列2本)' },
        { v: '3-D13', t: '3-D13 (並列3本)' },
        { v: '1-D16', t: '1-D16 (並列1本)' },
        { v: '2-D16', t: '2-D16 (並列2本)' },
        { v: '3-D16', t: '3-D16 (並列3本)' }
      ];
    } else {
      options = [
        { v: '1-D13', t: '1-D13 (1段・1本)' },
        { v: '1-D16', t: '1-D16 (1段・1本)' },
        { v: 'D13+2段D13', t: '2段筋 D13 + 2段D13 (上下各1本)' },
        { v: 'D13+2段D16', t: '2段筋 D13 + 2段D16 (1段D13+2段D16)' },
        { v: 'D16+2段D13', t: '2段筋 D16 + 2段D13 (1段D16+2段D13)' },
        { v: 'D16+2段D16', t: '2段筋 D16 + 2段D16 (上下各1本)' }
      ];
    }

    options.forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.v;
      o.textContent = opt.t;
      select.appendChild(o);
    });

    let targetVal = currentVal;
    const validValues = options.map(o => o.v);
    if (!validValues.includes(targetVal)) {
      if (isDoubleStem) targetVal = '2-D13';
      else if (is250mm) targetVal = '3-D13';
      else targetVal = '1-D13';
    }
    select.value = targetVal;
    return targetVal;
  }

  renderTabs() {
    const container = document.getElementById('beamTabsContainer');
    if (!container) return;
    container.innerHTML = '';
    foundationState.beamList.forEach((beam, index) => {
      const btn = document.createElement('button');
      const isActive = index === foundationState.currentBeamIndex;
      btn.className = `px-3 py-1 rounded text-xs font-bold transition-all flex items-center gap-1 ${
        isActive 
          ? 'bg-blue-600 text-white shadow' 
          : 'text-slate-400 hover:text-white hover:bg-slate-800'
      }`;
      const isFG1Family = (beam.baseSpec === 'FG1' || beam.baseSpec === 'FG1_BOTH');
      const toeLabel = beam.baseToeWidthType === 'matchStem' ? '底盤同寸' : (beam.baseToeWidthType === 'fixed300' ? '底盤300' : '底盤250');
      const typeStr = beam.baseSpec === 'FG1_BOTH' ? `両側ハンチ/${toeLabel}` : (isFG1Family ? toeLabel : '内部');
      btn.innerHTML = `<span>${beam.title || beam.id}</span><span class="text-[10px] font-normal opacity-75">(${typeStr})</span>`;
      btn.onclick = () => foundationState.setCurrentBeamIndex(index);
      container.appendChild(btn);
    });

    const btnDel = document.getElementById('btnDeleteBeam');
    if (btnDel) {
      if (foundationState.beamList.length > 1) {
        btnDel.classList.remove('hidden');
      } else {
        btnDel.classList.add('hidden');
      }
    }
  }

  loadCurrentBeamToInputs() {
    const b = foundationState.getCurrentBeam();
    if (!b) return;

    const isFG1Family = (b.baseSpec === 'FG1' || b.baseSpec === 'FG1_BOTH');
    const typeStr = b.baseSpec === 'FG1_BOTH' ? 'FG1両側ハンチ仕様' : (b.baseSpec === 'FG1' ? 'FG1仕様' : 'FG2仕様');
    const titleInput = document.getElementById('beamTitleInput');
    if (titleInput && document.activeElement !== titleInput) {
      titleInput.value = b.title || b.id;
    }
    const lblSpec = document.getElementById('lblCurrentSignSpec');
    if (lblSpec) lblSpec.textContent = `(${typeStr})`;

    this.setVal('beamBaseSpec', b.baseSpec || 'FG1');
    this.setVal('baseToeWidthType', b.baseToeWidthType || 'matchStem');
    this.setVal('stemW', b.stemW || 150);
    this.setVal('slabT', b.slabT || 180);
    const txtSlab = document.getElementById('txtSlabT');
    if (txtSlab) txtSlab.textContent = (b.slabT || 180) + ' mm';

    b.stemArrangement = this.updateStemArrangementUI(b.stemW, b.stemArrangement || 'single');
    b.slabArrangement = this.updateSlabArrangementUI(b.slabT, b.slabArrangement || 'double');

    this.setVal('aboveGl', b.aboveGl !== undefined ? b.aboveGl : 400);
    this.setVal('aboveGlNum', b.aboveGl !== undefined ? b.aboveGl : 400);
    this.setVal('embedH', b.embedH !== undefined ? b.embedH : 500);
    this.setVal('embedHNum', b.embedH !== undefined ? b.embedH : 500);
    this.setVal('glToSlab', b.glToSlab !== undefined ? b.glToSlab : 50);
    this.setVal('levelerT', b.levelerT !== undefined ? b.levelerT : 10);
    this.setVal('centerLinePos', b.centerLinePos || 'stemCenter');
    this.setVal('centerLineOffset', b.centerLineOffset !== undefined ? b.centerLineOffset : Math.round((b.stemW || 150) / 2));
    const wrapCenterOffset = document.getElementById('wrapCenterLineOffset');
    if (wrapCenterOffset) wrapCenterOffset.classList.toggle('hidden', (b.centerLinePos || 'stemCenter') !== 'custom');
    this.setVal('stirrupBar', b.stirrupBar || 'D10@200');
    this.setVal('incTopStirrup', (b.incTopStirrup !== false).toString());
    this.setVal('incBotStirrup', (b.incBotStirrup !== false).toString());

    const isWideBase = isFG1Family && (b.baseToeWidthType === 'fixed250' || b.baseToeWidthType === 'fixed300');
    const isWideStem = (b.stemW || 150) >= 250;
    const specs = this.syncRebarSpecUI(isWideStem, isWideBase, b.stemArrangement === 'double', b.topSpec, b.botSpec);
    b.topSpec = specs.topSpec;
    b.botSpec = specs.botSpec;

    this.setVal('slabShortBar', foundationState.slabCommon.shortBar);
    this.setVal('slabLongBar', foundationState.slabCommon.longBar);

    const chk = document.getElementById('chkShowAvgGl');
    if (chk) chk.checked = foundationState.avgGlConfig.show;
    this.setVal('avgGlDiff', foundationState.avgGlConfig.diff);
    this.setVal('avgGlDiffNum', foundationState.avgGlConfig.diff);

    const chkSut = document.getElementById('chkShowSutecon');
    if (chkSut) chkSut.checked = b.showSutecon !== false;
    this.setVal('suteconT', b.suteconT !== undefined ? b.suteconT : 30);
    const chkSai = document.getElementById('chkShowSaiseki');
    if (chkSai) chkSai.checked = b.showSaiseki !== false;
    this.setVal('saisekiT', b.saisekiT !== undefined ? b.saisekiT : 60);
    const chkSubD = document.getElementById('chkShowSubDims');
    if (chkSubD) chkSubD.checked = b.showSubDims === true;

    const wrapToe = document.getElementById('wrapBaseToeWidth');
    if (wrapToe) wrapToe.style.display = (b.baseSpec === 'FG1' || b.baseSpec === 'FG1_BOTH') ? 'block' : 'none';
  }

  draw() {
    const b = foundationState.getCurrentBeam();
    if (!b) return;

    const aboveGl = (typeof b.aboveGl === 'number') ? b.aboveGl : 400;
    const embedH = (typeof b.embedH === 'number') ? b.embedH : 500;
    const totalH = aboveGl + embedH;
    const concD = Math.max(totalH - (b.levelerT || 0), 100);

    const setTxt = (id, str) => {
      const el = document.getElementById(id);
      if (el) el.textContent = str;
    };
    setTxt('lblConcD', concD);
    setTxt('txtGlToSlab', '+' + (b.glToSlab || 50) + ' mm');
    setTxt('txtLeveler', (b.levelerT || 10) + ' mm');
    setTxt('txtSlabT', (b.slabT || 180) + ' mm');

    renderFoundationSvg('viewportGroup', b, foundationState.avgGlConfig, foundationState.slabCommon, {
      showTable: true,
      subLayerConfig: foundationState.subLayerConfig
    });
    this.applyTransform();
  }

  // パン・ズーム操作
  resetView() {
    this.view.zoom = 0.82;
    this.view.panX = -10;
    this.view.panY = 30;
    this.applyTransform();
  }

  applyTransform() {
    const g = document.getElementById('viewportGroup');
    if (g) {
      g.setAttribute('transform', `translate(${this.view.panX}, ${this.view.panY}) scale(${this.view.zoom})`);
    }
  }

  initPanZoom() {
    const el = document.getElementById('viewerMain');
    if (!el) return;
    el.addEventListener('mousedown', (e) => {
      this.view.isPanning = true;
      this.view.startX = e.clientX - this.view.panX;
      this.view.startY = e.clientY - this.view.panY;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.view.isPanning) return;
      this.view.panX = e.clientX - this.view.startX;
      this.view.panY = e.clientY - this.view.startY;
      this.applyTransform();
    });
    window.addEventListener('mouseup', () => { this.view.isPanning = false; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.88;
      this.view.zoom = Math.min(Math.max(this.view.zoom * factor, 0.3), 3.0);
      this.applyTransform();
    }, { passive: false });
  }

  exportCurrentSvg() {
    const svg = document.getElementById('cadSvg');
    const b = foundationState.getCurrentBeam();

    const cloneSvg = svg.cloneNode(true);
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("width", "100%");
    bgRect.setAttribute("height", "100%");
    bgRect.setAttribute("fill", "#080c14");
    cloneSvg.insertBefore(bgRect, cloneSvg.firstChild);

    const blob = new Blob([cloneSvg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Foundation_Beam_${b.title || b.id}_Section.svg`;
    a.click();
  }
}
