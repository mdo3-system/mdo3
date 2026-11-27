/**
 * safety-cert.js
 * 構造安全証明書（第四号の二書式・第十七条の十四の二関係・A4 1頁）作成ツール
 * - 誓約書以降のページは不要のため、第四号の二書式（証明書本体）のみを正確に生成・出力
 * - 確認申請書PDF・ARCHITREND計算書からの自動流用＆事務所プロフィール保存対応
 * - リアルタイムA4プレビュー ＋ pdf-libベクターPDF生成 ＋ ブラウザ印刷対応
 */
window.SafetyCertTool = (function () {
  'use strict';

  const PROFILE_KEY = 'mdo3_safety_cert_profile_v1';
  const DRAFT_KEY = 'mdo3_safety_cert_draft_v1';
  let isInitializing = false;
  const $ = (id) => document.getElementById(id);

  function getDefaultCertDate() {
    const now = new Date();
    const reiwaYear = now.getFullYear() - 2018;
    return {
      era: '令和',
      year: String(reiwaYear > 0 ? reiwaYear : 1),
      month: String(now.getMonth() + 1),
      day: String(now.getDate()),
    };
  }

  function init() {
    if (!$('scFormRoot')) return;
    isInitializing = true;

    const defDate = getDefaultCertDate();
    if ($('scDateEra') && !$('scDateEra').value) $('scDateEra').value = defDate.era;
    if ($('scDateYear') && !$('scDateYear').value) $('scDateYear').value = defDate.year;
    if ($('scDateMonth') && !$('scDateMonth').value) $('scDateMonth').value = defDate.month;
    if ($('scDateDay') && !$('scDateDay').value) $('scDateDay').value = defDate.day;

    loadProfile();
    loadDraft();
    bindEvents();
    isInitializing = false;
    updatePreview();
  }

  function bindEvents() {
    const root = $('scFormRoot');
    root.querySelectorAll('input, select, textarea').forEach((el) => {
      el.addEventListener('input', updatePreview);
      el.addEventListener('change', updatePreview);
    });

    const btnSaveProf = $('btnScSaveProfile');
    if (btnSaveProf) {
      btnSaveProf.addEventListener('click', () => {
        saveProfile();
        showToast('建築士・建築士事務所プロフィールを保存しました。');
      });
    }

    const btnNote1 = $('btnScNote1');
    const btnNote2 = $('btnScNote2');
    const btnNote3 = $('btnScNote3');
    if (btnNote1) btnNote1.addEventListener('click', () => appendRemark('この証明書に係る建築物の部分（〇〇部分）について構造計算によりその安全性を確かめた。'));
    if (btnNote2) btnNote2.addEventListener('click', () => appendRemark('この証明書に係る建築物の部分（〇〇部分）について他に構造計算によりその安全性を確かめた建築士がいる。'));
    if (btnNote3) btnNote3.addEventListener('click', () => appendRemark('この証明書に係る建築物は法第68条の10第1項の認定を受けた型式に適合する建築物の部分（〇〇部分）を有する。'));

    const btnPdf = $('btnScDownloadPdf');
    if (btnPdf) btnPdf.addEventListener('click', downloadVectorPdf);

    const btnPrint = $('btnScPrint');
    if (btnPrint) {
      btnPrint.addEventListener('click', () => {
        document.body.classList.add('printing-safety');
        const cleanup = () => document.body.classList.remove('printing-safety');
        window.addEventListener('afterprint', cleanup, { once: true });
        window.print();
        setTimeout(cleanup, 1500);
      });
    }
  }

  function appendRemark(text) {
    const ta = $('scRemarks');
    if (!ta) return;
    ta.value = ta.value.trim() ? `${ta.value.trim()}\n${text}` : text;
    updatePreview();
  }

  function showToast(msg) {
    const el = $('scToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  function collectState() {
    const getRadio = (name) => {
      const checked = document.querySelector(`input[name="${name}"]:checked`);
      return checked ? checked.value : '';
    };
    return {
      dateEra: $('scDateEra')?.value || '令和',
      dateYear: $('scDateYear')?.value.trim() || '',
      dateMonth: $('scDateMonth')?.value.trim() || '',
      dateDay: $('scDateDay')?.value.trim() || '',
      archClass: $('scArchClass')?.value || '一級',
      archPref: $('scArchPref')?.value.trim() || '大臣',
      archNum: $('scArchNum')?.value.trim() || '',
      archAddr: $('scArchAddr')?.value.trim() || '',
      archName: $('scArchName')?.value.trim() || '',
      officeClass: $('scOfficeClass')?.value || '一級',
      officePref: $('scOfficePref')?.value.trim() || '東京都',
      officeNum: $('scOfficeNum')?.value.trim() || '',
      officeName: $('scOfficeName')?.value.trim() || '',
      officeAddr: $('scOfficeAddr')?.value.trim() || '',
      officeTel: $('scOfficeTel')?.value.trim() || '',
      ownerName: $('scOwnerName')?.value.trim() || '',
      address: $('scAddress')?.value.trim() || '',
      nameAndUsage: $('scNameAndUsage')?.value.trim() || '',
      buildArea: $('scBuildArea')?.value.trim() || '',
      totalArea: $('scTotalArea')?.value.trim() || '',
      maxHeight: $('scMaxHeight')?.value.trim() || '',
      eavesHeight: $('scEavesHeight')?.value.trim() || '',
      floorsAbove: $('scFloorsAbove')?.value.trim() || '',
      floorsBelow: $('scFloorsBelow')?.value.trim() || '',
      structureMain: $('scStructureMain')?.value.trim() || '木',
      structureSub: $('scStructureSub')?.value.trim() || '',
      buildingClass: getRadio('scBuildingClass') || '4',
      calcType: getRadio('scCalcType') || '5',
      calcTypeOther: $('scCalcTypeOther')?.value.trim() || '',
      calcMethod: getRadio('scCalcMethod') || '1',
      progName: $('scProgName')?.value.trim() || 'ARCHITREND ZERO Ver12 木造構造計算',
      progCert: getRadio('scProgCert') || '無',
      progCertNo: $('scProgCertNo')?.value.trim() || '',
      remarks: $('scRemarks')?.value.trim() || '',
    };
  }

  function saveProfile() {
    const s = collectState();
    const prof = {
      archClass: s.archClass,
      archPref: s.archPref,
      archNum: s.archNum,
      archAddr: s.archAddr,
      archName: s.archName,
      officeClass: s.officeClass,
      officePref: s.officePref,
      officeNum: s.officeNum,
      officeName: s.officeName,
      officeAddr: s.officeAddr,
      officeTel: s.officeTel,
      progName: s.progName,
      progCert: s.progCert,
      progCertNo: s.progCertNo,
    };
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(prof));
    } catch { }
  }

  function loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      const set = (id, v) => { if ($(id) && v !== undefined && v !== '') $(id).value = v; };
      set('scArchClass', p.archClass);
      set('scArchPref', p.archPref);
      set('scArchNum', p.archNum);
      set('scArchAddr', p.archAddr);
      set('scArchName', p.archName);
      set('scOfficeClass', p.officeClass);
      set('scOfficePref', p.officePref);
      set('scOfficeNum', p.officeNum);
      set('scOfficeName', p.officeName);
      set('scOfficeAddr', p.officeAddr);
      set('scOfficeTel', p.officeTel);
      set('scProgName', p.progName);
      set('scProgCertNo', p.progCertNo);
      if (p.progCert) {
        const r = document.querySelector(`input[name="scProgCert"][value="${p.progCert}"]`);
        if (r) r.checked = true;
      }
    } catch { }
  }

  /**
   * 確認申請書 / ARCHITRENDデータから自動反映
   */
  function applySharedData(data) {
    if (!data) return;
    const set = (id, v) => { if ($(id) && v !== undefined && v !== null && String(v).trim() !== '') $(id).value = String(v).trim(); };

    set('scOwnerName', data.ownerName);
    set('scAddress', data.address);

    if (data.projectName && data.usage) {
      set('scNameAndUsage', `${data.projectName}　${data.usage}`);
    } else if (data.projectName || data.usage) {
      set('scNameAndUsage', data.projectName || data.usage);
    }

    set('scBuildArea', data.buildingArea);
    set('scTotalArea', data.totalArea);
    set('scMaxHeight', data.maxHeight);
    set('scEavesHeight', data.eavesHeight);
    set('scFloorsAbove', data.storiesAbove);
    if ($('scFloorsBelow')) {
      const sb = String(data.storiesBelow || '').trim();
      $('scFloorsBelow').value = sb && sb !== '0' ? sb : '';
    }

    if (data.structure) {
      set('scStructureMain', data.structure.replace(/造$/, ''));
    }
    if (data.subStructure) {
      set('scStructureSub', data.subStructure.replace(/造$/, ''));
    }

    // 設計者・設計事務所情報（確認申請書にあれば反映）
    if (data.designerClass) set('scArchClass', data.designerClass);
    if (data.designerPref) set('scArchPref', data.designerPref);
    if (data.designerNum) set('scArchNum', data.designerNum);
    if (data.designerName) set('scArchName', data.designerName);
    if (data.designerAddr) set('scArchAddr', data.designerAddr);

    if (data.officeClass) set('scOfficeClass', data.officeClass);
    if (data.officePref) set('scOfficePref', data.officePref);
    if (data.officeNum) set('scOfficeNum', data.officeNum);
    if (data.officeName) set('scOfficeName', data.officeName);
    if (data.officeAddr) set('scOfficeAddr', data.officeAddr);
    if (data.officeTel) set('scOfficeTel', data.officeTel);

    // 確認申請書からの読込時は建築士・建築士事務所プロフィールも自動保存
    if (data.sourceType === 'kakunin') {
      saveProfile();
    }

    // 階数・構造から法20条区分を推定（木造2〜3階建ての一般住宅は第3号 or 第2号）
    const floors = Number(data.storiesAbove || 0);
    if (floors === 3 || (data.structure && !data.structure.includes('木'))) {
      const r2 = document.querySelector('input[name="scBuildingClass"][value="2"]');
      if (r2) r2.checked = true;
    } else if (floors >= 1 && floors <= 2 && (!data.structure || data.structure.includes('木'))) {
      const r3 = document.querySelector('input[name="scBuildingClass"][value="3"]');
      if (r3) r3.checked = true;
    }

    updatePreview();
  }

  function saveDraft() {
    if (isInitializing) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(collectState()));
    } catch { }
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;
      const map = [
        ['scDateEra', d.dateEra],
        ['scDateYear', d.dateYear],
        ['scDateMonth', d.dateMonth],
        ['scDateDay', d.dateDay],
        ['scArchClass', d.archClass],
        ['scArchPref', d.archPref],
        ['scArchNum', d.archNum],
        ['scArchAddr', d.archAddr],
        ['scArchName', d.archName],
        ['scOfficeClass', d.officeClass],
        ['scOfficePref', d.officePref],
        ['scOfficeNum', d.officeNum],
        ['scOfficeName', d.officeName],
        ['scOfficeAddr', d.officeAddr],
        ['scOfficeTel', d.officeTel],
        ['scOwnerName', d.ownerName],
        ['scAddress', d.address],
        ['scNameAndUsage', d.nameAndUsage],
        ['scBuildArea', d.buildArea],
        ['scTotalArea', d.totalArea],
        ['scMaxHeight', d.maxHeight],
        ['scEavesHeight', d.eavesHeight],
        ['scFloorsAbove', d.floorsAbove],
        ['scFloorsBelow', d.floorsBelow],
        ['scStructureMain', d.structureMain],
        ['scStructureSub', d.structureSub],
        ['scCalcTypeOther', d.calcTypeOther],
        ['scProgName', d.progName],
        ['scProgCertNo', d.progCertNo],
        ['scRemarks', d.remarks],
      ];
      for (const [id, v] of map) {
        if ($(id) && v !== undefined && v !== null) $(id).value = v;
      }
      const radios = [
        ['scBuildingClass', d.buildingClass],
        ['scCalcType', d.calcType],
        ['scCalcMethod', d.calcMethod],
        ['scProgCert', d.progCert],
      ];
      for (const [name, val] of radios) {
        if (val) {
          const r = document.querySelector(`input[name="${name}"][value="${val}"]`);
          if (r) r.checked = true;
        }
      }
    } catch { }
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch { }
  }

  function updatePreview() {
    const s = collectState();
    saveDraft();
    const setText = (id, val) => { const el = $(id); if (el) el.textContent = val; };

    setText('pvScDate', `${s.dateEra}　${s.dateYear || '  '}　年　${s.dateMonth || '  '}　月　${s.dateDay || '  '}　日`);
    setText('pvScArchClass', s.archClass);
    setText('pvScArchPref', s.archPref);
    setText('pvScArchNum', s.archNum);
    setText('pvScArchName', s.archName);
    setText('pvScOfficeClass', s.officeClass);
    setText('pvScOfficePref', s.officePref);
    setText('pvScOfficeNum', s.officeNum);
    setText('pvScOfficeName', s.officeName);
    setText('pvScOfficeAddr', s.officeAddr);
    setText('pvScOfficeTel', s.officeTel);
    setText('pvScOwnerName', s.ownerName);

    setText('pvScAddress', s.address);
    setText('pvScNameAndUsage', s.nameAndUsage);
    setText('pvScBuildArea', s.buildArea);
    setText('pvScTotalArea', s.totalArea);
    setText('pvScMaxHeight', s.maxHeight);
    setText('pvScEavesHeight', s.eavesHeight);
    setText('pvScFloorsAbove', s.floorsAbove);
    setText('pvScFloorsBelow', s.floorsBelow);
    const belowWrap = $('pvScFloorsBelowWrap');
    if (belowWrap) {
      belowWrap.style.display = s.floorsBelow && s.floorsBelow !== '0' ? '' : 'none';
    }
    setText('pvScStructMain', s.structureMain);
    setText('pvScStructSub', s.structureSub);

    for (let i = 1; i <= 4; i++) {
      const el = $(`pvScBldCls${i}`);
      if (el) el.classList.toggle('sc-circled', s.buildingClass === String(i));
    }
    for (let i = 1; i <= 6; i++) {
      const el = $(`pvScCalcType${i}`);
      if (el) el.classList.toggle('sc-circled', s.calcType === String(i));
    }
    setText('pvScCalcTypeOther', s.calcTypeOther);

    for (let i = 1; i <= 2; i++) {
      const el = $(`pvScCalcMethod${i}`);
      if (el) el.classList.toggle('sc-circled', s.calcMethod === String(i));
    }

    setText('pvScProgName', s.progName);
    setText('pvScProgCertYes', s.progCert === '有' ? '■有' : '□有');
    setText('pvScProgCertNo', s.progCert === '無' ? '■無' : '□無');
    setText('pvScProgCertNoTxt', s.progCertNo);
    setText('pvScRemarks', s.remarks);
  }

  /**
   * pdf-lib による第四号の二書式（A4 1ページ）ベクターPDF生成
   */
  async function downloadVectorPdf() {
    const btn = $('btnScDownloadPdf');
    const origHtml = btn ? btn.innerHTML : '';
    try {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ PDF生成中...</span>';
      }

      const { PDFDocument, rgb } = window.PDFLib;
      const fonts = await (window.PdfBinderEngine.loadJapaneseMinchoFonts
        ? window.PdfBinderEngine.loadJapaneseMinchoFonts((msg) => {
            if (btn) btn.innerHTML = `<span>⏳ ${msg}</span>`;
          })
        : window.PdfBinderEngine.loadJapaneseFonts((msg) => {
            if (btn) btn.innerHTML = `<span>⏳ ${msg}</span>`;
          }));

      const pdfDoc = await PDFDocument.create();
      pdfDoc.registerFontkit(window.fontkit);
      const font = await pdfDoc.embedFont(fonts.regular);
      const fontBold = await pdfDoc.embedFont(fonts.bold);

      const W = 595.28;
      const H = 841.89;
      const page = pdfDoc.addPage([W, H]);
      const black = rgb(0, 0, 0);
      const s = collectState();

      const normTxt = (t) =>
        String(t == null ? '' : t)
          .replace(/[\u2E80-\u2EFF\u2F00-\u2FDF\uF900-\uFAFF]/g, (ch) => ch.normalize('NFKC'))
          .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');

      const drawTxt = (text, x, y, size = 9.5, useBold = false) => {
        const clean = normTxt(text);
        if (!clean) return;
        page.drawText(clean, { x, y, size, font: useBold ? fontBold : font, color: black });
      };

      const drawCircleNum = (numStr, x, y, size = 9.5, isCircled = false) => {
        drawTxt(numStr, x, y, size, isCircled);
        if (isCircled) {
          page.drawCircle({
            x: x + size * 0.28,
            y: y + size * 0.34,
            size: size * 0.65,
            borderColor: black,
            borderWidth: 0.9,
          });
        }
      };

      const L = 58;
      const R = W - 58;
      const B = 56;

      // 様式番号ヘッダ（枠外）
      drawTxt('第四号の二様式（第十七条の十四の二関係）（Ａ４）', L, H - 56, 9.0);

      // タイトル（中央・太字・枠外）
      const title = '構造計算によって建築物の安全性を確かめた旨の証明書';
      const tw = fontBold.widthOfTextAtSize(title, 12.0);
      drawTxt(title, (W - tw) / 2, H - 90, 12.0, true);

      // リード文（枠外・左揃え）
      drawTxt('建築士法第２０条第２項の規定により、別添の構造計算書によって下記の建築物の安全性を確かめたこと', L, H - 122, 9.0);
      drawTxt('を証明します。', L, H - 138, 9.0);

      // 日付・建築士・建築士事務所欄（設計者の住所は非記載・名称は独立行・電話末に「番」）
      const dateStr = `${s.dateEra}　${s.dateYear || '  '}　年　${s.dateMonth || '  '}　月　${s.dateDay || '  '}　日`;
      const dateW = font.widthOfTextAtSize(normTxt(dateStr), 9.0);
      drawTxt(dateStr, R - dateW, H - 158, 9.0);

      const sigX = L + 160;
      drawTxt(`（${s.archClass}）建築士　　　（${s.archPref}）登録第　${s.archNum}　号`, sigX, H - 176, 9.0);
      drawTxt(`氏　名　　${s.archName}`, sigX + 16, H - 193, 9.0);

      drawTxt(`（${s.officeClass}）建築士事務所（${s.officePref}）知事登録第　${s.officeNum}　号`, sigX, H - 210, 9.0);
      drawTxt(`名　称　　${s.officeName}`, sigX + 16, H - 227, 9.0);
      drawTxt(`所在地　　${s.officeAddr}`, sigX + 16, H - 244, 8.8);

      const telStr = `電話　${s.officeTel}　番`;
      const telW = font.widthOfTextAtSize(normTxt(telStr), 9.0);
      drawTxt(telStr, R - telW, H - 262, 9.0);

      // 委託者行（表の直上・枠外）
      drawTxt(`（委託者）${s.ownerName}　　　殿`, L, H - 292, 9.2);

      // 表領域（表のみ外枠あり）
      const tblTop = H - 300;
      const colSplit = L + 112;
      const hasBelow = Boolean(s.floorsBelow && s.floorsBelow !== '0');
      const rows = [
        { h: 24, label: ['建築物の所在地'], draw: (yTop) => drawTxt(s.address, colSplit + 10, yTop - 16, 9.0) },
        { h: 24, label: ['建築物の名称及び用途'], draw: (yTop) => drawTxt(s.nameAndUsage, colSplit + 10, yTop - 16, 9.0) },
        { h: 24, label: ['建築面積'], draw: (yTop) => { drawTxt(s.buildArea, colSplit + 96, yTop - 16, 9.0); drawTxt('㎡', colSplit + 190, yTop - 16, 9.0); } },
        { h: 24, label: ['延べ面積'], draw: (yTop) => { drawTxt(s.totalArea, colSplit + 96, yTop - 16, 9.0); drawTxt('㎡', colSplit + 190, yTop - 16, 9.0); } },
        {
          h: 42,
          label: ['高さ'],
          draw: (yTop) => {
            drawTxt('１　最高の高さ', colSplit + 10, yTop - 14, 8.8);
            drawTxt(s.maxHeight, colSplit + 126, yTop - 14, 8.8);
            drawTxt('m', colSplit + 190, yTop - 14, 8.8);
            page.drawLine({ start: { x: colSplit, y: yTop - 21 }, end: { x: R, y: yTop - 21 }, thickness: 0.6, color: black });
            drawTxt('２　最高の軒の高さ', colSplit + 10, yTop - 35, 8.8);
            drawTxt(s.eavesHeight, colSplit + 126, yTop - 35, 8.8);
            drawTxt('m', colSplit + 190, yTop - 35, 8.8);
          },
        },
        {
          h: 24,
          label: ['階数'],
          draw: (yTop) =>
            drawTxt(
              hasBelow ? `地上　　${s.floorsAbove}　　階　　　地下　${s.floorsBelow}　階` : `地上　　${s.floorsAbove}　　階`,
              colSplit + 10,
              yTop - 16,
              9.0
            ),
        },
        {
          h: 24,
          label: ['構造'],
          draw: (yTop) => drawTxt(`　　${s.structureMain}　造　　　一部　　${s.structureSub}　　造`, colSplit + 24, yTop - 16, 9.0),
        },
        {
          h: 62,
          label: ['建築物の区分'],
          draw: (yTop) => {
            const opts = [
              ['1', '建築基準法（以下「法」という。）第20条第1項第1号に掲げる建築物'],
              ['2', '法第20条第1項第2号に掲げる建築物'],
              ['3', '法第20条第1項第3号に掲げる建築物'],
              ['4', '法第20条第1項第4号に掲げる建築物'],
            ];
            opts.forEach(([n, txt], idx) => {
              const yy = yTop - 14 - idx * 14.0;
              drawCircleNum(n, colSplit + 10, yy, 8.5, s.buildingClass === n);
              drawTxt(txt, colSplit + 24, yy, 8.5);
            });
          },
        },
        {
          h: 96,
          label: ['別添の構造計算書に係', 'る構造計算の種類'],
          draw: (yTop) => {
            const opts = [
              ['1', '建築基準法施行令（以下、「令」という。）第81条第1項に定める基準に従った構造計算'],
              ['2', '令第81条第2項第1号イに規定する構造計算'],
              ['3', '令第81条第2項第1号ロに規定する構造計算'],
              ['4', '令第81条第2項第2号イに規定する構造計算'],
              ['5', '令第81条第3項に定める基準に従った構造計算'],
              ['6', `その他（ ${s.calcTypeOther} ）`],
            ];
            opts.forEach(([n, txt], idx) => {
              const yy = yTop - 14 - idx * 14.2;
              drawCircleNum(n, colSplit + 10, yy, 8.2, s.calcType === n);
              drawTxt(txt, colSplit + 24, yy, 8.2);
            });
          },
        },
        {
          h: 34,
          label: ['別添の構造計算書に係', 'る構造計算の方法'],
          draw: (yTop) => {
            drawCircleNum('1', colSplit + 10, yTop - 13, 8.5, s.calcMethod === '1');
            drawTxt('国土交通大臣が定めた方法によるもの', colSplit + 24, yTop - 13, 8.5);
            drawCircleNum('2', colSplit + 10, yTop - 27, 8.5, s.calcMethod === '2');
            drawTxt('国土交通大臣の認定を受けたプログラムによるもの', colSplit + 24, yTop - 27, 8.5);
          },
        },
        {
          h: 46,
          label: ['当該構造計算に用いた', 'プログラム'],
          draw: (yTop) => {
            drawTxt(`１　名称　　　　　　（ ${s.progName} ）`, colSplit + 10, yTop - 13, 8.5);
            const yesBox = s.progCert === '有' ? '■有' : '□有';
            const noBox = s.progCert === '無' ? '■無' : '□無';
            drawTxt(`２　国土交通大臣の認定　　　${yesBox}　　${noBox}`, colSplit + 10, yTop - 27, 8.5);
            drawTxt(`３　認定番号　　　　（ ${s.progCertNo} ）`, colSplit + 10, yTop - 41, 8.5);
          },
        },
        {
          h: 60,
          label: ['備考'],
          draw: (yTop) => {
            const lines = (s.remarks || '').split(/\r?\n/);
            lines.slice(0, 5).forEach((ln, idx) => {
              drawTxt(ln, colSplit + 10, yTop - 15 - idx * 13, 8.5);
            });
          },
        },
      ];

      // 合計高さを調整（最終行がBにぴったり収まるよう）
      const fixedSum = rows.slice(0, -1).reduce((a, r) => a + r.h, 0);
      rows[rows.length - 1].h = Math.max(46, tblTop - B - fixedSum);
      const tblBottom = tblTop - rows.reduce((a, r) => a + r.h, 0);

      // 表の外枠および縦罫線
      page.drawRectangle({ x: L, y: tblBottom, width: R - L, height: tblTop - tblBottom, borderColor: black, borderWidth: 1.0 });
      page.drawLine({ start: { x: colSplit, y: tblTop }, end: { x: colSplit, y: tblBottom }, thickness: 0.7, color: black });

      let curY = tblTop;
      rows.forEach((row, rIdx) => {
        const lblTopOffset = row.label.length === 1 ? Math.min(16, row.h / 2 + 4) : 14;
        row.label.forEach((lbl, idx) => {
          drawTxt(lbl, L + 6, curY - lblTopOffset - idx * 12, 8.5);
        });
        row.draw(curY);
        curY -= row.h;
        if (rIdx < rows.length - 1) {
          page.drawLine({ start: { x: L, y: curY }, end: { x: R, y: curY }, thickness: 0.7, color: black });
        }
      });

      // 2ページ目：（記入注意）
      const page2 = pdfDoc.addPage([W, H]);
      const drawTxt2 = (text, x, y, size = 9.5) => {
        const clean = normTxt(text);
        if (!clean) return;
        page2.drawText(clean, { x, y, size, font, color: black });
      };
      const notesP2 = [
        { num: '（記入注意）1', lines: ['構造計算を共同で行った場合においては、連名で証明してください。'], indent: 150, gapAfter: 6 },
        {
          num: '2',
          lines: [
            '建築物のニ以上の部分がエキスパンションジョイントその他の相互に応力を伝えない構造',
            '方法のみで接している場合にあっては、当該建築物の部分ごとにこの証明書を作成し、設',
            '計の委託者に交付してください。',
          ],
          indent: 150,
          gapAfter: 6,
        },
        { num: '3', lines: ['「建築物の区分」の欄は、該当するものの番号を○で囲んでください。'], indent: 150, gapAfter: 6 },
        {
          num: '4',
          lines: [
            '「別添の構造計算書に係る構造計算の種類」の欄は、該当するものの番号を○で囲んでく',
            'ださい。「６ その他」に該当する場合は、具体的な構造計算の方法を併せて記入してくだ',
            'さい。',
          ],
          indent: 150,
          gapAfter: 6,
        },
        {
          num: '5',
          lines: [
            '「別添の構造計算書に係る構造計算の方法」の欄は「別添の構造計算書に係る構造計算の',
            '種類」の欄で１又は６のいずれかを選択した場合は記入する必要はありません。',
          ],
          indent: 150,
          gapAfter: 6,
        },
        {
          num: '6',
          lines: [
            '「当該構造計算に用いたプログラム」の欄は、プログラムを用いて構造計算を行った場合',
            'に記入してください。複数のプログラムを用いた場合は、すべてのプログラムについて記',
            '入してください。',
          ],
          indent: 150,
          gapAfter: 6,
        },
        {
          num: '7',
          lines: [
            '次の①から③までに掲げる場合に該当する場合は、「備考」の欄に、それぞれ当該①から③',
            'までに定める事項を記入してください。',
          ],
          indent: 150,
          gapAfter: 4,
        },
        {
          num: '①',
          numX: 168,
          lines: ['この証明書に係る建築物の部分について構造計算によりその安全性を確かめた', '場合 その旨及び当該部分'],
          indent: 186,
          gapAfter: 4,
        },
        {
          num: '②',
          numX: 168,
          lines: ['この証明書に係る建築物の部分について他に構造計算によりその安全性を確か', 'めた建築士がいる場合 その旨及び当該部分'],
          indent: 186,
          gapAfter: 4,
        },
        {
          num: '③',
          numX: 168,
          lines: ['この証明書に係る建築物が法第６８条の１０第１項の認定を受けた型式に適合', 'する建築物の部分を有する場合 その旨及び当該部分'],
          indent: 186,
          gapAfter: 6,
        },
        {
          num: '8',
          lines: [
            '7②の場合にあっては、当該建築士が交付した構造計算により安全性を確かめた旨の証明書',
            '及びそれに添付された構造計算書を、この証明書に添えてください。',
          ],
          indent: 150,
          gapAfter: 6,
        },
      ];

      let y2 = H - 72;
      for (const item of notesP2) {
        if (item.num.startsWith('（記入注意）')) {
          drawTxt2('（記入注意）1', 76, y2, 9.5);
        } else {
          drawTxt2(item.num, item.numX || 134, y2, 9.5);
        }
        for (let li = 0; li < item.lines.length; li++) {
          drawTxt2(item.lines[li], item.indent, y2, 9.5);
          y2 -= 17;
        }
        y2 -= item.gapAfter;
      }

      const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = (s.nameAndUsage || '物件').replace(/[\\/:*?"<>|]/g, '_').slice(0, 30);
      a.href = url;
      a.download = `構造安全証明書_${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast('構造安全証明書（PDF）をダウンロードしました！');
    } catch (err) {
      console.error(err);
      alert('PDF生成中にエラーが発生しました: ' + err.message);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }

  return {
    init,
    applySharedData,
    updatePreview,
    clearDraft,
  };
})();
