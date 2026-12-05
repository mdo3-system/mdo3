/**
 * policy-generator.js
 * 構造上の特徴・構造設計方針 自動作成ツール（ARCHITREND ZERO 設計方針欄コピペ用・テキスト専用）
 * - 2025年4月施行 改正建築基準法 / グレー本2025 / ARCHITREND ZERO 説明書 第23版 完全準拠
 * - 規模による矛盾を排除した「高さ16m以下、◯階建て」表記
 * - 令第46条第4項省略、耐震等級(Co=0.20/0.25/0.30)、静岡県Zs=1.2、詳細計算法、金物工法(Tec-One P3)対応
 */
(function () {
  'use strict';

  const POLICY_STORAGE_KEY = 'mdo3_design_policy_saved_v1';
  const $ = (id) => document.getElementById(id);

  function initPolicyTool() {
    bindModeTabs();
    if (!$('policyFormRoot')) return;

    bindPolicyEvents();
    loadSavedPolicyIfAny();
    renderPolicyText();
  }

  /**
   * ヘッダー直下の4大モード切替タブ
   * （計算書PDF統合・製本 ⇔ 設計方針 ⇔ 構造安全証明書 ⇔ 東京都 施工結果報告書）
   */
  function bindModeTabs() {
    const modeTabs = document.querySelectorAll('.mode-switch-btn');
    const panes = {
      pdf: $('modePanePdfBinder'),
      policy: $('modePaneDesignPolicy'),
      safety: $('modePaneSafetyCert'),
      seko: $('modePaneSeko'),
      viewer: $('modePaneDualViewer'),
    };
    if (!modeTabs.length) return;

    modeTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        modeTabs.forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
        Object.keys(panes).forEach((k) => {
          if (panes[k]) panes[k].classList.toggle('hidden', k !== mode);
        });
        if (mode === 'policy') {
          renderPolicyText();
        } else if (mode === 'safety' && window.SafetyCertTool) {
          window.SafetyCertTool.updatePreview();
        } else if (mode === 'viewer' && window.DualViewerUI) {
          window.DualViewerUI.onShow();
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function bindPolicyEvents() {
    const root = $('policyFormRoot');
    root.querySelectorAll('input, select, textarea').forEach((el) => {
      el.addEventListener('input', () => {
        syncConditionalVisibility();
        renderPolicyText();
      });
      el.addEventListener('change', () => {
        syncConditionalVisibility();
        renderPolicyText();
      });
    });

    // クイックプリセットボタン
    document.querySelectorAll('.policy-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyQuickPreset(btn.dataset.preset);
        syncConditionalVisibility();
        renderPolicyText();
      });
    });

    // クリップボードへコピー
    $('btnCopyPolicyText').addEventListener('click', async () => {
      const txt = $('policyOutputTextarea').value;
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        showPolicyToast('クリップボードにコピーしました！ARCHITREND ZEROの「設計方針」欄へ貼り付けてください。');
      } catch {
        $('policyOutputTextarea').select();
        document.execCommand('copy');
        showPolicyToast('テキストをコピーしました！');
      }
    });

    // .txt ファイルダウンロード
    $('btnDownloadPolicyTxt').addEventListener('click', () => {
      const txt = $('policyOutputTextarea').value;
      if (!txt) return;
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      a.href = url;
      a.download = `構造上の特徴・設計方針_${today}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });

    // 自社標準として保存
    $('btnSavePolicyPreset').addEventListener('click', () => {
      const state = collectFormState();
      localStorage.setItem(POLICY_STORAGE_KEY, JSON.stringify(state));
      showPolicyToast('現在の回答内容を「自社標準テンプレート」としてブラウザに記憶しました。');
    });

    // 初期状態へ戻す
    $('btnResetPolicyForm').addEventListener('click', () => {
      if (!confirm('設計方針の入力内容を初期値へ戻しますか？')) return;
      localStorage.removeItem(POLICY_STORAGE_KEY);
      applyQuickPreset('std_2f');
      syncConditionalVisibility();
      renderPolicyText();
    });

    syncConditionalVisibility();
  }

  function showPolicyToast(msg) {
    const el = $('policyToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  /**
   * 平面不整形（突出・くびれ）検定：Lh/Lf<1/2、Lh/Ll<1/2、A≧14㎡ の全てに該当でゾーン別検討要
   */
  function evalIrregularPlan(s) {
    if (s.irrCheck !== 'check') return null;
    const n = (v) => (v === '' || v === undefined || v === null || isNaN(Number(v)) ? null : Number(v));
    const Lh = n(s.irrLh), Lf = n(s.irrLf), Ll = n(s.irrLl), A = n(s.irrA);
    const ready = Lh !== null && Lf > 0 && Ll > 0 && A !== null;
    if (!ready) return { ready: false };
    const r1 = Lh / Lf;
    const r2 = Lh / Ll;
    const c1 = r1 < 0.5;
    const c2 = r2 < 0.5;
    const c3 = A >= 14;
    const zone = c1 && c2 && c3;
    const mark = (b) => (b ? '該当' : '非該当');
    const text =
      `Lh = ${Lh} m、Lf = ${Lf} m、Ll = ${Ll} m、小さい方の面積 A = ${A} ㎡ に対し、` +
      `Lh/Lf = ${r1.toFixed(3)}（＜1/2：${mark(c1)}）、Lh/Ll = ${r2.toFixed(3)}（＜1/2：${mark(c2)}）、A = ${A} ㎡（≧14㎡：${mark(c3)}）となる。` +
      (zone
        ? '全ての条件に該当するため、平面不整形（突出・くびれ）に該当し、ゾーン別の検討を行う。'
        : '全ての条件には該当しない（1つ以上非該当）ため、ゾーン別の検討は不要とする。');
    return { ready: true, r1, r2, A, c1, c2, c3, zone, text, mark };
  }

  function updateIrregularResult() {
    const wrap = $('polIrrWrap');
    if (!wrap) return;
    const check = $('polIrrCheck') ? $('polIrrCheck').value : 'none';
    wrap.classList.toggle('hidden', check !== 'check');
    const box = $('polIrrResult');
    if (!box) return;
    const res = evalIrregularPlan(collectFormState());
    if (!res) { box.textContent = ''; return; }
    if (!res.ready) { box.textContent = 'Lh・Lf・Ll・A をすべて入力すると判定します。'; return; }
    const m = res.mark;
    box.textContent =
      `Lh/Lf = ${res.r1.toFixed(3)}　＜1/2：${m(res.c1)}\n` +
      `Lh/Ll = ${res.r2.toFixed(3)}　＜1/2：${m(res.c2)}\n` +
      `A = ${res.A} ㎡　≧14㎡：${m(res.c3)}\n` +
      (res.zone ? '→ 全て該当：ゾーン別の検討が必要' : '→ 1つ以上非該当：ゾーン別の検討は不要');
  }

  function syncConditionalVisibility() {
    updateIrregularResult();
    const stories = $('polStories').value;
    const isHiraya = stories === '1';
    const rigWrap = $('polRigidityWrap');
    if (rigWrap) rigWrap.classList.toggle('hidden', isHiraya);

    const isMetal = $('polJointMethod').value === 'tecone';
    const metalNote = $('polMetalNoteWrap');
    if (metalNote) metalNote.classList.toggle('hidden', !isMetal);

    const surveyStatus = $('polSoilSurveyStatus') ? $('polSoilSurveyStatus').value : 'done';
    const isUnexecuted = surveyStatus === 'unexecuted';
    if ($('polGroundDetailModeWrap')) $('polGroundDetailModeWrap').classList.toggle('hidden', isUnexecuted);
    if ($('polUnexecutedSoilWrap')) $('polUnexecutedSoilWrap').classList.toggle('hidden', !isUnexecuted);
    if ($('polSoilSurveyWrap')) $('polSoilSurveyWrap').classList.toggle('hidden', isUnexecuted);
    if ($('polSoftGroundWrap')) $('polSoftGroundWrap').classList.toggle('hidden', isUnexecuted);
    if ($('polGroundImproveWrap')) {
      const softStatus = $('polSoftGroundStatus') ? $('polSoftGroundStatus').value : 'none';
      $('polGroundImproveWrap').classList.toggle('hidden', isUnexecuted || softStatus !== 'improve');
    }
    if (isUnexecuted && $('polGroundDetailMode')) {
      $('polGroundDetailMode').value = 'simple';
    }
  }

  function applyQuickPreset(presetKey) {
    // 共通初期化
    $('polDetailLevel').value = 'detailed';
    $('polStories').value = '2';
    $('polUsage').value = '一戸建ての住宅（専用住宅）';
    $('polPlanShape').value = 'regular';
    $('polPlanNote').value = '';
    if ($('polPlanSkewWall')) $('polPlanSkewWall').checked = false;
    if ($('polIrrCheck')) $('polIrrCheck').value = 'none';
    ['polIrrLh', 'polIrrLf', 'polIrrLl', 'polIrrA'].forEach((id) => { if ($(id)) $(id).value = ''; });
    $('polElevShape').value = 'regular';
    $('polElevNote').value = '';
    $('polJointMethod').value = 'conventional';
    $('polMetalMaker').value = '株式会社タツミ製「Tec-One P3（ピン接合プレカット金物工法）」';
    $('polWallBrace').checked = true;
    $('polWallPlywood').checked = true;
    $('polWallParticle').checked = false;
    $('polWallMdf').checked = false;
    $('polWallOsb').checked = false;
    $('polWallCert').checked = false;
    $('polWallCertName').value = '';
    $('polWallQuasi').checked = true;
    $('polWallQuasiName').value = 'せっこうボード';
    $('polWallDamper').checked = false;
    $('polWallDamperName').value = '';
    $('polFloorSpec').value = 'rigid';
    $('polRoofSpec').value = 'rafter_plywood';
    $('polHorizDetailCalc').checked = false;
    $('polHorizDetailNote').value = '勾配屋根構面';
    $('polQuakeGrade').value = '1';
    $('polZoneZ').value = '1.0';
    $('polShizuokaZs').checked = false;
    $('polSnowArea').value = 'general';
    $('polSoilType').value = '2';
    $('polFoundationType').value = 'mat';
    $('polBearingCap').value = '30.0';
    if ($('polSoilSurveyStatus')) $('polSoilSurveyStatus').value = 'done';
    if ($('polGroundDetailMode')) $('polGroundDetailMode').value = 'simple';
    if ($('polUnexecutedSoilKind')) $('polUnexecutedSoilKind').value = 'sandy';
    $('polSoilSurvey').value = 'sws';
    if ($('polSoftGroundStatus')) $('polSoftGroundStatus').value = 'none';
    $('polGroundImprove').value = 'none';
    $('polHighFound').value = 'none';
    $('polHighFoundNote').value = '';
    $('polDriftLimit').value = '150';
    $('polEccLimit').value = '0.30';
    $('polPulloutMethod').value = 'n_value';
    $('polBeamDeficit300').checked = true;
    $('polOmitSillBending').checked = true;
    $('polGraybookVer').value = '2025';
    $('polBesshiMerikomi').checked = true;
    $('polBesshiWindBeam').checked = false;
    $('polBesshiJintsuko').checked = true;
    $('polBesshiIrregSlab').checked = false;
    $('polBesshiCornerFound').checked = false;
    $('polBesshiCantilever').checked = false;
    $('polBesshiOhbiki').checked = false;
    $('polBesshiOther').value = '';

    if (presetKey === 'std_3f') {
      $('polStories').value = '3';
      $('polDriftLimit').value = '120';
    } else if (presetKey === 'hiraya') {
      $('polStories').value = '1';
      $('polBesshiWindBeam').checked = false;
    } else if (presetKey === 'tecone') {
      $('polJointMethod').value = 'tecone';
      $('polWallCert').checked = true;
      $('polWallCertName').value = 'ダイライトMS 9mm';
    } else if (presetKey === 'grade3') {
      $('polQuakeGrade').value = '3';
      $('polHorizDetailCalc').checked = true;
    } else if (presetKey === 'shizuoka') {
      $('polZoneZ').value = '1.0';
      $('polShizuokaZs').checked = true;
    }
  }

  function collectFormState() {
    return {
      detailLevel: $('polDetailLevel').value,
      stories: $('polStories').value,
      usage: $('polUsage').value.trim(),
      planShape: $('polPlanShape').value,
      planNote: $('polPlanNote').value.trim(),
      planSkewWall: $('polPlanSkewWall') ? $('polPlanSkewWall').checked : false,
      irrCheck: $('polIrrCheck') ? $('polIrrCheck').value : 'none',
      irrLh: $('polIrrLh') ? $('polIrrLh').value : '',
      irrLf: $('polIrrLf') ? $('polIrrLf').value : '',
      irrLl: $('polIrrLl') ? $('polIrrLl').value : '',
      irrA: $('polIrrA') ? $('polIrrA').value : '',
      elevShape: $('polElevShape').value,
      elevNote: $('polElevNote').value.trim(),
      jointMethod: $('polJointMethod').value,
      metalMaker: $('polMetalMaker').value.trim(),
      wallBrace: $('polWallBrace').checked,
      wallPlywood: $('polWallPlywood').checked,
      wallParticle: $('polWallParticle').checked,
      wallMdf: $('polWallMdf').checked,
      wallOsb: $('polWallOsb').checked,
      wallCert: $('polWallCert').checked,
      wallCertName: $('polWallCertName').value.trim(),
      wallQuasi: $('polWallQuasi').checked,
      wallQuasiName: $('polWallQuasiName').value.trim(),
      wallDamper: $('polWallDamper').checked,
      wallDamperName: $('polWallDamperName').value.trim(),
      floorSpec: $('polFloorSpec').value,
      roofSpec: $('polRoofSpec').value,
      horizDetailCalc: $('polHorizDetailCalc').checked,
      horizDetailNote: $('polHorizDetailNote').value.trim(),
      quakeGrade: $('polQuakeGrade').value,
      zoneZ: $('polZoneZ').value,
      shizuokaZs: $('polShizuokaZs').checked,
      snowArea: $('polSnowArea').value,
      soilType: $('polSoilType').value,
      foundationType: $('polFoundationType').value,
      bearingCap: $('polBearingCap').value.trim(),
      soilSurveyStatus: $('polSoilSurveyStatus') ? $('polSoilSurveyStatus').value : 'done',
      groundDetailMode: $('polGroundDetailMode') ? $('polGroundDetailMode').value : 'simple',
      unexecutedSoilKind: $('polUnexecutedSoilKind') ? $('polUnexecutedSoilKind').value : 'sandy',
      soilSurvey: $('polSoilSurvey').value,
      softGroundStatus: $('polSoftGroundStatus') ? $('polSoftGroundStatus').value : 'none',
      groundImprove: $('polGroundImprove').value,
      highFound: $('polHighFound').value,
      highFoundNote: $('polHighFoundNote').value.trim(),
      driftLimit: $('polDriftLimit').value,
      eccLimit: $('polEccLimit').value,
      pulloutMethod: $('polPulloutMethod').value,
      beamDeficit300: $('polBeamDeficit300').checked,
      omitSillBending: $('polOmitSillBending').checked,
      graybookVer: $('polGraybookVer').value,
      besshiMerikomi: $('polBesshiMerikomi').checked,
      besshiWindBeam: $('polBesshiWindBeam').checked,
      besshiJintsuko: $('polBesshiJintsuko').checked,
      besshiIrregSlab: $('polBesshiIrregSlab').checked,
      besshiCornerFound: $('polBesshiCornerFound').checked,
      besshiCantilever: $('polBesshiCantilever').checked,
      besshiOhbiki: $('polBesshiOhbiki').checked,
      besshiOther: $('polBesshiOther').value.trim(),
    };
  }

  function loadSavedPolicyIfAny() {
    const raw = localStorage.getItem(POLICY_STORAGE_KEY);
    if (!raw) return;
    try {
      const s = JSON.parse(raw);
      const setVal = (id, val) => { if ($(id) && val !== undefined) $(id).value = val; };
      const setChk = (id, val) => { if ($(id) && typeof val === 'boolean') $(id).checked = val; };
      setVal('polDetailLevel', s.detailLevel);
      setVal('polStories', s.stories);
      setVal('polUsage', s.usage);
      setVal('polPlanShape', s.planShape);
      setVal('polPlanNote', s.planNote);
      setChk('polPlanSkewWall', s.planSkewWall);
      setVal('polIrrCheck', s.irrCheck);
      setVal('polIrrLh', s.irrLh);
      setVal('polIrrLf', s.irrLf);
      setVal('polIrrLl', s.irrLl);
      setVal('polIrrA', s.irrA);
      setVal('polElevShape', s.elevShape);
      setVal('polElevNote', s.elevNote);
      setVal('polJointMethod', s.jointMethod);
      setVal('polMetalMaker', s.metalMaker);
      setChk('polWallBrace', s.wallBrace);
      setChk('polWallPlywood', s.wallPlywood);
      setChk('polWallParticle', s.wallParticle);
      setChk('polWallMdf', s.wallMdf);
      setChk('polWallOsb', s.wallOsb);
      setChk('polWallCert', s.wallCert);
      setVal('polWallCertName', s.wallCertName);
      setChk('polWallQuasi', s.wallQuasi);
      setVal('polWallQuasiName', s.wallQuasiName);
      setChk('polWallDamper', s.wallDamper);
      setVal('polWallDamperName', s.wallDamperName);
      setVal('polFloorSpec', s.floorSpec);
      setVal('polRoofSpec', s.roofSpec);
      setChk('polHorizDetailCalc', s.horizDetailCalc);
      setVal('polHorizDetailNote', s.horizDetailNote);
      setVal('polQuakeGrade', s.quakeGrade);
      setVal('polZoneZ', s.zoneZ);
      setChk('polShizuokaZs', s.shizuokaZs);
      setVal('polSnowArea', s.snowArea);
      setVal('polSoilType', s.soilType);
      setVal('polFoundationType', s.foundationType);
      setVal('polBearingCap', s.bearingCap);
      setVal('polSoilSurveyStatus', s.soilSurveyStatus);
      setVal('polGroundDetailMode', s.groundDetailMode);
      setVal('polUnexecutedSoilKind', s.unexecutedSoilKind);
      setVal('polSoilSurvey', s.soilSurvey);
      setVal('polSoftGroundStatus', s.softGroundStatus);
      setVal('polGroundImprove', s.groundImprove);
      setVal('polHighFound', s.highFound);
      setVal('polHighFoundNote', s.highFoundNote);
      setVal('polDriftLimit', s.driftLimit);
      setVal('polEccLimit', s.eccLimit);
      setVal('polPulloutMethod', s.pulloutMethod);
      setChk('polBeamDeficit300', s.beamDeficit300);
      setChk('polOmitSillBending', s.omitSillBending);
      setVal('polGraybookVer', s.graybookVer);
      setChk('polBesshiMerikomi', s.besshiMerikomi);
      setChk('polBesshiWindBeam', s.besshiWindBeam);
      setChk('polBesshiJintsuko', s.besshiJintsuko);
      setChk('polBesshiIrregSlab', s.besshiIrregSlab);
      setChk('polBesshiCornerFound', s.besshiCornerFound);
      setChk('polBesshiCantilever', s.besshiCantilever);
      setChk('polBesshiOhbiki', s.besshiOhbiki);
      setVal('polBesshiOther', s.besshiOther);
      syncConditionalVisibility();
    } catch {
      // ignore corrupted storage
    }
  }

  /**
   * 質問回答から ARCHITREND ZERO 設計方針欄コピペ用の純粋プレーンテキストを生成
   */
  function buildPolicyPlainText(s) {
    const isDetailed = s.detailLevel === 'detailed';
    const isHiraya = s.stories === '1';
    const isMixedRc = s.stories === 'mixed_rc';
    const graybookTitle =
      s.graybookVer === '2017'
        ? '「木造軸組工法住宅の許容応力度設計（2017年版）」（公益財団法人 日本住宅・木材技術センター）'
        : '「木造軸組工法住宅の許容応力度設計（2025年版）」（公益財団法人 日本住宅・木材技術センター）';

    const storyLabelMap = {
      '1': '平屋建て（1階建て）',
      '2': '地上2階建て',
      '3': '地上3階建て',
      mixed_rc: '地上3階建て（1階RC造・2〜3階木造の混構造）',
    };
    const storyText = storyLabelMap[s.stories] || '地上2階建て';
    const usageText = s.usage || '一戸建ての住宅（専用住宅）';

    // 平面形状文
    const planTextMap = {
      regular: '平面形状はほぼ長方形（整形）であり、不整形によりゾーン分け等の構造計算上の特別な配慮を要する形状ではない。',
      slight_indent: '平面形状は一部に凹凸があるものの、ゾーンを分けて検討が必要なほどの不整形ではなく、整形建築物として取り扱う。',
      narrow: '平面形状は間口が狭く細長い形状であるため、水平構面の剛性・許容せん断耐力および偏心に十分配慮して構造計画を行う。',
      irregular: '平面形状はL字型・コの字型等の不整形に該当するため、入隅部等の水平構面の剛性・耐力および横架材接合部の引張耐力に配慮して検討を行う。',
    };
    let planSentence = planTextMap[s.planShape] || planTextMap.regular;
    if (s.planNote) planSentence += `（${s.planNote}）`;
    const irrRes = evalIrregularPlan(s);
    if (irrRes && irrRes.ready) {
      planSentence += `\n　平面不整形（突出・くびれ）の検定：${irrRes.text}`;
    }
    if (s.planSkewWall) {
      planSentence +=
        '\n　また、平面に斜め壁を有する形状であり、ARCHITREND ZERO 構造計算プログラムの仕様上、斜め壁部は耐力壁の中心位置にてX・Y方向へ耐力を割り振って検定されるため、実際の耐力壁配置通りにおいては水平構面の検定およびアンカーボルトの検定でNGが生じるほか、斜め壁に接する柱の引張耐力が算出されず、基礎梁・スラブの検定も一部プログラム上で実施できない。';
    }

    // 立面形状文
    const elevTextMap = {
      regular: isHiraya
        ? '立面形状は平屋建ての整形な形状であり、構造計算上の特別な配慮を要する形状ではない。'
        : '立面形状は上下階の耐力壁線が概ね揃っており、不整形により構造計算上の特別な配慮を要する形状ではない。',
      setback: '立面形状は下屋・セットバックを有するが、上下階の耐力壁線は概ね揃っており、構造計算上の特別な配慮を要する不整形ではない。',
      irregular: '立面形状は急勾配の母屋下がり・吹抜け・スキップフロア等を有するため、耐力壁の剛性・納まりおよび荷重伝達経路に配慮して検討を行う。',
    };
    let elevSentence = elevTextMap[s.elevShape] || elevTextMap.regular;
    if (s.elevNote) elevSentence += `（${s.elevNote}）`;

    // 使用耐力壁文（告示面材4種の重複選択および大臣認定耐力壁の複数種記載に対応）
    const walls = [];
    if (s.wallBrace) walls.push('筋かい耐力壁');
    const kokujiBoards = [];
    if (s.wallPlywood) kokujiBoards.push('構造用合板');
    if (s.wallParticle) kokujiBoards.push('構造用パーティクルボード');
    if (s.wallMdf) kokujiBoards.push('構造用MDF');
    if (s.wallOsb) kokujiBoards.push('構造用パネル（OSB）');
    if (kokujiBoards.length > 0) {
      walls.push(`${kokujiBoards.join('・')}張り耐力壁（告示耐力壁）`);
    }
    if (s.wallCert) {
      walls.push(s.wallCertName ? `大臣認定面材耐力壁（${s.wallCertName}）` : '大臣認定面材耐力壁');
    }
    const wallMainStr = walls.length > 0 ? walls.join('、') : '筋かい耐力壁および構造用合板張り耐力壁';
    let wallSentence = `鉛直構面は、X方向・Y方向ともに${wallMainStr}で構成する。`;
    if (s.wallCert) {
      wallSentence += 'なお、大臣認定耐力壁は各認定条件および施工仕様を遵守する。';
    }
    if (s.wallQuasi) {
      wallSentence += `また、${s.wallQuasiName || 'せっこうボード'}等を準耐力壁として適切に評価・算入する。`;
    }
    if (s.wallDamper) {
      wallSentence += `あわせて、${s.wallDamperName || '制振装置・高倍率耐力壁'}を併用し、各認定・評価条件に基づき仕様を遵守する。`;
    }

    // 水平構面文
    const floorText =
      s.floorSpec === 'rigid'
        ? '床組は横架材に構造用合板（厚さ24mm以上）を直接釘打ちする剛床構面'
        : '床組は根太床および隅角部の火打材を設けた構面';
    const roofText =
      s.roofSpec === 'rafter_plywood'
        ? '屋根・小屋組は構造用合板張り勾配屋根構面（転び止め設置）および火打構面'
        : '小屋組は隅角部に火打材を設けた小屋水平構面';
    let horizSentence = isHiraya
      ? `水平構面は、${roofText}で構成する。`
      : `水平構面は、${floorText}とし、${roofText}で構成する。`;
    if (s.horizDetailCalc) {
      const targetPart = s.horizDetailNote || '勾配屋根構面・床構面';
      horizSentence += `なお、${targetPart}については、詳細計算法（釘ピッチ増打ち等を考慮）により許容せん断耐力を算定し、別紙計算書を添付の上で検定に用いる。`;
    }

    // 軸組接合方法文
    let jointSentence = '';
    if (s.jointMethod === 'tecone') {
      const maker = s.metalMaker || '株式会社タツミ製「Tec-One P3（ピン接合プレカット金物工法）」';
      jointSentence =
        `軸組の主要な接合部（柱脚・柱頭、梁受部、梁相互継手等）には、${maker}を採用する。` +
        '接合部の耐力・剛性評価は公的試験評価書およびメーカー技術基準・許容耐力表に基づき、梁受接合部はピン接合としてモデル化し、スリット・ピン穴による断面欠損を考慮した有効断面にて部材検定を行う。';
    } else if (s.jointMethod === 'other_metal') {
      jointSentence =
        '軸組の主要な接合部にはプレカット金物工法を採用し、公的試験評価書およびメーカー技術資料に基づき耐力・断面欠損を評価する。';
    } else {
      jointSentence =
        '軸組の接合方法は、在来軸組工法によるほぞ・蟻掛け・鎌継ぎ等の継手・仕口を接合金物で補強する方式とし、耐力壁の柱頭・柱脚接合部は短期許容耐力時の応力を有効に伝達できる接合仕様とする。';
    }

    // 基礎・地盤・高基礎/深基礎文
    const isStripFound = s.foundationType === 'strip';
    const foundShortName = isStripFound ? '布基礎' : 'べた基礎';
    const foundTypeName = isStripFound ? '鉄筋コンクリート造の布基礎' : '鉄筋コンクリート造のべた基礎';
    const isSoilUnexecuted = s.soilSurveyStatus === 'unexecuted';
    const isGroundDetail = !isSoilUnexecuted && s.groundDetailMode === 'detail';
    const surveyMap = {
      sws: 'スクリューウエイト貫入試験（SWS試験）',
      sws_sds: 'スクリューウエイト貫入試験（SWS試験）およびSDS試験',
      boring: '標準貫入試験（ボーリング調査）',
      surface_wave: '表面波探査法（レイリー波速度測定）',
    };
    const improveNameMap = {
      none: '',
      column: '湿式柱状改良工法',
      surface: '表層改良工法',
      pile: '鋼管杭工法',
    };
    const softStatus = isSoilUnexecuted ? 'none' : (s.softGroundStatus || 'none');
    const improveTool = improveNameMap[s.groundImprove] || '湿式柱状改良工法';
    let improveSentence = `直接基礎（${foundShortName}）として計画する。`;
    if (isSoilUnexecuted) {
      improveSentence = '（着工前の地盤調査結果により直接基礎または地盤補強の要否を確定する。）';
    } else if (softStatus === 'improve') {
      improveSentence = `${improveTool}による地盤補強を実施した上で基礎を支持する。`;
    } else if (softStatus === 'consolidation') {
      improveSentence = `圧密沈下等の検討により安全性を確認した上で直接基礎（${foundShortName}）として計画する。`;
    }
    const highFoundMap = {
      none: '敷地は平坦であり、高基礎・深基礎・擁壁および地下室はない。',
      high: `敷地高低差等に対応するため一部を高基礎とする${s.highFoundNote ? `（${s.highFoundNote}）` : ''}。`,
      deep: `敷地高低差・根入れ確保のため一部を深基礎とする${s.highFoundNote ? `（${s.highFoundNote}）` : ''}。`,
      retaining: `片土圧を受ける基礎梁（高基礎・深基礎）を有する${s.highFoundNote ? `（${s.highFoundNote}）` : ''}ため、土圧による面外曲げ・ねじり・滑動について別途安全性を確認する。`,
    };
    const soilTypeLabel = `第${s.soilType}種地盤`;
    const bearingCap = s.bearingCap || '30.0';

    // 地震力 Co・Z・Zs
    const isGrade2Or3 = s.quakeGrade === '2' || s.quakeGrade === '3';
    const soilSourcePrefix = isSoilUnexecuted
      ? `地盤種別は${soilTypeLabel}と仮定し（着工前の地盤調査結果により確認）、`
      : `地盤調査報告書より${soilTypeLabel}と判定し、`;
    let seismicHeading = '(2) 地盤種別および設計用地震力の算定方針';
    let seismicBody = '';
    if (s.quakeGrade === '2') {
      seismicHeading = '(2) 地盤種別および設計用地震力の算定方針（耐震等級2）';
      seismicBody =
        `${soilSourcePrefix}設計用地震力（層せん断力係数 Ci）は、建築基準法施行令第88条第2項および昭和55年建設省告示第1793号に規定する略算式により一次固有周期 T、振動特性係数 Rt、地震層せん断力係数の高さ方向分布係数 Ai を求め、` +
        `住宅の品質確保の促進等に関する法律に基づく評価方法基準（耐震等級2：1.25倍）を適用し、標準せん断力係数 Co = 0.2 * 1.25 = 0.250 として算定する。`;
    } else if (s.quakeGrade === '3') {
      seismicHeading = '(2) 地盤種別および設計用地震力の算定方針（耐震等級3）';
      seismicBody =
        `${soilSourcePrefix}設計用地震力（層せん断力係数 Ci）は、建築基準法施行令第88条第2項および昭和55年建設省告示第1793号に規定する略算式により一次固有周期 T、振動特性係数 Rt、地震層せん断力係数の高さ方向分布係数 Ai を求め、` +
        `住宅の品質確保の促進等に関する法律に基づく評価方法基準（耐震等級3：1.50倍）を適用し、標準せん断力係数 Co = 0.2 * 1.50 = 0.300 として算定する。`;
    } else {
      seismicBody =
        `${soilSourcePrefix}設計用地震力（層せん断力係数 Ci）は、建築基準法施行令第88条第2項および昭和55年建設省告示第1793号に規定する略算式により一次固有周期 T、振動特性係数 Rt、地震層せん断力係数の高さ方向分布係数 Ai を求め、` +
        `標準せん断力係数 Co = 0.2 として算定する。`;
    }
    if (s.zoneZ && s.zoneZ !== '1.0') {
      seismicBody += `なお、地震地域係数 Z = ${s.zoneZ} を適用する。`;
    }
    if (s.shizuokaZs) {
      seismicBody +=
        '\n　　また、静岡県における地震対策基準（静岡県建築基準条例・ガイドライン等）に基づき、地震地域係数の割増し（Zs = 1.2）を適用して設計用地震力を算定する。';
    }
    if (s.snowArea === 'heavy') {
      seismicBody +=
        '\n　　なお、多雪区域に該当するため、長期積雪時および短期積雪・地震／風圧組合せ時の積雪荷重を適切に考慮する。';
    }

    // 層間変形角・偏心率・剛性率
    const driftStr = `層間変形角は 1/${s.driftLimit} 以下`;
    const eccStr = `偏心率は ${s.eccLimit} 以下`;
    const rigStr = isHiraya ? '' : '、剛性率は 0.60 以上';

    // 柱頭柱脚引張算定法
    const pulloutStr =
      s.pulloutMethod === 'detail'
        ? '柱頭・柱脚接合部の必要引張耐力は、詳細計算法（許容応力度設計）により算定し、使用する接合金物の短期許容引張耐力以下であることを確認する（検定比 1.0以下）。'
        : '柱頭・柱脚接合部の必要引張耐力は、N値計算法に準拠した算定法（標準計算法）により算定し、使用する接合金物の短期許容引張耐力以下であることを確認する（検定比 1.0以下）。';

    // 別紙計算書リスト
    const besshiList = [];
    if (s.planSkewWall) {
      besshiList.push(
        `平面斜め壁部の別紙個別検討：一貫構造計算プログラムで直接評価できない斜め壁部および関連部材について、別紙計算書にて①斜め壁換算壁倍率の算定、②一貫計算でNGとなる部分の水平構面（地震力・風圧力）の検定、③斜め壁に接する柱の柱頭・柱脚引張耐力の検定、④アンカーボルトと土台の検定、⑤${isStripFound ? '布基礎フーチング' : 'べた基礎スラブ'}の検定、⑥基礎梁負担面積・負担幅図の作成ならびに基礎梁の断面・配筋の検定を行い、構造安全性を確認する。`
      );
    }
    if (s.besshiMerikomi) {
      besshiList.push('柱のめり込み補強検討：一貫構造計算（柱の設計）にてめり込み応力度が許容値を超える柱脚・柱頭部について、土台プレートⅡ等の高耐力座金設置や受材補強等により別紙計算書にて検定比1.0以下を確認する。');
    }
    if (s.besshiWindBeam) {
      besshiList.push('耐風梁の検定：吹抜け・高天井等で中間階床の水平支持を受けない独立柱・間柱およびそれを受ける耐風梁について、面外風圧力による曲げ・せん断・たわみの安全性を別紙計算書にて検証する。');
    }
    if (s.besshiJintsuko) {
      besshiList.push('基礎人通口（立上り開口部）の補強検討：基礎立ち上がり開口部の欠損に対し、開口下部の有効躯体断面およびスラブ内補強筋による長期・短期応力（曲げ・せん断）の安全性を別紙計算書にて検証する。');
    }
    if (s.besshiIrregSlab && !isStripFound) {
      besshiList.push('不整形スラブの検定：矩形以外の多角形・不整形なべた基礎耐圧盤スラブについて、別紙計算書にて曲げモーメントおよび配筋の安全性を検証する。');
    }
    if (s.besshiCornerFound) {
      besshiList.push('基礎隅部の検定：入隅・出隅等の局部応力が集中する基礎隅部について、別紙計算書にて断面および配筋の安全性を検証する。');
    }
    if (s.besshiCantilever) {
      besshiList.push('片持ち基礎梁・片土圧基礎梁の検定：ポーチ部等の片持ち基礎梁や片土圧を受ける基礎梁について、別紙計算書にて長期・短期応力およびねじり・滑動の安全性を検証する。');
    }
    if (s.besshiOhbiki) {
      besshiList.push('大引の検定：1階床組の大引について、長期曲げ・せん断およびクリープ考慮たわみの安全性を別紙計算書にて検証する。');
    }
    if (s.horizDetailCalc) {
      besshiList.push(`水平構面の詳細計算：${s.horizDetailNote || '勾配屋根構面・床構面'}の許容せん断耐力算定書を別紙添付する。`);
    }
    if (s.besshiOther) {
      besshiList.push(s.besshiOther);
    }

    // ==================== テキスト組み立て ====================
    const out = [];

    out.push('【構造上の特徴】');
    out.push(`1. 本建築物は、高さ16m以下の${isMixedRc ? '混構造（1階RC造・上部木造軸組工法）' : '木造軸組工法'}による${storyText}の${usageText}である。`);
    out.push(`2. ${planSentence}`);
    out.push(`3. ${elevSentence}`);
    out.push(`4. ${jointSentence}`);
    out.push(`5. ${wallSentence}`);
    out.push(`6. ${horizSentence}`);
    out.push(`7. 基礎は${foundTypeName}とし、設計地耐力は長期 ${bearingCap} kN/㎡ とする。${improveSentence}`);
    out.push(`8. ${highFoundMap[s.highFound] || highFoundMap.none}`);
    out.push('');

    out.push('【構造設計方針】');
    out.push('1. 適用する構造計算ルートおよび令第46条の省略について');
    out.push(
      isMixedRc
        ? '　(1) 1階RC造部分は建築基準法施行令第73条〜第79条および令第82条各号に定める許容応力度計算、2〜3階木造部分は令第82条各号および令第82条の4に定める許容応力度計算（ルート1）により、X方向・Y方向ともに構造安全性を確認する。'
        : '　(1) X方向・Y方向ともに、建築基準法施行令第82条各号および令第82条の4に定める許容応力度計算（ルート1）により構造安全性を確認する。'
    );
    out.push('　(2) 建築基準法施行令第46条第2項および昭和62年建設省告示第1899号（改正後）に基づき、許容応力度計算（ならびに層間変形角・偏心率・剛性率の確認）により構造耐力上の安全性を直接検証するため、令第46条第4項に規定する壁量計算（存在壁量・必要壁量の比較）および四分割法等の仕様規定の検討は省略する。');
    out.push(`　(3) 構造計算および各部の検定手法は、${graybookTitle}に準拠する。`);
    if (irrRes && irrRes.ready) {
      out.push(`　(4) 平面不整形（突出・くびれ）の検定：${irrRes.text}`);
    }
    out.push('');

    out.push('2. 地盤および外力（地震力・風圧力・積雪荷重）の算定');
    if (isSoilUnexecuted) {
      const unexecSoilLabel = s.unexecutedSoilKind === 'clay' ? '粘性土地盤（20 kN/㎡）' : '砂質地盤（50 kN/㎡）';
      out.push(
        `　(1) 地盤は、現時点で地盤調査未実施のため建築基準法施行令第93条ただし書きの表に基づき暫定的に${unexecSoilLabel}とするも、着工までに地盤調査を実施し、平成13年国土交通省告示第1113号に規定する告示式により地盤の許容応力度を算定する。基礎地盤説明書（地盤調査報告書等）を着工までに審査機関へ提出する。`
      );
    } else {
      out.push(`　(1) 地盤は、${surveyMap[s.soilSurvey] || surveyMap.sws}による地盤調査結果に基づき、平成13年国土交通省告示第1113号に規定する告示式等により地盤の許容応力度を算定する。`);
    }
    out.push(`　${seismicHeading}`);
    out.push(`　　${seismicBody}`);
    out.push('　(3) 風圧力は、建築基準法施行令第87条および平成12年建設省告示第1454号に基づき、建設地の基準風速 Vo および地表面粗度区分から速度圧 q および各部風圧力を算定する。');
    out.push('');

    let nextSecNo = 3;
    if (isGroundDetail) {
      out.push(`${nextSecNo}. 地盤調査および軟弱地盤の判定と対応`);
      if (s.soilSurvey === 'surface_wave') {
        out.push('　(1) 事前調査および地盤調査方法');
        out.push('　　地形図・土地条件図・地盤図等による地形・地層概況の把握および現地踏査を行った上で、敷地において表面波探査法（地盤調査機によるレイリー波速度測定：平成13年国土交通省告示第1113号第一第六号に該当する物理探査）を実施し、地盤の支持力特性および成層状態を確認している。');
        out.push('　(2) 地盤の許容応力度 qa の算定');
        out.push('　　表面波探査法による探査結果（レイリー波速度 Vr および地盤密度等から求められるせん断剛性・支持力算定式）に基づき、平成13年国土交通省告示第1113号第二の規定（および技術評価を取得した支持力算定手法）により地盤の長期許容応力度（および短期許容応力度）を算定し、設計に適用する。');
        out.push('　(3) 軟弱地盤の判定と対応');
        if (softStatus === 'improve') {
          out.push(`　　表面波探査法による測定結果より、基礎底面下5m以内にレイリー波速度の低い軟弱層が確認されたため軟弱地盤と判定し、地盤改良工事（${improveTool}）を実施して所要の支持力を確保し、建物に有害な損傷・変形・不同沈下が生じないことを別途地盤補強検討書にて確認する。`);
        } else if (softStatus === 'consolidation') {
          out.push(`　　表面波探査法による測定結果より、基礎底面下5m以内にレイリー波速度の低い軟弱層が確認されたため、圧密沈下量および即時沈下量の検討を行い、建物に有害な損傷・変形・不同沈下が生じないことを確認した上で直接基礎（${foundShortName}）を採用する。`);
        } else {
          out.push(`　　表面波探査法による測定結果より、基礎底面下5m以内に著しくレイリー波速度の低い軟弱層（自沈層に相当する低速度層）は認められず、支持力および沈下に関して問題がないことを確認したため、直接基礎（${foundShortName}）を採用する。`);
        }
      } else if (s.soilSurvey === 'boring') {
        out.push('　(1) 事前調査および地盤調査方法');
        out.push('　　地形図・土地条件図・地盤図等による地形・地層概況の把握および現地踏査を行った上で、敷地において標準貫入試験（ボーリング調査：平成13年国土交通省告示第1113号第一第一号・第二号）を実施している。');
        out.push('　(2) 地盤の許容応力度 qa の算定');
        out.push('　　標準貫入試験結果に基づき、平成13年国土交通省告示第1113号第二の表の（一）項に規定する算定式により地盤の長期許容応力度 qa を算定し、設計に適用する。');
        out.push('　(3) 軟弱地盤の判定と対応');
        if (softStatus === 'improve') {
          out.push(`　　標準貫入試験結果より軟弱層が確認されたため軟弱地盤と判定し、地盤改良工事（${improveTool}）を実施して所要の支持力を確保し、建物に有害な損傷・変形・不同沈下が生じないことを別途地盤補強検討書にて確認する。`);
        } else if (softStatus === 'consolidation') {
          out.push(`　　標準貫入試験結果より軟弱層が確認されたため、圧密沈下等の検討を行い、建物に有害な損傷・変形・不同沈下が生じないことを確認した上で直接基礎（${foundShortName}）を採用する。`);
        } else {
          out.push(`　　標準貫入試験結果より、基礎底面下に著しい軟弱層は認められず、支持力および沈下に関して問題がないことを確認したため、直接基礎（${foundShortName}）を採用する。`);
        }
      } else {
        const swsLabel = surveyMap[s.soilSurvey] || surveyMap.sws;
        out.push('　(1) 事前調査および地盤調査方法');
        out.push(`　　地形図・土地条件図・地盤図等による地形・地層概況の把握、および現地踏査（敷地の造成形態、周辺の道路・崖・擁壁・河川や周辺家屋の不具合状況等の把握）を行った上で、敷地において${swsLabel}を実施している（グレー本 2.6.1(1)および(2)）。`);
        out.push('　(2) 地盤の許容応力度 qa の算定');
        out.push(`　　${swsLabel}の結果に基づき、平成13年国土交通省告示第1113号第一第三号および第二の表の（三）項に規定する算定式により地盤の長期許容応力度 qa を算定し、設計に適用する（グレー本 2.6.1(3)）。`);
        out.push('　(3) 軟弱地盤の判定と対応');
        if (softStatus === 'improve') {
          out.push(`　　SWS試験において、基礎底面から2m以内に1kN以下で自沈する層（または2m〜5m以内に500N以下で自沈する層）が確認されたため軟弱地盤と判定し、地盤改良工事（${improveTool}）を実施して所要の支持力を確保し、建物に有害な損傷・変形・不同沈下が生じないことを別途地盤補強検討書にて確認する（グレー本 2.6.1(4)）。`);
        } else if (softStatus === 'consolidation') {
          out.push(`　　SWS試験において、基礎底面から2m以内に1kN以下で自沈する層、あるいは2m〜5m以内に500N以下で自沈する層が確認されたため、圧密沈下等の検討を行い、建物に有害な損傷・変形・不同沈下が生じないことを確認した上で直接基礎（${foundShortName}）を採用する（グレー本 2.6.1(4)）。`);
        } else {
          out.push(`　　SWS試験において、基礎底面から2m以内に1kN以下で自沈する層が無く、かつ2m〜5m以内に500N以下で自沈する層が無いため、軟弱地盤に該当しないことを判定し、直接基礎（${foundShortName}）を採用する（グレー本 2.6.1(4)）。`);
        }
      }
      out.push('');
      nextSecNo++;
    }

    const foundMemberClause = isStripFound
      ? '布基礎フーチング（底盤）および基礎立ち上がり（基礎梁）に生じる長期・短期の曲げモーメント・せん断力に対する断面・配筋検定を行う。'
      : 'スラブ（べた基礎）および基礎梁に生じる長期・短期の曲げモーメント・せん断力に対する断面・配筋検定を行う。';

    if (isDetailed) {
      out.push(`${nextSecNo}. 各部構造計算および部材検定の具体的方法`);
      out.push('　(1) 鉛直構面および水平構面の検定');
      out.push(`　　・鉛直構面は、各階・各方向（X・Y、正負加力）の地震力および風圧力に対し、剛性比例配分およびねじれ補正係数（Ce、Cw）を考慮した負担水平力が各通りの許容せん断耐力以下であることを確認する（検定比 1.0以下）。また、${driftStr}、${eccStr}${rigStr}であることを確認する。`);
      if (!isHiraya) {
        out.push('　　・梁上に載る耐力壁については、下部横架材の曲げたわみ（断面欠損低減後の有効断面二次モーメント Ie を考慮）に応じた有効せん断剛性および梁上低減係数を算定し反映する。');
      }
      out.push('　　・床組・小屋組の水平構面は検討を省略せず、連続梁モデルによる地震時・風圧時の許容せん断耐力検定、および水平構面外周部の横架材接合部の引張耐力検定を行う。');
      out.push('　(2) 柱の設計（座屈・風圧面外曲げ・めり込み）');
      out.push('　　・すべての柱について、有効細長比に応じた座屈基準強度 Fk を算定し、長期常時・短期積雪時および短期水平力作用時の圧縮座屈検定を行う。');
      out.push('　　・外周部の柱のうち検定方向に耐力壁が連続しない柱については、短期風圧時の面外曲げモーメントと長期軸力の組合せ応力検定を行う。');
      out.push('　　・通し柱を除く柱脚・柱頭部について、ほぞ欠損を控除した有効断面積により土台および横架材へのめり込み検定を行う。');
      out.push('　(3) 横架材（梁・桁）および二次部材の設計');
      out.push('　　・すべての梁・桁は単純梁モデルとし、長期常時・短期積雪時の曲げ・せん断および変形増大係数（長期2.0）を考慮したたわみ検定を行う。なお、算定断面は最小断面であり、施工上・振動等の配慮によりこれを下回らない範囲で断面寸法を調整する場合がある。');
      if (s.beamDeficit300) {
        out.push('　　・梁成300mm未満の横架材は標準的な一律断面欠損率を見込み、梁成300mm以上の横架材についてはプレカット加工および設備貫通孔等の実情に応じた個別の断面欠損率（Z・I低減率）を算出し実断面性能として反映させる。');
      }
      out.push('　　・垂木・母屋・棟木・根太等の二次部材について、長期・短期積雪時および軒先垂木の短期風圧時（吹き上げ・接合部引抜き）の検定を行う。');
      out.push('　(4) 接合部および基礎・地盤の設計');
      out.push(`　　・${pulloutStr}`);
      out.push(`　　・基礎の検討は、長期接地圧に対する地盤の許容応力度検定、必要に応じた転倒モーメントによる短期接地圧検定、ならびに${foundMemberClause}`);
      if (s.omitSillBending) {
        out.push(`　　・土台の曲げおよびアンカーボルトの引張耐力については、${graybookTitle}に規定される省略適用条件をすべて満たすことを確認した上で詳細計算を省略し、アンカーボルトのせん断耐力検定を行う。`);
      } else {
        out.push('　　・アンカーボルトのせん断耐力・引張耐力および土台の曲げ耐力について所要の検定を行う。');
      }
      if (isMixedRc) {
        out.push('　(5) 1階RC造部分および混構造接合部の設計');
        out.push('　　・1階RC造部分（柱・梁・耐力壁・スラブ）は「鉄筋コンクリート構造計算規準・同解説」に基づき長期・短期の曲げ・せん断・付着割裂検定を行い、上部木造との接合部（アンカーボルト定着・引抜き）は短期応力を安全に伝達できる仕様とする。');
      }
    } else {
      // 標準版（簡潔版）
      out.push(`${nextSecNo}. 部材および基礎の断面検定`);
      out.push(`　(1) 鉛直構面は剛性比例配分およびねじれ補正係数を考慮して地震力・風圧力に対する許容せん断耐力検定を行い、${driftStr}、${eccStr}${rigStr}を確認する。`);
      out.push('　(2) 水平構面は地震時・風圧時のせん断耐力検定および外周部横架材接合部の引張耐力検定を行う。');
      out.push('　(3) 柱は座屈・外周面外風圧曲げ・めり込み検定を行い、横架材・二次部材は単純梁モデルによる曲げ・せん断・たわみ検定を行う。');
      out.push(`　(4) ${pulloutStr}`);
      out.push(`　(5) 基礎は地盤の許容応力度検定、${foundMemberClause}`);
      if (s.omitSillBending) {
        out.push('　(6) 土台の曲げおよびアンカーボルトの引張検討はグレー本に定める省略条件を満足することを確認し省略する（アンカーボルトせん断検定は実施）。');
      }
      if (isMixedRc) {
        out.push('　(7) 1階RC造部分はRC規準に基づき許容応力度検定を行い、上部木造との接合部は短期応力を安全に伝達する。');
      }
    }
    nextSecNo++;
    out.push('');

    if (besshiList.length > 0) {
      out.push(`${nextSecNo}. 別紙計算書（個別検討）による検定項目`);
      besshiList.forEach((item, idx) => {
        out.push(`　(${idx + 1}) ${item}`);
      });
      out.push('');
    }

    out.push('【準拠法令・基準および参考文献（設計基準・技術解説書）】');
    out.push('1. 建築基準法（法第20条）・同法施行令（第3章 第1節〜第3節、第8節：令第82条各号・令第82条の4・令第82条の6ほか）および関係告示（令和7年4月施行 改正版）');
    out.push(`2. ${graybookTitle}`);
    out.push('3. 「2025年版 建築物の構造関係技術基準解説書」（国土交通省住宅局建築指導課 ほか監修）');
    out.push('4. 「木質構造設計規準・同解説」（一般社団法人 日本建築学会）');
    out.push('5. 「鉄筋コンクリート構造計算規準・同解説」（一般社団法人 日本建築学会）');
    out.push('6. 「小規模建築物基礎設計指針」（一般社団法人 日本建築学会）');
    let refNo = 7;
    if (isGrade2Or3) {
      out.push(`${refNo++}. 「日本住宅性能表示基準・評価方法基準技術解説（新築住宅）」（国土交通省住宅局住宅生産課 ほか監修）`);
    }
    if (s.jointMethod === 'tecone') {
      out.push(`${refNo++}. 「Tec-One P3 工法 技術資料／設計マニュアル・許容耐力表」（株式会社タツミ）および第三者性能評価書`);
    }
    out.push('');
    out.push('【構造計算ルート】');
    out.push('■ 令第82条各号及び令第82条の4に定める構造計算（ルート1）');
    out.push('□ 許容応力度等計算（ルート2）');
    out.push('□ 保有水平耐力計算（ルート3）');

    return out.join('\n');
  }

  function renderPolicyText() {
    const state = collectFormState();
    const text = buildPolicyPlainText(state);
    const ta = $('policyOutputTextarea');
    if (ta) {
      ta.value = text;
    }
    const meta = $('policyOutputMeta');
    if (meta) {
      const lines = text.split('\n').length;
      meta.textContent = `${text.length} 文字 ／ ${lines} 行（プレーンテキスト）`;
    }
  }

  document.addEventListener('DOMContentLoaded', initPolicyTool);
})();
