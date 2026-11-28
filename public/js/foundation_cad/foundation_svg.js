/**
 * foundation_svg.js
 * 基礎梁断面詳細図 SVG描画エンジン
 * - 天端同寸時引出線干渉完全解消
 * - 躯体幾何・砕石・鉄筋・寸法線・基準レベル対比表
 */

import { calcRebarDt, getBarRadius } from './foundation_calc.js';
import { REBAR_DATA } from './foundation_constants.js';

export function renderFoundationSvg(targetContainerOrGroup, beam, avgGlConfig, slabCommon, options = {}) {
  const {
    showTable = true,
    originX = 380,
    originY = 140,
    isCompact = false,
    subLayerConfig = {}
  } = options;

  const showSutecon = (beam.showSutecon !== undefined) ? (beam.showSutecon !== false) : (subLayerConfig.showSutecon !== false);
  const suteconTVal = (beam.suteconT !== undefined) ? beam.suteconT : (subLayerConfig.suteconT ?? 30);
  const showSaiseki = (beam.showSaiseki !== undefined) ? (beam.showSaiseki !== false) : (subLayerConfig.showSaiseki !== false);
  const saisekiTVal = (beam.saisekiT !== undefined) ? beam.saisekiT : (subLayerConfig.saisekiT ?? 60);
  const suteconH = showSutecon ? Math.max(0, Number(suteconTVal)) : 0;
  const saisekiH = showSaiseki ? Math.max(0, Number(saisekiTVal)) : 0;
  const showSubDims = (beam.showSubDims !== undefined) ? (beam.showSubDims === true) : (subLayerConfig.showSubDims === true);

  let g = targetContainerOrGroup;
  if (typeof g === 'string') {
    g = document.getElementById(g);
  }
  if (!g) return;
  g.innerHTML = '';

  const ns = "http://www.w3.org/2000/svg";

  const isFG1 = (beam.baseSpec === 'FG1');
  const isFG1Both = (beam.baseSpec === 'FG1_BOTH');
  const isFG1Family = isFG1 || isFG1Both;
  const isDoubleStem = (beam.stemArrangement === 'double');
  const isDoubleSlab = (beam.slabArrangement === 'double');

  const aboveGl = (typeof beam.aboveGl === 'number') ? beam.aboveGl : 400;
  const embedH = (typeof beam.embedH === 'number') ? beam.embedH : 500;
  const totalH = aboveGl + embedH;
  const concD = Math.max(totalH - (beam.levelerT || 0), 100);

  // 鉛直レベル
  const yFinishTop = originY;
  const yConcTop = yFinishTop + (beam.levelerT || 10);
  const yGl = yFinishTop + aboveGl;
  const ySlabTop = yGl - (beam.glToSlab || 50);
  const ySlabBot = ySlabTop + (beam.slabT || 180);
  const yBaseBot = yGl + embedH;
  const subThick = saisekiH;
  const ySubBot = yBaseBot + suteconH + saisekiH;

  const yAvgGl = yGl - (avgGlConfig.diff || 0);

  const stemW = beam.stemW || 150;
  const xOutFace = originX;
  const xInFace = xOutFace + stemW;
  const xStemCenter = (xOutFace + xInFace) / 2;

  const isMatchStem = (beam.baseToeWidthType === 'matchStem');
  const fixedBaseW = (beam.baseToeWidthType === 'fixed300') ? 300 : 250;
  const totalBaseW = isFG1Family ? (isMatchStem ? stemW : fixedBaseW) : stemW;
  const toeW = Math.max(totalBaseW - stemW, 0);
  const xBaseStart = isFG1Both ? (xOutFace - toeW / 2) : xOutFace;
  const xBaseEnd = isFG1Both ? (xInFace + toeW / 2) : (xOutFace + totalBaseW);

  // 通り芯位置
  let xAxis = xStemCenter;
  if (beam.centerLinePos === 'baseCenter') {
    xAxis = (xBaseStart + xBaseEnd) / 2;
  } else if (beam.centerLinePos === 'outFace') {
    xAxis = xOutFace;
  } else if (beam.centerLinePos === 'custom') {
    xAxis = xOutFace + (typeof beam.centerLineOffset === 'number' ? beam.centerLineOffset : stemW / 2);
  }

  // 基本描画ヘルパー
  const line = (x1, y1, x2, y2, stroke, sw=1.5, dash="") => {
    const l = document.createElementNS(ns, "line");
    l.setAttribute("x1", x1); l.setAttribute("y1", y1);
    l.setAttribute("x2", x2); l.setAttribute("y2", y2);
    l.setAttribute("stroke", stroke);
    l.setAttribute("stroke-width", sw);
    if (dash) l.setAttribute("stroke-dasharray", dash);
    g.appendChild(l);
    return l;
  };

  const poly = (pts, stroke, fill="none", sw=2) => {
    const p = document.createElementNS(ns, "polygon");
    p.setAttribute("points", pts.map(pt => pt.join(",")).join(" "));
    p.setAttribute("stroke", stroke);
    p.setAttribute("fill", fill);
    p.setAttribute("stroke-width", sw);
    p.setAttribute("stroke-linejoin", "round");
    g.appendChild(p);
    return p;
  };

  const path = (d, stroke, sw=2.5) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    p.setAttribute("stroke", stroke);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke-width", sw);
    p.setAttribute("stroke-linejoin", "round");
    p.setAttribute("stroke-linecap", "round");
    g.appendChild(p);
    return p;
  };

  const circle = (cx, cy, r, fill="#ef4444") => {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", cx); c.setAttribute("cy", cy);
    c.setAttribute("r", r);
    c.setAttribute("fill", fill);
    g.appendChild(c);
    return c;
  };

  const text = (str, x, y, fill="#e2e8f0", size=13, anchor="start", bold=false) => {
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", x); t.setAttribute("y", y);
    t.setAttribute("fill", fill);
    t.setAttribute("font-size", size);
    t.setAttribute("font-family", "monospace");
    t.setAttribute("text-anchor", anchor);
    if (bold) t.setAttribute("font-weight", "bold");
    t.textContent = str;
    g.appendChild(t);
    return t;
  };

  const drawCallout = (targetX, targetY, elbowX, elbowY, labelX, label, anchor="start") => {
    line(targetX, targetY, elbowX, elbowY, "#f87171", 1);
    line(elbowX, elbowY, labelX, elbowY, "#f87171", 1);
    text(label, labelX + (anchor === "start" ? 6 : -6), elbowY + 4, "#f8fafc", 12, anchor, true);
  };

  const drawBreak = (bx, y1, y2) => {
    const midY = (y1 + y2) / 2;
    const d = `M ${bx} ${y1} L ${bx} ${midY - 15} L ${bx - 8} ${midY - 7} L ${bx + 8} ${midY + 7} L ${bx} ${midY + 15} L ${bx} ${y2}`;
    path(d, "#06b6d4", 1.5);
  };

  // 1. タイトル
  const toeStr = isMatchStem ? `底盤同寸${stemW}mm` : `底盤${fixedBaseW}mm`;
  const typeLabel = isFG1Both ? `FG1両側ハンチ仕様 (${toeStr})` : (isFG1 ? `FG1仕様 (外周/ポーチ・${toeStr})` : 'FG2仕様 (内部T型梁)');
  const stemTypeDesc = isDoubleStem ? '立上りW' : '立上りS';
  const slabTypeDesc = isDoubleSlab ? 'スラブW' : 'スラブS';

  text(`【 符号 : ${beam.title || beam.id} 】 ${typeLabel}`, xStemCenter, originY - 60, "#38bdf8", 18, "middle", true);
  text(`仕様: ${stemTypeDesc}・${slabTypeDesc} | 幅${stemW}×梁成D${concD}mm (全高${totalH}mm)`, xStemCenter, originY - 38, "#94a3b8", 11, "middle");

  // 通り芯
  line(xAxis, originY - 20, xAxis, ySubBot + 80, "#4ade80", 1, "6,4,2,4");
  text(`通り芯`, xAxis, ySubBot + 95, "#4ade80", 10, "middle");

  // 2. 躯体コンクリート幾何
  const xBreak = originX + 700;
  const xBreakL = xOutFace - 350;
  const xBreakR = xInFace + 350;

  const deltaH = Math.max(yBaseBot - ySlabBot, 0);
  const dxHaunch = Math.min(deltaH, 100);
  const xSlopeEnd = xBaseEnd + dxHaunch;
  const xSlopeStartL = xBaseStart - dxHaunch;

  // 天端がスラブと揃うかどうか
  const isSlabFlush = (aboveGl <= (beam.glToSlab || 50));

  const drawSuteconHatch = (x1, x2, yTopS, hS) => {
    if (hS <= 0 || x2 - x1 < 40) return;
    const midX = (x1 + x2) / 2;
    const dx = hS;
    [-16, 0, 16].forEach((off) => {
      const bx = midX + off;
      line(bx - dx / 2, yTopS + hS, bx + dx / 2, yTopS, "#94a3b8", 0.7);
    });
  };

  const drawGravelXs = (x1, x2, yTopG, hG) => {
    if (hG <= 0 || x2 - x1 < 40) return;
    const yBotG = yTopG + hG;
    const dx = hG * 0.36;
    const step = 120;
    for (let cx = x1 + 45; cx <= x2 - 35; cx += step) {
      // 主斜線 (左下→右上)
      line(cx - dx, yBotG, cx + dx, yTopG, "#64748b", 0.7);
      // 上端V分岐
      line(cx + dx * 0.56, yTopG + hG * 0.22, cx + dx * 0.12, yTopG, "#64748b", 0.7);
      // 下端∧分岐
      line(cx - dx * 0.56, yBotG - hG * 0.22, cx - dx * 0.12, yBotG, "#64748b", 0.7);
    }
  };

  if (isFG1) {
    const topY = isSlabFlush ? ySlabTop : yConcTop;
    const concPts = [
      [xOutFace, topY],
      [xOutFace, yBaseBot],
      [xBaseEnd, yBaseBot],
      [xSlopeEnd, ySlabBot],
      [xBreak, ySlabBot],
      [xBreak, ySlabTop]
    ];

    if (!isSlabFlush) {
      concPts.push([xInFace, ySlabTop]);
      concPts.push([xInFace, yConcTop]);
    }
    poly(concPts, "#ffffff", "none", 3.5);

    if (suteconH > 0) {
      poly([
        [xOutFace - 40, yBaseBot],
        [xBaseEnd + 40, yBaseBot],
        [xBaseEnd + 40, yBaseBot + suteconH],
        [xOutFace - 40, yBaseBot + suteconH]
      ], "#94a3b8", "rgba(148,163,184,0.12)", 0.7);
      drawSuteconHatch(xOutFace - 40, xBaseEnd + 40, yBaseBot, suteconH);
    }

    if (saisekiH > 0) {
      const yFootGTop = yBaseBot + suteconH;
      const gravelPts = [
        [xOutFace - 40, yFootGTop],
        [xBaseEnd + 40, yFootGTop],
        [xBaseEnd + 40, yBaseBot],
        [xSlopeEnd, ySlabBot],
        [xBreak, ySlabBot],
        [xBreak, ySlabBot + saisekiH],
        [xSlopeEnd + 20, ySlabBot + saisekiH],
        [xBaseEnd + 40, yFootGTop + saisekiH],
        [xOutFace - 40, yFootGTop + saisekiH]
      ];
      poly(gravelPts, "#64748b", "rgba(100,116,139,0.1)", 0.7);
      drawGravelXs(xOutFace - 40, xBaseEnd + 40, yFootGTop, saisekiH);
      drawGravelXs(xSlopeEnd + 10, xBreak, ySlabBot, saisekiH);
    }
    drawBreak(xBreak, ySlabTop - 25, ySlabBot + saisekiH + 25);

  } else if (isFG1Both) {
    const topY = isSlabFlush ? ySlabTop : yConcTop;
    const concPts = [
      [xBreakL, ySlabTop],
      [xBreakL, ySlabBot],
      [xSlopeStartL, ySlabBot],
      [xBaseStart, yBaseBot],
      [xBaseEnd, yBaseBot],
      [xSlopeEnd, ySlabBot],
      [xBreakR, ySlabBot],
      [xBreakR, ySlabTop]
    ];
    if (!isSlabFlush) {
      concPts.push([xInFace, ySlabTop], [xInFace, topY], [xOutFace, topY], [xOutFace, ySlabTop]);
    }
    poly(concPts, "#ffffff", "none", 3.5);

    if (suteconH > 0) {
      poly([
        [xBaseStart - 30, yBaseBot],
        [xBaseEnd + 30, yBaseBot],
        [xBaseEnd + 30, yBaseBot + suteconH],
        [xBaseStart - 30, yBaseBot + suteconH]
      ], "#94a3b8", "rgba(148,163,184,0.12)", 0.7);
      drawSuteconHatch(xBaseStart - 30, xBaseEnd + 30, yBaseBot, suteconH);
    }

    if (saisekiH > 0) {
      const yFootGTop = yBaseBot + suteconH;
      const gravelPts = [
        [xBreakL, ySlabBot],
        [xSlopeStartL, ySlabBot],
        [xBaseStart - 30, yBaseBot],
        [xBaseStart - 30, yFootGTop],
        [xBaseEnd + 30, yFootGTop],
        [xBaseEnd + 30, yBaseBot],
        [xSlopeEnd, ySlabBot],
        [xBreakR, ySlabBot],
        [xBreakR, ySlabBot + saisekiH],
        [xSlopeEnd + 20, ySlabBot + saisekiH],
        [xBaseEnd + 30, yFootGTop + saisekiH],
        [xBaseStart - 30, yFootGTop + saisekiH],
        [xSlopeStartL - 20, ySlabBot + saisekiH],
        [xBreakL, ySlabBot + saisekiH]
      ];
      poly(gravelPts, "#64748b", "rgba(100,116,139,0.1)", 0.7);
      drawGravelXs(xBreakL, xSlopeStartL - 10, ySlabBot, saisekiH);
      drawGravelXs(xBaseStart - 30, xBaseEnd + 30, yFootGTop, saisekiH);
      drawGravelXs(xSlopeEnd + 10, xBreakR, ySlabBot, saisekiH);
    }
    drawBreak(xBreakL, ySlabTop - 25, ySlabBot + saisekiH + 25);
    drawBreak(xBreakR, ySlabTop - 25, ySlabBot + saisekiH + 25);

  } else {
    let concPts = [];
    if (yBaseBot > ySlabBot) {
      concPts = [
        [xOutFace, yConcTop], [xInFace, yConcTop], [xInFace, ySlabTop], [xBreakR, ySlabTop],
        [xBreakR, ySlabBot], [xInFace, ySlabBot], [xInFace, yBaseBot], [xOutFace, yBaseBot],
        [xOutFace, ySlabBot], [xBreakL, ySlabBot], [xBreakL, ySlabTop], [xOutFace, ySlabTop]
      ];
    } else {
      concPts = [
        [xOutFace, yConcTop], [xInFace, yConcTop], [xInFace, ySlabTop], [xBreakR, ySlabTop],
        [xBreakR, yBaseBot], [xBreakL, yBaseBot], [xBreakL, ySlabTop], [xOutFace, ySlabTop]
      ];
    }
    poly(concPts, "#ffffff", "none", 3.5);

    if (suteconH > 0) {
      const sL = (yBaseBot > ySlabBot) ? (xOutFace - 30) : xBreakL;
      const sR = (yBaseBot > ySlabBot) ? (xInFace + 30) : xBreakR;
      poly([
        [sL, yBaseBot], [sR, yBaseBot], [sR, yBaseBot + suteconH], [sL, yBaseBot + suteconH]
      ], "#94a3b8", "rgba(148,163,184,0.12)", 0.7);
      drawSuteconHatch(sL, sR, yBaseBot, suteconH);
    }

    if (saisekiH > 0) {
      const yFootGTop = yBaseBot + suteconH;
      if (yBaseBot > ySlabBot) {
        poly([
          [xBreakL, ySlabBot], [xOutFace, ySlabBot], [xOutFace, ySlabBot + saisekiH], [xBreakL, ySlabBot + saisekiH]
        ], "#64748b", "rgba(100,116,139,0.1)", 0.7);
        poly([
          [xInFace, ySlabBot], [xBreakR, ySlabBot], [xBreakR, ySlabBot + saisekiH], [xInFace, ySlabBot + saisekiH]
        ], "#64748b", "rgba(100,116,139,0.1)", 0.7);
        poly([
          [xOutFace - 30, yFootGTop], [xInFace + 30, yFootGTop], [xInFace + 30, yFootGTop + saisekiH], [xOutFace - 30, yFootGTop + saisekiH]
        ], "#64748b", "rgba(100,116,139,0.1)", 0.7);
        drawGravelXs(xBreakL, xOutFace, ySlabBot, saisekiH);
        drawGravelXs(xOutFace - 30, xInFace + 30, yFootGTop, saisekiH);
        drawGravelXs(xInFace, xBreakR, ySlabBot, saisekiH);
      } else {
        poly([
          [xBreakL, yFootGTop], [xBreakR, yFootGTop], [xBreakR, yFootGTop + saisekiH], [xBreakL, yFootGTop + saisekiH]
        ], "#64748b", "rgba(100,116,139,0.1)", 0.7);
        drawGravelXs(xBreakL, xBreakR, yFootGTop, saisekiH);
      }
    }

    drawBreak(xBreakL, ySlabTop - 25, ySubBot + 25);
    drawBreak(xBreakR, ySlabTop - 25, ySubBot + 25);
  }

  // レベラー（天端がスラブと揃うときは不要）
  if (!isSlabFlush && (beam.levelerT || 10) > 0) {
    poly([[xOutFace, yFinishTop], [xInFace, yFinishTop], [xInFace, yConcTop], [xOutFace, yConcTop]], "#38bdf8", "#0284c7", 1);
    text(`レベラー ${beam.levelerT}mm`, xOutFace - 10, yFinishTop + (beam.levelerT || 10)/2 + 4, "#38bdf8", 10, "end");
  }

  // 設計GLライン (一点鎖線)
  line(xOutFace - 340, yGl, xInFace + 360, yGl, "#4ade80", 1.8, "28,6,4,6");
  text("▽ 設計GL (一点鎖線)", xOutFace - 345, yGl - 6, "#4ade80", 13, "end", true);

  // 平均GLライン (三点鎖線)
  if (avgGlConfig.show) {
    line(xOutFace - 340, yAvgGl, xInFace + 360, yAvgGl, "#fbbf24", 1.8, "28,5,4,5,4,5,4,5");
    text("▽ 平均GL (三点鎖線)", xOutFace - 345, yAvgGl - 6, "#fbbf24", 13, "end", true);
  }

  // 3. 鉄筋配置
  const coverTop = 50;
  const coverBot = 60;
  const bendR = 20;

  const rShort = getBarRadius(slabCommon.shortBar);
  const rLong = getBarRadius(slabCommon.longBar);

  const yTopShort = ySlabTop + 35 + rShort;
  const yTopLong = yTopShort + rShort + rLong + 3;
  // スラブ下端スペーサーブロック60mmの上に配筋（短辺下端=60mm・長辺はその上）
  const yBotShort = ySlabBot - 60 - rShort;
  const yBotLong = yBotShort - (rShort + rLong + 3);

  const hoopCover = 35;
  const hoopL = xOutFace + hoopCover;
  const hoopR = xInFace - hoopCover;
  const stY_top = isSlabFlush ? (ySlabTop + 35) : (yConcTop + coverTop);
  const stY_bot = yBaseBot - coverBot;

  // 法線離隔60mm幾何学計算
  const hyp = Math.hypot(dxHaunch, deltaH) || 1;
  const sinTheta = deltaH / hyp;
  const cosTheta = dxHaunch / hyp;

  const shiftX = (sinTheta > 0.02) ? (60 * (1 - cosTheta) / sinTheta) : 0;
  const stSlopeStartX = Math.max(xBaseEnd - shiftX, xStemCenter + 10);
  const stSlopeStartXL = Math.min(xBaseStart + shiftX, xStemCenter - 10);

  const stTargetTopY = isDoubleSlab ? yTopLong : yBotLong;
  const dyRebar = stY_bot - stTargetTopY;
  const stSlopeEndX = stSlopeStartX + dyRebar * (dxHaunch / (deltaH || 1));
  const stSlopeEndXL = stSlopeStartXL - dyRebar * (dxHaunch / (deltaH || 1));

  const isTopParallel = !isDoubleStem && beam.topSpec && beam.topSpec.includes('並列');
  const isDiagonalOnly = !isDoubleStem && isFG1Family && (isTopParallel || !isMatchStem);
  const showStirrup = isDoubleStem || isDiagonalOnly || !isTopParallel;

  // 縦筋
  if (isDoubleStem) {
    const hoopPath =
      `M ${hoopL + 12} ${stY_top} L ${hoopR - 12} ${stY_top} ` +
      `A 10 10 0 0 1 ${hoopR} ${stY_top + 10} L ${hoopR} ${stY_bot - 10} ` +
      `A 10 10 0 0 1 ${hoopR - 10} ${stY_bot} L ${hoopL + 10} ${stY_bot} ` +
      `A 10 10 0 0 1 ${hoopL} ${stY_bot - 10} L ${hoopL} ${stY_top + 10} ` +
      `A 10 10 0 0 1 ${hoopL + 10} ${stY_top} Z`;
    path(hoopPath, "#ef4444", 2.6);

    const isWideStem = stemW >= 250;
    if (isFG1Family && !isWideStem) {
      path(`M ${hoopR} ${stY_bot} L ${stSlopeStartX} ${stY_bot} L ${stSlopeEndX} ${stTargetTopY}`, "#ef4444", 2.4);
      if (isFG1Both) {
        path(`M ${hoopL} ${stY_bot} L ${stSlopeStartXL} ${stY_bot} L ${stSlopeEndXL} ${stTargetTopY}`, "#ef4444", 2.4);
      }
    }
  } else if (isDiagonalOnly) {
    // 底盤250/300または上主筋横配列時：中央縦筋・四角いフープなし、斜め45度スターラップのみ
    const filletDist = Math.min(18, Math.max(5, (stSlopeStartX - (xStemCenter - 10 + bendR)) / 2));
    const p1x = stSlopeStartX - filletDist;
    const p1y = stY_bot;
    const cx1 = stSlopeStartX;
    const cy1 = stY_bot;
    const p2x = stSlopeStartX + filletDist * cosTheta;
    const p2y = stY_bot - filletDist * sinTheta;
    const p3x = stSlopeEndX - filletDist * cosTheta;
    const p3y = stTargetTopY + filletDist * sinTheta;
    const cx2 = stSlopeEndX;
    const cy2 = stTargetTopY;
    const p4x = stSlopeEndX + filletDist;
    const p4y = stTargetTopY;

    if (isFG1Both) {
      // 左側は右側を通り芯(xStemCenter)で反転複写
      const mx = (x) => 2 * xStemCenter - x;
      const trapPath =
        `M ${mx(p4x + 120)} ${p4y} ` +
        `L ${mx(p4x)} ${p4y} ` +
        `Q ${mx(cx2)} ${cy2} ${mx(p3x)} ${p3y} ` +
        `L ${mx(p2x)} ${p2y} ` +
        `Q ${mx(cx1)} ${cy1} ${mx(p1x)} ${p1y} ` +
        `L ${p1x} ${p1y} ` +
        `Q ${cx1} ${cy1} ${p2x} ${p2y} ` +
        `L ${p3x} ${p3y} ` +
        `Q ${cx2} ${cy2} ${p4x} ${p4y} ` +
        `L ${p4x + 120} ${p4y}`;
      path(trapPath, "#ef4444", 2.6);
    } else {
      const stLeftX = hoopL;
      const singleHaunchPath =
        `M ${stLeftX + 20} ${stY_top + 10} ` +
        `Q ${stLeftX} ${stY_top} ${stLeftX} ${stY_top + 15} ` +
        `L ${stLeftX} ${stY_bot - bendR} ` +
        `Q ${stLeftX} ${stY_bot} ${stLeftX + bendR} ${stY_bot} ` +
        `L ${p1x} ${p1y} ` +
        `Q ${cx1} ${cy1} ${p2x} ${p2y} ` +
        `L ${p3x} ${p3y} ` +
        `Q ${cx2} ${cy2} ${p4x} ${p4y} ` +
        `L ${p4x + 120} ${p4y}`;
      path(singleHaunchPath, "#ef4444", 2.6);
    }
  } else if (!isTopParallel) {
    if (isFG1Family) {
      const stX_out = xStemCenter - 10;
      const filletDist = Math.min(18, Math.max(5, (stSlopeStartX - (stX_out + bendR)) / 2));

      const p1x = stSlopeStartX - filletDist;
      const p1y = stY_bot;
      const cx1 = stSlopeStartX;
      const cy1 = stY_bot;
      const p2x = stSlopeStartX + filletDist * cosTheta;
      const p2y = stY_bot - filletDist * sinTheta;

      const p3x = stSlopeEndX - filletDist * cosTheta;
      const p3y = stTargetTopY + filletDist * sinTheta;
      const cx2 = stSlopeEndX;
      const cy2 = stTargetTopY;
      const p4x = stSlopeEndX + filletDist;
      const p4y = stTargetTopY;

      const stirrupPath =
        `M ${stX_out + 20} ${stY_top + 10} ` +
        `Q ${stX_out} ${stY_top} ${stX_out} ${stY_top + 15} ` +
        `L ${stX_out} ${stY_bot - bendR} ` +
        `Q ${stX_out} ${stY_bot} ${stX_out + bendR} ${stY_bot} ` +
        `L ${p1x} ${p1y} ` +
        `Q ${cx1} ${cy1} ${p2x} ${p2y} ` +
        `L ${p3x} ${p3y} ` +
        `Q ${cx2} ${cy2} ${p4x} ${p4y} ` +
        `L ${p4x + 120} ${stTargetTopY}`;
      path(stirrupPath, "#ef4444", 2.6);

      if (isFG1Both) {
        path(`M ${stX_out + bendR} ${stY_bot} L ${stSlopeStartXL} ${stY_bot} L ${stSlopeEndXL} ${stTargetTopY} L ${stSlopeEndXL - 120} ${stTargetTopY}`, "#ef4444", 2.4);
      }

    } else {
      const inStX = xStemCenter - 10;
      path(`M ${inStX + 20} ${stY_top + 10} Q ${inStX} ${stY_top} ${inStX} ${stY_top + 15} L ${inStX} ${stY_bot - bendR} Q ${inStX} ${stY_bot} ${inStX + bendR} ${stY_bot} L ${inStX + 85} ${stY_bot}`, "#ef4444", 2.6);
    }
  }

  // 天端同寸時スターラップ引出線の干渉回避
  if (showStirrup) {
    if (isDiagonalOnly && isFG1Both) {
      const mx = (x) => 2 * xStemCenter - x;
      const diagMidX = (mx(stSlopeStartX) + mx(stSlopeEndX)) / 2;
      const diagMidY = (stY_bot + stTargetTopY) / 2;
      drawCallout(diagMidX, diagMidY, xOutFace - 180, diagMidY + 60, xOutFace - 230, `${beam.stirrupBar || 'D10@200'} (斜めSTP)`, "end");
    } else {
      const stTargetPtX = isDoubleStem ? hoopL : (isDiagonalOnly ? hoopL : (xStemCenter - 10));
      const stSuffix = isDoubleStem ? ' (フープ)' : (isDiagonalOnly ? ' (斜めSTP)' : '');
      if (isSlabFlush) {
        const safeMidY = yGl + embedH * 0.4;
        drawCallout(stTargetPtX, safeMidY, xOutFace - 45, safeMidY, xOutFace - 110, `${beam.stirrupBar || 'D10@200'}${stSuffix}`, "end");
      } else {
        const stLabelY = Math.min(yGl - 30, stY_top + 120);
        drawCallout(stTargetPtX, (stY_top + yGl) / 2, xOutFace - 35, stLabelY, xOutFace - 110, `${beam.stirrupBar || 'D10@200'}${stSuffix}`, "end");
      }
    }
  }

  // 主筋描画 & dt算定
  const dtTopInfo = calcRebarDt(beam.topSpec, true, isMatchStem, beam.stirrupBar, beam.incTopStirrup, isDoubleStem);
  const dtBotInfo = calcRebarDt(beam.botSpec, false, isMatchStem, beam.stirrupBar, beam.incBotStirrup, isDoubleStem);

  let topLabel = beam.topSpec || '2-D13';
  const r13 = getBarRadius('D13');
  const r16 = getBarRadius('D16');

  const parseBarSpec = (spec) => {
    const s = String(spec || '');
    const m = s.match(/^(\d+)-/);
    return {
      count: m ? Math.max(1, parseInt(m[1], 10)) : 1,
      r: getBarRadius(s),
      isParallel: s.includes('並列'),
      is2Row: !s.includes('並列') && (s.includes('2段') || s.includes('+')),
    };
  };
  const distributeBars = (xL, xR, count, xCenter) => {
    if (count <= 1) return [xCenter];
    return Array.from({ length: count }, (_, i) => xL + (xR - xL) * (i / (count - 1)));
  };

  let topCalloutX = xStemCenter;
  const topParsed = parseBarSpec(beam.topSpec);
  if (isDoubleStem) {
    if (topParsed.is2Row) {
      const rTopBar = topParsed.r;
      circle(hoopL + 12, stY_top + 12, rTopBar);
      circle(hoopR - 12, stY_top + 12, rTopBar);
      const r2 = beam.topSpec.includes('2段2-D16') ? r16 : r13;
      circle(hoopL + 12, stY_top + 12 + 38, r2);
      circle(hoopR - 12, stY_top + 12 + 38, r2);
    } else {
      const xs = distributeBars(hoopL + 12, hoopR - 12, topParsed.count, xStemCenter);
      xs.forEach((bx) => circle(bx, stY_top + 12, topParsed.r));
      topCalloutX = xs[xs.length - 1];
    }
  } else {
    if (isTopParallel) {
      const stLeftInnerX = xStemCenter - 10 + bendR;
      const pL = (isFG1Family && !isMatchStem)
        ? (isFG1Both ? (xBaseStart + 45) : (stLeftInnerX + 8))
        : (xOutFace + 38);
      const pR = (isFG1Family && !isMatchStem)
        ? (isFG1Both ? (xBaseEnd - 45) : Math.max(stSlopeStartX - 15, pL + 40))
        : (xInFace - 38);
      const xs = (topParsed.count === 2 && !(isFG1Family && !isMatchStem))
        ? [xStemCenter - Math.min(26, (pR - pL) / 2), xStemCenter + Math.min(26, (pR - pL) / 2)]
        : distributeBars(pL, pR, topParsed.count, xStemCenter);
      xs.forEach((bx) => circle(bx, stY_top + 12, topParsed.r));
      topCalloutX = xs[xs.length - 1];
      topLabel = `${beam.topSpec}`;
    } else if (beam.topSpec === '1-D13' || beam.topSpec === '1-D16' || beam.topSpec === '1-D19') {
      circle(xStemCenter, stY_top + 12, topParsed.r);
    } else if (beam.topSpec === '2-D13') {
      circle(xStemCenter, stY_top + 12, r13);
      circle(xStemCenter, stY_top + 12 + 38, r13);
    } else if (beam.topSpec === '2-D16') {
      circle(xStemCenter, stY_top + 12, r16);
      circle(xStemCenter, stY_top + 12 + 40, r16);
    } else if (beam.topSpec && beam.topSpec.includes('D16')) {
      circle(xStemCenter, stY_top + 12, r13);
      circle(xStemCenter, stY_top + 12 + 40, r16);
      topLabel = "上D13 / 2段D16";
    }
  }

  // 上主筋の引出線（スラブ天端同寸時はコンクリート上端より上に逃がす）
  const topCalloutElbowY = isSlabFlush ? (ySlabTop - 25) : (stY_top - 20);
  drawCallout(topCalloutX, stY_top + 12, xInFace + 60, topCalloutElbowY, xInFace + 180, `上主筋: ${topLabel}`, "start");

  const botBaseY = stY_bot - 12;
  const stLeftInnerX = xStemCenter - 10 + bendR;
  let botLabel = beam.botSpec || '1-D13';
  const botParsed = parseBarSpec(beam.botSpec);

  if (isDoubleStem) {
    if (botParsed.is2Row) {
      circle(hoopL + 12, botBaseY, botParsed.r);
      circle(hoopR - 12, botBaseY, botParsed.r);
      const r2 = beam.botSpec.includes('2段2-D16') ? r16 : r13;
      circle(hoopL + 12, botBaseY - 38, r2);
      circle(hoopR - 12, botBaseY - 38, r2);
      drawCallout(hoopR - 12, botBaseY, xInFace + 60, botBaseY + 30, xInFace + 180, `下主筋: ${botLabel} (W配筋)`, "start");
    } else {
      const xs = distributeBars(hoopL + 12, hoopR - 12, botParsed.count, xStemCenter);
      xs.forEach((bx) => circle(bx, botBaseY, botParsed.r));
      drawCallout(xs[xs.length - 1], botBaseY, xInFace + 60, botBaseY + 30, xInFace + 180, `下主筋: ${botLabel} (W配筋)`, "start");
    }

  } else if ((isFG1Family && !isMatchStem) || botParsed.isParallel) {
    const pL = (isFG1Family && !isMatchStem)
      ? (isFG1Both ? (xBaseStart + 45) : (stLeftInnerX + 8))
      : (xOutFace + 38);
    const pR = (isFG1Family && !isMatchStem)
      ? (isFG1Both ? (xBaseEnd - 45) : Math.max(stSlopeStartX - 15, pL + 40))
      : (xInFace - 38);
    const xs = distributeBars(pL, pR, botParsed.count, xStemCenter);
    xs.forEach((bx) => circle(bx, botBaseY, botParsed.r));
    if (botParsed.count >= 2 && !botLabel.includes('並列')) {
      botLabel = `${botLabel} (並列${botParsed.count}本)`;
    }
    drawCallout(xs[xs.length - 1], botBaseY, xInFace + 60, botBaseY + 30, xInFace + 180, `下主筋: ${botLabel}`, "start");
  } else {
    if (botParsed.is2Row) {
      const r1 = beam.botSpec.startsWith('D16') ? r16 : r13;
      const r2 = (beam.botSpec.includes('2段D16') || beam.botSpec.endsWith('D16')) ? r16 : r13;

      circle(xStemCenter, botBaseY, r1);
      circle(xStemCenter, botBaseY - 36, r2);
      botLabel = `${beam.botSpec}`;
      drawCallout(xStemCenter, botBaseY, xInFace + 60, botBaseY + 30, xInFace + 180, `下主筋: ${botLabel} (縦2段各1本)`, "start");
    } else {
      circle(xStemCenter, botBaseY, botParsed.r);
      drawCallout(xStemCenter, botBaseY, xInFace + 60, botBaseY + 30, xInFace + 180, `下主筋: ${botLabel} (1本)`, "start");
    }
  }

  // 腹筋 (D10@300程度)
  const r10 = getBarRadius('D10');
  const isTop2Row = topParsed.is2Row || (!isDoubleStem && !topParsed.isParallel && beam.topSpec && beam.topSpec.startsWith('2-'));
  const webTopLimitY = stY_top + 12 + (isTop2Row ? 40 : 0);
  const webBotLimitY = botBaseY - (botParsed.is2Row ? 38 : 0);
  const webSpanH = Math.max(webBotLimitY - webTopLimitY, 100);
  const webDivs = Math.max(2, Math.ceil(webSpanH / 300));
  const webStepY = webSpanH / webDivs;
  let midWebY = null;
  let midWebX = isDoubleStem ? (hoopR - 10) : xStemCenter;
  for (let wi = 1; wi < webDivs; wi++) {
    const wy = webTopLimitY + webStepY * wi;
    if (isDoubleStem) {
      circle(hoopL + 10, wy, r10, "#fb923c");
      circle(hoopR - 10, wy, r10, "#fb923c");
    } else if (isDiagonalOnly) {
      // 斜め45度スターラップの内側に取り付く
      const tDiag = Math.max(0, Math.min(1, (stY_bot - wy) / ((stY_bot - stTargetTopY) || 1)));
      const diagRx = stSlopeStartX + tDiag * (stSlopeEndX - stSlopeStartX) - 10;
      circle(diagRx, wy, r10, "#fb923c");
      if (isFG1Both) {
        const diagLx = stSlopeStartXL + tDiag * (stSlopeEndXL - stSlopeStartXL) + 10;
        circle(diagLx, wy, r10, "#fb923c");
      }
      if (midWebY === null) midWebX = diagRx;
    } else {
      circle(xStemCenter, wy, r10, "#fb923c");
    }
    if (midWebY === null) midWebY = wy;
  }
  if (midWebY !== null) {
    drawCallout(midWebX, midWebY, xInFace + 55, midWebY, xInFace + 180, `腹筋: D10@300`, "start");
  }

  // スラブ配筋 (スターラップまで延長配置)
  const sPitch = slabCommon.shortBar.includes('@100') ? 100 : (slabCommon.shortBar.includes('@200') ? 200 : 150);
  const stRefX = isDoubleStem ? hoopL : (xStemCenter - 10);

  if (isFG1) {
    // 長辺横筋を梁内のスターラップ位置(stRefX)まで配する（シングル配筋時は下端基準70mm）
    if (isDoubleSlab) {
      line(stRefX, yTopLong, xBreak, yTopLong, "#ef4444", 2.2);
      line(stRefX, yBotLong, xBreak, yBotLong, "#ef4444", 2.2);
    } else {
      line(stRefX, yBotLong, xBreak, yBotLong, "#ef4444", 2.2);
    }

    // 短辺点筋もスターラップ近傍からスラブ全域へ配する（シングル配筋時は下端基準60mm）
    const startShortX = isDoubleStem ? (hoopR + 25) : (stRefX + 35);
    let px = startShortX;
    while (px < xBreak - 20) {
      if (isDoubleSlab) {
        circle(px, yTopShort, rShort);
        circle(px, yBotShort, rShort);
      } else {
        circle(px, yBotShort, rShort);
      }
      px += sPitch;
    }

  } else {
    if (isDoubleSlab) {
      line(xBreakL, yTopLong, xBreakR, yTopLong, "#ef4444", 2.2);
      line(xBreakL, yBotLong, xBreakR, yBotLong, "#ef4444", 2.2);
    } else {
      line(xBreakL, yBotLong, xBreakR, yBotLong, "#ef4444", 2.2);
    }

    let px = xBreakL + 25;
    while (px < xBreakR - 20) {
      if (isDoubleSlab) {
        circle(px, yTopShort, rShort);
        circle(px, yBotShort, rShort);
      } else {
        circle(px, yBotShort, rShort);
      }
      px += sPitch;
    }
  }

  // 4. 寸法線
  const dimL = (x1, y1, x2, y2, label, isVert=false, offset=0, side=1, color="#facc15") => {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy/len * offset, ny = dx/len * offset;
    const sx1 = x1 + nx, sy1 = y1 + ny;
    const sx2 = x2 + nx, sy2 = y2 + ny;
    line(sx1, sy1, sx2, sy2, color, 1.2);
    line(sx1 - 4, sy1 + 4, sx1 + 4, sy1 - 4, color, 1.2);
    line(sx2 - 4, sy2 + 4, sx2 + 4, sy2 - 4, color, 1.2);
    const mx = (sx1 + sx2)/2, my = (sy1 + sy2)/2;
    if (isVert) {
      text(label, mx + 6 * side, my + 4, color, 11, side > 0 ? "start" : "end", true);
    } else {
      text(label, mx, my - 6 * side, color, 11, "middle", true);
    }
  };

  dimL(xOutFace, yFinishTop - 25, xInFace, yFinishTop - 25, `${stemW}mm`, false, 0, 1);
  dimL(xOutFace - 25, ySlabTop, xOutFace - 25, yGl, `+${beam.glToSlab || 50}`, true, 0, -1);
  dimL(xOutFace - 80, yFinishTop, xOutFace - 80, yGl, `天端高 ${aboveGl}mm`, true, 0, -1);
  dimL(xOutFace - 80, yGl, xOutFace - 80, yBaseBot, `※H=${embedH}mm`, true, 0, -1);
  dimL(xOutFace - 140, yFinishTop, xOutFace - 140, yBaseBot, `全高 ${totalH}mm`, true, 0, -1);

  if (avgGlConfig.show && avgGlConfig.diff !== 0) {
    const diffVal = avgGlConfig.diff;
    const diffSign = diffVal > 0 ? `+${diffVal}` : `${diffVal}`;
    dimL(xOutFace - 200, yGl, xOutFace - 200, yAvgGl, `GL差 ${diffSign}mm`, true, 0, -1, "#fbbf24");
  }

  dimL(xInFace + 60, stY_bot, xInFace + 60, yBaseBot, `かぶり 60mm`, true, 0, 1);

  if (isFG1) {
    if (!isMatchStem && toeW > 0) {
      dimL(xOutFace, ySubBot + 25, xInFace, ySubBot + 25, `${stemW}mm`, false, 0, -1);
      dimL(xInFace, ySubBot + 25, xBaseEnd, ySubBot + 25, `${toeW}mm`, false, 0, -1);
      dimL(xOutFace, ySubBot + 60, xBaseEnd, ySubBot + 60, `底盤幅 ${totalBaseW}mm`, false, 0, -1);
    } else {
      dimL(xOutFace, ySubBot + 25, xBaseEnd, ySubBot + 25, `${totalBaseW}mm`, false, 0, -1);
    }
  } else if (isFG1Both) {
    dimL(xBaseStart, ySubBot + 25, xBaseEnd, ySubBot + 25, `底盤幅 ${totalBaseW}mm`, false, 0, -1);
  }

  // 捨てコン・砕石の寸法明示（オプション）
  if (showSubDims) {
    const dimX = isFG1Family ? (xBaseEnd + 60) : (xInFace + 60);
    if (suteconH > 0) {
      dimL(dimX, yBaseBot, dimX, yBaseBot + suteconH, `捨てコン ${suteconH}mm`, true, 0, 1, "#94a3b8");
    }
    if (saisekiH > 0) {
      dimL(dimX, yBaseBot + suteconH, dimX, yBaseBot + suteconH + saisekiH, `砕石 ${saisekiH}mm`, true, 0, 1, "#94a3b8");
    }
  }

  // 5. 基準レベル対比表 ＆ 【dt・有効梁成d 計算値表示】
  if (showTable && avgGlConfig.show) {
    const tblX = originX + 740;
    const tblY = originY - 70;
    const tblW = 410;
    const tblH = 288;

    poly([
      [tblX, tblY], [tblX + tblW, tblY], [tblX + tblW, tblY + tblH], [tblX, tblY + tblH]
    ], "#1e293b", "rgba(15, 23, 42, 0.95)", 1.5);

    text("【 基準レベル対比表 (高さ±表示) 】", tblX + 12, tblY + 20, "#fbbf24", 12, "start", true);
    line(tblX + 10, tblY + 28, tblX + tblW - 10, tblY + 28, "#334155", 1);

    const diff = avgGlConfig.diff || 0;
    const diffStr = (diff >= 0 ? `+${diff}` : `${diff}`) + 'mm';

    const topDesGlStr = `+${aboveGl} mm`;
    const botDesGlStr = `-${embedH} mm (※H=${embedH})`;

    const topAvgGlVal = aboveGl - diff;
    const botAvgGlVal = -embedH - diff;
    const slabAvgGlVal = (beam.glToSlab || 50) - diff;

    const topAvgGlStr = (topAvgGlVal >= 0 ? `+${topAvgGlVal}` : `${topAvgGlVal}`) + ' mm';
    const botAvgGlStr = (botAvgGlVal >= 0 ? `+${botAvgGlVal}` : `${botAvgGlVal}`) + ' mm';
    const slabAvgGlStr = (slabAvgGlVal >= 0 ? `+${slabAvgGlVal}` : `${slabAvgGlVal}`) + ' mm';

    text("項目", tblX + 15, tblY + 48, "#94a3b8", 11);
    text("設計GL基準 (±)", tblX + 130, tblY + 48, "#4ade80", 11);
    text("平均GL基準 (±)", tblX + 250, tblY + 48, "#fbbf24", 11);

    text("立上り天端", tblX + 15, tblY + 70, "#e2e8f0", 11);
    text(topDesGlStr, tblX + 130, tblY + 70, "#e2e8f0", 11);
    text(topAvgGlStr, tblX + 250, tblY + 70, "#e2e8f0", 11, "start", true);

    text("根入れ底面", tblX + 15, tblY + 92, "#e2e8f0", 11);
    text(botDesGlStr, tblX + 130, tblY + 92, "#e2e8f0", 11);
    text(botAvgGlStr, tblX + 250, tblY + 92, "#e2e8f0", 11, "start", true);

    text(`スラブ天端: 設計GL +${beam.glToSlab || 50}mm ／ 平均GL ${slabAvgGlStr} (差: ${diffStr})`, tblX + 15, tblY + 114, "#38bdf8", 10.5);

    line(tblX + 10, tblY + 126, tblX + tblW - 10, tblY + 126, "#3b82f6", 1.2);
    text(`【 梁成D=${concD}mm (レベラー抜) ・ 有効梁成d 自動算定 】`, tblX + 12, tblY + 144, "#60a5fa", 12, "start", true);

    const dEffTop = concD - dtTopInfo.dt;
    const dEffBot = concD - dtBotInfo.dt;

    const dtTopStr = (Math.round(dtTopInfo.dt * 10) / 10).toFixed(1);
    const dEffTopStr = (Math.round(dEffTop * 10) / 10).toFixed(1);
    const dtBotStr = (Math.round(dtBotInfo.dt * 10) / 10).toFixed(1);
    const dEffBotStr = (Math.round(dEffBot * 10) / 10).toFixed(1);

    const stpTopStatus = (beam.incTopStirrup !== false) ? 'STP加算有' : 'STP無';
    const stpBotStatus = (beam.incBotStirrup !== false) ? 'STP加算有' : 'STP無';

    poly([[tblX + 10, tblY + 155], [tblX + tblW/2 - 5, tblY + 155], [tblX + tblW/2 - 5, tblY + 252], [tblX + 10, tblY + 252]], "#0f172a", "rgba(30, 41, 59, 0.7)", 1);
    text(`↑ 上主筋 (${topLabel})`, tblX + 16, tblY + 172, "#93c5fd", 11, "start", true);
    text(`重心距離 dt:`, tblX + 16, tblY + 192, "#94a3b8", 10.5);
    text(`${dtTopStr} mm`, tblX + 100, tblY + 192, "#38bdf8", 11, "start", true);
    text(`有効梁成 d :`, tblX + 16, tblY + 212, "#94a3b8", 10.5);
    text(`${dEffTopStr} mm`, tblX + 100, tblY + 212, "#4ade80", 11, "start", true);
    text(`(天端かぶり40+${stpTopStatus})`, tblX + 16, tblY + 236, "#64748b", 9.5);

    poly([[tblX + tblW/2 + 5, tblY + 155], [tblX + tblW - 10, tblY + 155], [tblX + tblW - 10, tblY + 252], [tblX + tblW/2 + 5, tblY + 252]], "#0f172a", "rgba(30, 41, 59, 0.7)", 1);
    text(`↓ 下主筋 (${botLabel})`, tblX + tblW/2 + 11, tblY + 172, "#fca5a5", 11, "start", true);
    text(`重心距離 dt:`, tblX + tblW/2 + 11, tblY + 192, "#94a3b8", 10.5);
    text(`${dtBotStr} mm`, tblX + tblW/2 + 95, tblY + 192, "#f87171", 11, "start", true);
    text(`有効梁成 d :`, tblX + tblW/2 + 11, tblY + 212, "#94a3b8", 10.5);
    text(`${dEffBotStr} mm`, tblX + tblW/2 + 95, tblY + 212, "#4ade80", 11, "start", true);

    let botArrangeDesc = '1段配筋';
    if (isDoubleStem) {
      botArrangeDesc = dtBotInfo.is2Row ? 'W縦2段' : 'W配筋(各1本)';
    } else if (isFG1Family && !isMatchStem) {
      botArrangeDesc = `底盤${fixedBaseW}並列(1段)`;
    } else if (dtBotInfo.is2Row) {
      botArrangeDesc = '縦2段(上下各1本)';
    }
    text(`(底面かぶり60+${stpBotStatus}・${botArrangeDesc})`, tblX + tblW/2 + 11, tblY + 236, "#64748b", 9);

    line(tblX + 10, tblY + 260, tblX + tblW - 10, tblY + 260, "#334155", 0.8);
    text("※腹筋はD10＠300以下で配す。", tblX + 15, tblY + 276, "#fde047", 11, "start", true);
  }

  return {
    dtTopInfo,
    dtBotInfo,
    concD,
    totalH
  };
}
