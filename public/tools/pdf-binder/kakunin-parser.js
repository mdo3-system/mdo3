/**
 * kakunin-parser.js
 * 確認申請書PDF（第一面〜第五面 / 確認済証）から建築物・申請者・設計者・監理者・施工者データを抽出し、
 * 4つのタブ（計算書PDF製本・設計方針・構造安全証明書・東京都施工結果報告書）へ一括連携する共通パーサー
 */
window.KakuninParser = (function () {
  'use strict';

  const SHARED_STORAGE_KEY = 'mdo3_shared_kakunin_data_v1';

  function toHalfWidth(str) {
    if (!str) return '';
    return String(str)
      .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
      .replace(/[．]/g, '.')
      .replace(/[－−―ー]/g, '-')
      .replace(/[（]/g, '(')
      .replace(/[）]/g, ')')
      .replace(/[：]/g, ':');
  }

  function splitTel(telStr) {
    if (!telStr) return ['', '', ''];
    const hw = toHalfWidth(telStr);
    // 03(1234)5678 / (03)1234-5678 / 03 - 1234 - 5678 などの形式に対応
    const mParen = hw.match(/(\d{2,5})\s*\(\s*(\d{1,4})\s*\)\s*(\d{3,4})/);
    if (mParen) return [mParen[1], mParen[2], mParen[3]];
    const mParenHead = hw.match(/\(\s*(\d{2,5})\s*\)\s*(\d{1,4})[\s-]*(\d{3,4})/);
    if (mParenHead) return [mParenHead[1], mParenHead[2], mParenHead[3]];

    const cleaned = hw.replace(/\s+/g, '').replace(/[^\d-]/g, '');
    const m = cleaned.match(/^(\d{2,5})-(\d{1,4})-(\d{3,4})$/);
    if (m) return [m[1], m[2], m[3]];
    const digits = cleaned.replace(/-/g, '');
    if (digits.length === 10) {
      if (digits.startsWith('03') || digits.startsWith('06')) {
        return [digits.slice(0, 2), digits.slice(2, 6), digits.slice(6)];
      }
      return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)];
    }
    if (digits.length === 11) {
      return [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7)];
    }
    return [cleaned, '', ''];
  }

  function cleanValue(val) {
    return (val || '').replace(/^[\s:：　]+|[\s　]+$/g, '').trim();
  }

  const NOISE_ONLY_RE = /^(?:フリガナ|ふりがな|郵便番号|〒|電話番号|電話|TEL|印|区分|\(区分\)|（区分）|申請部分|申請以外の部分|合計|m|ｍ|㎡|m2)$/i;

  function extractAfterLabel(lines, patterns, stopPattern) {
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].text;
      for (const pat of patterns) {
        const m = t.match(pat);
        if (m) {
          let val = m[1] ? cleanValue(m[1]) : '';
          if (val && !NOISE_ONLY_RE.test(val)) {
            return val;
          }
          // 同じ行に値がなければ次の1〜3行を確認（表・枠組みPDF対応）
          for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
            const nt = cleanValue(lines[j].text);
            if (!nt) continue;
            if (stopPattern && stopPattern.test(nt)) break;
            if (/^【?\s*\d{1,2}\s*[.．]/.test(nt)) break;
            if (!NOISE_ONLY_RE.test(nt)) {
              return nt;
            }
          }
        }
      }
    }
    return '';
  }

  function extractTelFromText(str) {
    if (!str) return '';
    const hw = toHalfWidth(str);
    const m = hw.match(/(?:\(?\s*\d{2,5}\s*\)?[\s-]*\d{1,4}[\s-]*\d{3,4}|\d{10,11})/);
    if (!m) return '';
    const digits = m[0].replace(/[^\d]/g, '');
    if (digits.length < 10 || digits.length > 11) return '';
    return m[0].replace(/\s+/g, '');
  }

  function extractBlockNumber(blockText, preferKeywords) {
    if (!blockText) return '';
    const hw = toHalfWidth(blockText);
    // %（建蔽率・容積率）や「第N面」「(区分)」等を除外して面積・高さ数値を抽出
    if (preferKeywords && preferKeywords.length > 0) {
      for (const kw of preferKeywords) {
        const re = new RegExp(kw + '[\\s\\S]{0,60}?(\\d{1,4}(?:,\\d{3})*(?:\\.\\d{1,3})?)(?!\\s*[%％])');
        const m = hw.match(re);
        if (m) {
          const numStr = m[1].replace(/,/g, '');
          if (parseFloat(numStr) > 0) return numStr;
        }
      }
    }
    // 数値候補（小数点付き優先）
    const matches = [...hw.matchAll(/(?<![\d.])(\d{1,4}(?:,\d{3})*\.\d{1,3})(?!\s*[%％])/g)];
    if (matches.length > 0) {
      for (const m of matches) {
        const val = m[1].replace(/,/g, '');
        if (parseFloat(val) > 0) return val;
      }
    }
    return '';
  }

  /**
   * 確認申請書PDFテキスト解析
   */
  async function parseKakuninPdf(uint8Array, onProgress) {
    if (!window.PdfBinderEngine) {
      throw new Error('PDF解析エンジンが読み込まれていません。');
    }
    if (onProgress) onProgress('確認申請書PDFを開いています...');
    const pdfJsDoc = await window.PdfBinderEngine.openPdfJs(uint8Array);

    try {
      const maxPages = Math.min(pdfJsDoc.numPages, 8);
      const pageLines = [];
      let fullText = '';

      for (let p = 1; p <= maxPages; p++) {
        if (onProgress) onProgress(`確認申請書を解析中 (${p}/${maxPages}頁)...`);
        const res = await window.PdfBinderEngine.extractPageLines(pdfJsDoc, p);
        pageLines.push(res.lines);
        fullText += '\n' + res.lines.map((l) => l.text).join('\n');
      }

      const allLines = pageLines.flat();
      const data = {
        sourceType: 'kakunin',
        loadedAt: new Date().toISOString(),
        projectName: '',
        address: '',
        usage: '',
        workType: '新築',
        structure: '木造',
        subStructure: '',
        storiesAbove: '',
        storiesBelow: '',
        buildingArea: '',
        totalArea: '',
        maxHeight: '',
        eavesHeight: '',
        clientLine1: '',
        clientLine2: '',
        ownerName: '',
        ownerAddr: '',
        ownerTel: '',
        agentName: '',
        agentOffice: '',
        agentTel: '',
        designerClass: '',
        designerPref: '',
        designerNum: '',
        designerName: '',
        designerAddr: '',
        officeClass: '',
        officePref: '',
        officeNum: '',
        officeName: '',
        officeAddr: '',
        officeTel: '',
        kanriCompany: '',
        kanriName: '',
        kanriClass: '',
        kanriPref: '',
        kanriNum: '',
        kanriOfficeClass: '',
        kanriOfficePref: '',
        kanriOfficeNum: '',
        kanriAddr: '',
        kanriTel: '',
        seikoCompany: '',
        seikoName: '',
        seikoAddr: '',
        seikoTel: '',
        seikoPermNum: '',
        kakuninKikan: '',
        kakuninEra: '',
        kakuninMonth: '',
        kakuninDay: '',
        kakuninNoCode: '',
        kakuninNoNum: '',
      };

      // 各面（第一面〜第四面）のページ特定（見出し文字列優先、なければページ番号フォールバック）
      const pageTexts = pageLines.map((ls) => ls.map((l) => l.text).join('\n'));
      const findFaceLines = (faceRegex, fallbackIdx) => {
        const idx = pageTexts.findIndex((txt) => faceRegex.test(txt));
        if (idx !== -1) return pageLines[idx];
        return pageLines[fallbackIdx] || [];
      };
      const face1Lines = findFaceLines(/第一面|（1面）|\(1面\)/, 0);
      const face2Lines = findFaceLines(/第二面|（2面）|\(2面\)/, 1);
      const face3Lines = findFaceLines(/第三面|（3面）|\(3面\)/, 2);
      const face4Lines = findFaceLines(/第四面|（4面）|\(4面\)/, 3);
      const face2Text = toHalfWidth(face2Lines.map((l) => l.text).join('\n'));
      const face3Text = toHalfWidth(face3Lines.map((l) => l.text).join('\n'));
      const face4Text = toHalfWidth(face4Lines.map((l) => l.text).join('\n'));

      // 1. 提出先（確認検査機関・建築主事）
      for (const ln of face1Lines) {
        const t = ln.text;
        if (/指定確認検査機関|確認検査|建築主事|殿$|様$/.test(t) && !/建築主|申請者|委任/.test(t)) {
          const mOrg = t.match(/([^\s　]+(?:確認検査|機構|センター|協会|株式会社|建築主事)[^\s　]*)/);
          if (mOrg && !data.clientLine1) {
            data.clientLine1 = mOrg[1].replace(/[殿様]$/, '').trim();
            data.kakuninKikan = data.clientLine1;
          }
          if (/代表|社長|主事/.test(t) && !data.clientLine2) {
            data.clientLine2 = t.trim();
          }
        }
      }

      // 2. 建築物の名称（2面9）
      const namePats = [
        /【?\s*[9９]\s*[.．]?\s*建築物の名称\s*】?[：:\s　]*(.*)/,
        /【?\s*(?:建築物の名称|工事名称|件名)\s*】?[：:\s　]*(.*)/,
      ];
      const nameStop = /【?\s*(?:10|１０)\s*[.．]|敷地の位置|建築物の所在地/;
      data.projectName = extractAfterLabel(face2Lines, namePats, nameStop)
        || extractAfterLabel(allLines, namePats, nameStop);
      if (data.projectName) {
        data.projectName = data.projectName.replace(/(?:【?\s*(?:10|１０)\s*[.．]|建築物の所在地).*$/, '').trim();
      }
      if (!data.projectName) {
        const mProj = (face2Text || fullText).match(/(（仮称）[^\n\r]{2,40})/);
        if (mProj) data.projectName = cleanValue(mProj[1]);
      }

      // 3. 建設場所・所在地（3面1：地名地番 / 住居表示）
      const addrPats = [
        /【?\s*[1１]\s*[.．]?\s*(?:地名地番|敷地の位置)\s*】?[：:\s　]*(.*)/,
        /【?\s*(?:[イロ]\s*[.．]?\s*)?地名地番\s*】?[：:\s　]*(.*)/,
        /【?\s*(?:敷地の位置|建築場所|建設場所)\s*】?[：:\s　]*(.*)/,
        /【?\s*(?:[イロ]\s*[.．]?\s*)?住居表示\s*】?[：:\s　]*(.*)/,
      ];
      const addrStop = /【?\s*[2２]\s*[.．]|都市計画区域|準都市計画区域|防火地域/;
      data.address = extractAfterLabel(face3Lines, addrPats, addrStop)
        || extractAfterLabel(allLines, addrPats, addrStop);
      if (data.address) {
        data.address = data.address.replace(/(?:【?\s*[ロ2２]\s*[.．]|住居表示|都市計画区域|防火地域).*$/, '').trim();
      }

      // 4. 主要用途（3面8）
      const usagePats = [
        /【?\s*[8８]\s*[.．]?\s*主要用途\s*】?[：:\s　]*(.*)/,
        /【?\s*(?:[イロ]\s*[.．]?\s*)?主要用途(?:の区分)?\s*】?[：:\s　]*(.*)/,
        /【?\s*建築物の用途\s*】?[：:\s　]*(.*)/,
      ];
      const usageStop = /【?\s*[9９]\s*[.．]|工事種別|建築面積/;
      data.usage = extractAfterLabel(face3Lines, usagePats, usageStop)
        || extractAfterLabel(allLines, usagePats, usageStop);
      if (data.usage) {
        data.usage = data.usage
          .replace(/^(?:[（\(]?区分[）\)]?\s*)+/, '')
          .replace(/^\d{4,5}[\s　]*/, '')
          .replace(/(?:【?\s*[9９]\s*[.．]|工事種別).*$/, '')
          .trim();
      }
      if (!data.usage && /一戸建ての住宅/.test(fullText)) {
        data.usage = '一戸建ての住宅';
      } else if (!data.usage && /共同住宅/.test(fullText)) {
        data.usage = '共同住宅';
      }

      // 5. 工事種別
      if (/【工事種別】[^\n]*増築|\b増築\b/.test(fullText) && !/新築/.test(fullText)) {
        data.workType = '増築';
      } else if (/【工事種別】[^\n]*改築/.test(fullText)) {
        data.workType = '改築';
      } else if (/新築/.test(fullText)) {
        data.workType = '新築';
      }

      // 6. 構造
      const structMatch = fullText.match(/(?:【構造】|構造[：:\s　]+)([^\n]{2,30})/);
      if (structMatch) {
        const sTxt = cleanValue(structMatch[1]);
        if (/木造/.test(sTxt)) data.structure = '木造';
        else if (/鉄骨造/.test(sTxt)) data.structure = '鉄骨造';
        else if (/鉄筋コンクリート/.test(sTxt)) data.structure = '鉄筋コンクリート造';
        const subM = sTxt.match(/一部\s*([^\s　、]+)/);
        if (subM) data.subStructure = subM[1].replace(/造$/, '');
      }

      // 7. 階数（地上・地下）
      const hwText = toHalfWidth(fullText);
      const mAbove = (face4Text || hwText).match(/地上\s*([0-9]+)\s*階/) || hwText.match(/地上\s*([0-9]+)\s*階/);
      if (mAbove) data.storiesAbove = mAbove[1];
      const mBelow = (face4Text || hwText).match(/地下\s*([0-9]+)\s*階/) || hwText.match(/地下\s*([0-9]+)\s*階/);
      if (mBelow && mBelow[1] !== '0') data.storiesBelow = mBelow[1];

      // 8. 建築面積（3面10）・延べ面積（3面11）
      const areaSource = face3Text || hwText;
      const mBuildBlock = areaSource.match(/(?:【?\s*10\s*\.?\s*建築面積|建築面積)([\s\S]{0,300}?)(?=【?\s*11\s*\.?\s*延べ面積|延べ面積|【?\s*12\s*\.|$)/);
      if (mBuildBlock) {
        data.buildingArea = extractBlockNumber(mBuildBlock[1], ['合計', '申請部分', '建築面積']);
      }
      if (!data.buildingArea) {
        const mBA = hwText.match(/建築面積[\s\S]{0,80}?(\d+\.\d{1,2})/);
        if (mBA) data.buildingArea = mBA[1];
      }

      const mTotalBlock = areaSource.match(/(?:【?\s*11\s*\.?\s*延べ面積|延べ面積)([\s\S]{0,350}?)(?=【?\s*12\s*\.|【?\s*13\s*\.|容積率|$)/);
      if (mTotalBlock) {
        data.totalArea = extractBlockNumber(mTotalBlock[1], ['合計', '申請部分', '延べ面積']);
      }
      if (!data.totalArea) {
        const mTA = hwText.match(/延べ面積[\s\S]{0,80}?(\d+\.\d{1,2})/);
        if (mTA) data.totalArea = mTA[1];
      }

      // 9. 高さ（4面9：最高の高さ・最高の軒の高さ）
      const heightSource = face4Text || hwText;
      const mHeightBlock = heightSource.match(/(?:【?\s*9\s*\.?\s*建築物の高さ等|最高の高さ)([\s\S]{0,300}?)(?=【?\s*10\s*\.|【?\s*11\s*\.|$)/);
      const hTarget = mHeightBlock ? mHeightBlock[0] : heightSource;
      const mMaxH = hTarget.match(/最高の高さ[\s\S]{0,60}?(\d+\.\d{1,3}|\d+\.?\d*)/);
      if (mMaxH && !mMaxH[1].endsWith('.')) data.maxHeight = mMaxH[1];
      const mEavesH = hTarget.match(/最高の軒の高さ[\s\S]{0,60}?(\d+\.\d{1,3}|\d+\.?\d*)/);
      if (mEavesH && !mEavesH[1].endsWith('.')) data.eavesHeight = mEavesH[1];

      // 10. 建築主・代理者・設計者・工事監理者・工事施工者ブロック解析（第一面中心）
      const p1Lines = face1Lines;
      let currentSection = '';
      for (let i = 0; i < p1Lines.length; i++) {
        const t = p1Lines[i].text;
        const nextLine = (i + 1 < p1Lines.length) ? p1Lines[i + 1].text : '';

        if (/【?\s*[1１]\s*[.．]?\s*建築主|【?\s*申請者/.test(t) && !/建築主事/.test(t)) currentSection = 'owner';
        else if (/【?\s*[2２]\s*[.．]?\s*代理者/.test(t)) currentSection = 'agent';
        else if (/【?\s*[3３]\s*[.．]?\s*設計者|代表となる設計者/.test(t)) currentSection = 'designer';
        else if (/【?\s*[4４]\s*[.．]?\s*工事監理者/.test(t)) currentSection = 'kanri';
        else if (/【?\s*[5５]\s*[.．]?\s*工事施工者/.test(t)) currentSection = 'seiko';
        else if (/^【?\s*建築主\s*】?$/.test(t)) currentSection = 'owner';
        else if (/^【?\s*代理者\s*】?$/.test(t)) currentSection = 'agent';
        else if (/^【?\s*設計者\s*】?$/.test(t)) currentSection = 'designer';
        else if (/^【?\s*工事監理者\s*】?$/.test(t)) currentSection = 'kanri';
        else if (/^【?\s*工事施工者\s*】?$/.test(t)) currentSection = 'seiko';

        // 氏名（【ロ. 氏名】や【氏名】、次行フォールバック対応）
        const mName = t.match(/(?:【?[^】\n]*?(?:氏名または名称|氏名又は名称|氏名)\s*】?)[：:\s　]*(.*)/);
        if (mName && !/フリガナ|ふりがな/.test(t)) {
          let nm = cleanValue(mName[1]).replace(/\s*印$/, '').replace(/(?:フリガナ|ふりがな).*$/, '').trim();
          if (!nm || NOISE_ONLY_RE.test(nm)) {
            const cand = cleanValue(nextLine).replace(/\s*印$/, '').trim();
            if (cand && !NOISE_ONLY_RE.test(cand) && !/^【/.test(cand)) nm = cand;
          }
          if (nm && !NOISE_ONLY_RE.test(nm)) {
            if (currentSection === 'owner' && !data.ownerName) data.ownerName = nm;
            if (currentSection === 'agent' && !data.agentName) data.agentName = nm;
            if (currentSection === 'designer' && !data.designerName) data.designerName = nm;
            if (currentSection === 'kanri' && !data.kanriName) data.kanriName = nm;
            if (currentSection === 'seiko' && !data.seikoName) data.seikoName = nm;
          }
        }

        // 住所・所在地（【ニ. 住所】【ホ. 所在地】、次行フォールバック対応）
        const mAddr = t.match(/(?:【?[^】\n]*?(?:住所|所在地)\s*】?)[：:\s　]*(.*)/);
        if (mAddr) {
          let ad = cleanValue(mAddr[1]).replace(/^〒?\d{3}-?\d{4}\s*/, '').replace(/(?:電話|TEL).*$/i, '').trim();
          if (!ad || NOISE_ONLY_RE.test(ad)) {
            const cand = cleanValue(nextLine).replace(/^〒?\d{3}-?\d{4}\s*/, '').replace(/(?:電話|TEL).*$/i, '').trim();
            if (cand && !NOISE_ONLY_RE.test(cand) && !/^【/.test(cand)) ad = cand;
          }
          if (ad && !NOISE_ONLY_RE.test(ad)) {
            if (currentSection === 'owner' && !data.ownerAddr) data.ownerAddr = ad;
            if (currentSection === 'designer') {
              if (!data.officeAddr) data.officeAddr = ad;
              if (!data.designerAddr) data.designerAddr = ad;
            }
            if (currentSection === 'kanri' && !data.kanriAddr) data.kanriAddr = ad;
            if (currentSection === 'seiko' && !data.seikoAddr) data.seikoAddr = ad;
          }
        }

        // 電話番号（【ホ. 電話番号】【ヘ. 電話番号】、カッコ形式・次行フォールバック対応）
        const hasTelLabel = /(?:電話番号|電話|TEL)/i.test(t);
        const telVal = extractTelFromText(t) || (hasTelLabel ? extractTelFromText(nextLine) : '');
        if (telVal && (hasTelLabel || /^\s*(?:\(?\d{2,5}\)?[\s\-ー－()（）]*\d{1,4}[\s\-ー－()（）]*\d{3,4})\s*$/.test(toHalfWidth(t)))) {
          if (currentSection === 'owner' && !data.ownerTel) data.ownerTel = telVal;
          if (currentSection === 'agent' && !data.agentTel) data.agentTel = telVal;
          if (currentSection === 'designer' && !data.officeTel) data.officeTel = telVal;
          if (currentSection === 'kanri' && !data.kanriTel) data.kanriTel = telVal;
          if (currentSection === 'seiko' && !data.seikoTel) data.seikoTel = telVal;
        }

        // 建築士資格・登録番号（例: （一級）建築士（大臣）登録第123456号 / 一級建築士 国土交通大臣登録 第123456号）
        const hwLine = toHalfWidth(t);
        const mArch = hwLine.match(/[（\(]?(一級|二級|木造)[）\)]?\s*建築士\s*(?:[\(（]\s*([^\s\)）]+)\s*[\)）])?\s*(?:(国土交通大臣|大臣)|([^\s知]+)知事)?\s*登録\s*第?\s*(\d+)\s*号/);
        if (mArch) {
          const cls = mArch[1];
          const pref = mArch[3] ? '大臣' : (mArch[2] || mArch[4] || (hwLine.includes('大臣') ? '大臣' : ''));
          const num = mArch[5];
          if (currentSection === 'designer' || !currentSection) {
            if (!data.designerClass) data.designerClass = cls;
            if (!data.designerPref) data.designerPref = pref;
            if (!data.designerNum) data.designerNum = num;
          }
          if (currentSection === 'kanri') {
            if (!data.kanriClass) data.kanriClass = cls;
            if (!data.kanriPref) data.kanriPref = pref;
            if (!data.kanriNum) data.kanriNum = num;
          }
        }

        // 建築士事務所登録・名称（例: （一級）建築士事務所（東京都）知事登録第12345号）
        const mOff = hwLine.match(/[（\(]?(一級|二級|木造)[）\)]?\s*建築士事務所\s*(?:[\(（]\s*([^\s\)）]+)\s*[\)）])?\s*(?:([^\s知]+)知事)?\s*登録\s*第?\s*(\d+)\s*号/);
        if (mOff) {
          const oCls = mOff[1];
          const oPref = mOff[2] || mOff[3] || '';
          const oNum = mOff[4];
          if (currentSection === 'designer' || !currentSection) {
            data.officeClass = oCls;
            if (oPref) data.officePref = oPref;
            data.officeNum = oNum;
          }
          if (currentSection === 'kanri') {
            data.kanriOfficeClass = oCls;
            if (oPref) data.kanriOfficePref = oPref;
            data.kanriOfficeNum = oNum;
          }
        }

        const mComp = t.match(/(?:【?[^】\n]*?(?:建築士事務所名|事務所名|営業所名|商号|会社名)\s*】?)[：:\s　]*(.*)/);
        if (mComp) {
          let cp = cleanValue(mComp[1]).replace(/(?:フリガナ|ふりがな).*$/, '').trim();
          if (!cp || NOISE_ONLY_RE.test(cp)) {
            const cand = cleanValue(nextLine).trim();
            if (cand && !NOISE_ONLY_RE.test(cand) && !/^【/.test(cand)) cp = cand;
          }
          if (cp && !NOISE_ONLY_RE.test(cp)) {
            if (currentSection === 'agent' && !data.agentOffice) data.agentOffice = cp;
            if (currentSection === 'designer' && !data.officeName) data.officeName = cp;
            if (currentSection === 'kanri' && !data.kanriCompany) data.kanriCompany = cp;
            if (currentSection === 'seiko' && !data.seikoCompany) data.seikoCompany = cp;
          }
        }
      }

      // 工事監理者が「設計者と同じ」等の場合、未入力項目を設計者から補完
      if (data.kanriName && /設計者と同じ|設計者に同じ|同上/.test(data.kanriName)) {
        data.kanriName = data.designerName;
      }
      if (!data.kanriName && /工事監理者[\s\S]{0,60}(?:設計者と同じ|設計者に同じ)/.test(fullText)) {
        data.kanriName = data.designerName;
        data.kanriCompany = data.kanriCompany || data.officeName;
        data.kanriAddr = data.kanriAddr || data.officeAddr;
        data.kanriTel = data.kanriTel || data.officeTel;
        data.kanriClass = data.kanriClass || data.designerClass;
        data.kanriPref = data.kanriPref || data.designerPref;
        data.kanriNum = data.kanriNum || data.designerNum;
        data.kanriOfficeClass = data.kanriOfficeClass || data.officeClass;
        data.kanriOfficePref = data.kanriOfficePref || data.officePref;
        data.kanriOfficeNum = data.kanriOfficeNum || data.officeNum;
      }

      // 確認番号（確認済証が含まれている場合）
      const mKakuninNo = toHalfWidth(fullText).match(/第\s*([0-9A-Za-zＡ-Ｚａ-ｚぁ-んァ-ヶ一-龠\-]+?)\s*号/);
      if (mKakuninNo && /確認済証/.test(fullText)) {
        const fullNo = mKakuninNo[1];
        const splitM = fullNo.match(/^(.*?)(\d{4,6})$/);
        if (splitM) {
          data.kakuninNoCode = splitM[1];
          data.kakuninNoNum = splitM[2];
        }
      }

      saveSharedData(data);
      return data;
    } finally {
      await pdfJsDoc.destroy();
    }
  }

  function saveSharedData(data) {
    window.SharedProjectData = data;
    try {
      localStorage.setItem(SHARED_STORAGE_KEY, JSON.stringify(data));
    } catch { }
  }

  function getSharedData() {
    if (window.SharedProjectData) return window.SharedProjectData;
    try {
      const raw = localStorage.getItem(SHARED_STORAGE_KEY);
      if (raw) {
        window.SharedProjectData = JSON.parse(raw);
        return window.SharedProjectData;
      }
    } catch { }
    return null;
  }

  function clearSharedData() {
    window.SharedProjectData = null;
    try {
      localStorage.removeItem(SHARED_STORAGE_KEY);
    } catch { }
  }

  /**
   * 共通データを全4タブへ自動反映
   */
  function applyToAllTabs(data) {
    if (!data) return;

    // --- Tab 1: 計算書PDF統合・製本 (新表紙フォーム) ---
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && val) el.value = val;
    };

    setVal('covProjectName', data.projectName);
    setVal('covAddress', data.address);
    setVal('covUsage', data.usage);
    if (data.structure || data.storiesAbove) {
      const fl = data.storiesAbove ? `地上 ${data.storiesAbove} 階建て` : '';
      const st = data.structure === '木造' ? '木造軸組工法' : (data.structure || '');
      if (st || fl) setVal('covStructure', `${st}　${fl}`.trim());
    }
    if (data.totalArea) {
      setVal('covArea', `${data.totalArea} ㎡`);
    }
    if (data.officeClass && data.officeNum) {
      const pref = data.officePref ? `${data.officePref}知事` : '知事';
      setVal('covOfficeReg', `${data.officeClass}建築士事務所 ${pref}登録 第${data.officeNum}号`);
    }
    setVal('covOfficeName', data.officeName);
    if (data.designerClass && data.designerNum) {
      const pref = data.designerPref === '大臣' ? '国土交通大臣' : (data.designerPref ? `${data.designerPref}知事` : '');
      setVal('covDesignerReg', `${data.designerClass}建築士 ${pref} 第${data.designerNum}号`.replace(/\s+/g, ' ').trim());
    }
    setVal('covDesignerName', data.designerName);

    // Tab 1 プレビュー更新
    const pvTrigger = document.getElementById('covProjectName');
    if (pvTrigger) pvTrigger.dispatchEvent(new Event('input', { bubbles: true }));

    // --- Tab 2: 設計方針 ---
    if (data.storiesAbove) {
      const polStories = document.getElementById('polStories');
      if (polStories) {
        if (data.subStructure && /RC|鉄筋コンクリート/i.test(data.subStructure)) {
          polStories.value = 'mixed_rc';
        } else if (['1', '2', '3'].includes(String(data.storiesAbove))) {
          polStories.value = String(data.storiesAbove);
        }
        polStories.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (data.usage) {
      const polUsage = document.getElementById('polUsage');
      if (polUsage) {
        polUsage.value = data.usage;
        polUsage.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    // --- Tab 3: 構造安全証明書 ---
    if (window.SafetyCertTool && typeof window.SafetyCertTool.applySharedData === 'function') {
      window.SafetyCertTool.applySharedData(data);
    }

    // --- Tab 4: 東京都 施工結果報告書 ---
    if (window.SekoReportTool && typeof window.SekoReportTool.applySharedData === 'function') {
      window.SekoReportTool.applySharedData(data);
    }
  }

  function normCmp(str) {
    return toHalfWidth(str || '')
      .replace(/[\s　・,，.．]+/g, '')
      .replace(/[()（）「」『』]/g, '')
      .trim();
  }

  /**
   * 確認申請書（最優先）と ARCHITREND ZERO 構造計算書データの不整合チェック
   * @returns {Array<{ field: string, kakunin: string, calc: string }>}
   */
  function detectInconsistencies(kakuninData, atCoverData) {
    if (!kakuninData || !atCoverData) return [];
    const issues = [];

    // 1. 物件名称
    if (kakuninData.projectName && atCoverData.projectName) {
      const k = normCmp(kakuninData.projectName);
      const a = normCmp(atCoverData.projectName);
      if (k && a && k !== a && !k.includes(a) && !a.includes(k)) {
        issues.push({
          field: '建築物の名称（物件名）',
          kakunin: kakuninData.projectName,
          calc: atCoverData.projectName,
        });
      }
    }

    // 2. 建設場所・所在地
    if (kakuninData.address && atCoverData.address) {
      const k = normCmp(kakuninData.address);
      const a = normCmp(atCoverData.address);
      if (k && a && k !== a && !k.includes(a) && !a.includes(k)) {
        issues.push({
          field: '建築物の所在地（建設場所）',
          kakunin: kakuninData.address,
          calc: atCoverData.address,
        });
      }
    }

    // 3. 主要用途
    if (kakuninData.usage && atCoverData.usage) {
      const k = normCmp(kakuninData.usage);
      const a = normCmp(atCoverData.usage);
      if (k && a && k !== a && !k.includes(a) && !a.includes(k)) {
        issues.push({
          field: '主要用途',
          kakunin: kakuninData.usage,
          calc: atCoverData.usage,
        });
      }
    }

    // 4. 延べ面積
    if (kakuninData.totalArea && atCoverData.area) {
      const kNum = parseFloat(toHalfWidth(kakuninData.totalArea));
      const aMatch = toHalfWidth(atCoverData.area).match(/(\d+(?:\.\d+)?)/);
      const aNum = aMatch ? parseFloat(aMatch[1]) : NaN;
      if (!isNaN(kNum) && !isNaN(aNum) && Math.abs(kNum - aNum) > 0.05) {
        issues.push({
          field: '延べ面積',
          kakunin: `${kNum.toFixed(2)} ㎡`,
          calc: `${aNum.toFixed(2)} ㎡`,
        });
      }
    }

    // 5. 地上階数
    if (kakuninData.storiesAbove && atCoverData.structure) {
      const kFl = parseInt(toHalfWidth(kakuninData.storiesAbove), 10);
      const aFlMatch = toHalfWidth(atCoverData.structure).match(/(\d+)\s*階/);
      const aFl = aFlMatch ? parseInt(aFlMatch[1], 10) : NaN;
      if (!isNaN(kFl) && !isNaN(aFl) && kFl !== aFl) {
        issues.push({
          field: '階数（地上）',
          kakunin: `地上 ${kFl} 階`,
          calc: `地上 ${aFl} 階`,
        });
      }
    }

    // 6. 設計事務所名
    if (kakuninData.officeName && atCoverData.officeName) {
      const k = normCmp(kakuninData.officeName);
      const a = normCmp(atCoverData.officeName);
      if (k && a && k !== a && !k.includes(a) && !a.includes(k)) {
        issues.push({
          field: '設計事務所名',
          kakunin: kakuninData.officeName,
          calc: atCoverData.officeName,
        });
      }
    }

    // 7. 設計者名
    if (kakuninData.designerName && atCoverData.designerName) {
      const k = normCmp(kakuninData.designerName);
      const a = normCmp(atCoverData.designerName);
      if (k && a && k !== a && !k.includes(a) && !a.includes(k)) {
        issues.push({
          field: '設計者名',
          kakunin: kakuninData.designerName,
          calc: atCoverData.designerName,
        });
      }
    }

    return issues;
  }

  return {
    parseKakuninPdf,
    saveSharedData,
    getSharedData,
    clearSharedData,
    applyToAllTabs,
    detectInconsistencies,
    splitTel,
    toHalfWidth,
  };
})();
