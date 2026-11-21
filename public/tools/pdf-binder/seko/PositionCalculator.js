window.PositionCalculator = class PositionCalculator {
    // A4コンテナ基準で現在のmm座標を精密計算
    static getElementMmPosition(el) {
        const page = el.closest('.a4-page');
        if (!page) return { top: el.style.top, left: el.style.left };

        const pageRect = page.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();

        const pxPerMmY = pageRect.height / 297.0;
        const pxPerMmX = pageRect.width / 210.0;

        const topMm = ((elRect.top - pageRect.top) / pxPerMmY).toFixed(1) + 'mm';
        const leftMm = ((elRect.left - pageRect.left) / pxPerMmX).toFixed(1) + 'mm';

        return { top: topMm, left: leftMm };
    }

    // 既存JSONの px/mm 自動換算 ＆ 異常潰れ防止レスキュー（!important適用）
    static sanitizeAndApplyPositions(positions) {
        if (!positions) return 0;
        let count = 0;

        const page = document.querySelector('.a4-page');
        const pageRect = page ? page.getBoundingClientRect() : { width: 793.7, height: 1122.5 };
        const pxPerMmY = (pageRect.height > 0) ? (pageRect.height / 297.0) : 3.78;
        const pxPerMmX = (pageRect.width > 0) ? (pageRect.width / 210.0) : 3.78;

        Object.keys(positions).forEach(id => {
            const el = document.querySelector(`.L[data-id="${id}"]`);
            if (!el || !positions[id]) return;

            let topVal = positions[id].top;
            let leftVal = positions[id].left;

            if (!topVal || !leftVal) return;

            // 旧JSONの px 単位表記を mm 単位へ高精度自動換算
            if (typeof topVal === 'string' && topVal.endsWith('px')) {
                const numPx = parseFloat(topVal);
                if (!isNaN(numPx)) topVal = (numPx / pxPerMmY).toFixed(1) + 'mm';
            }
            if (typeof leftVal === 'string' && leftVal.endsWith('px')) {
                const numPx = parseFloat(leftVal);
                if (!isNaN(numPx)) leftVal = (numPx / pxPerMmX).toFixed(1) + 'mm';
            }

            // 数値バリデーション：2mm以上の正当な値のみ適用（左上隅 0px 等に重なって潰れるの防ぐ）
            const topNum = parseFloat(topVal);
            const leftNum = parseFloat(leftVal);

            if (!isNaN(topNum) && !isNaN(leftNum) && topNum > 2.0 && leftNum > 2.0) {
                el.style.setProperty('top', topVal, 'important');
                el.style.setProperty('left', leftVal, 'important');
                count++;
            } else {
                // 不正値・未移動要素はインラインstyleを解除し、CSS本来の標準美麗レイアウトに完全維持
                el.style.removeProperty('top');
                el.style.removeProperty('left');
            }
        });

        this.saveCurrentPositions();
        return count;
    }

    // 画面上の現在のドラッグ調整位置を取得して保存
    static saveCurrentPositions() {
        const positions = {};
        document.querySelectorAll('.L[data-id]').forEach(el => {
            const id = el.getAttribute('data-id');
            if (el.style.top && el.style.left) {
                positions[id] = { top: el.style.top, left: el.style.left };
            }
        });
        window.StorageService.savePositions(positions);
        return positions;
    }

    // 3面個別／一括縦揃えコマンド (指定欄の中央軸基準でセンタリング揃え)
    static alignPage3(target = 'all') {
        const currentData = window.StorageService.getFormData();

        // 1. 樹種テキスト指定欄中心揃え (中央軸: 55.0mm)
        if (target === 'all' || target === 'tree') {
            document.querySelectorAll('[data-id^="p3_"][data-id$="_tree"]').forEach(el => {
                el.style.setProperty('left', '55.0mm', 'important');
                el.classList.add('align-center');
            });
        }

        // 2. 変更の有無 丸囲み指定欄中心揃え
        if (target === 'all' || target === 'chg') {
            Object.keys(currentData).forEach(key => {
                if (key.startsWith('p3_') && key.endsWith('_chg')) {
                    const itemPrefix = key.replace('_chg', '');
                    const boxDOM = document.querySelector(`.p3-${itemPrefix.replace('p3_','')}-chg-box`);
                    if (boxDOM) {
                        boxDOM.style.setProperty('left', (currentData[key] === '有') ? '169.5mm' : '174.5mm', 'important');
                    }
                }
            });
        }

        // 3. 適否 丸囲み指定欄中心揃え
        if (target === 'all' || target === 'fit') {
            Object.keys(currentData).forEach(key => {
                if (key.startsWith('p3_') && key.endsWith('_fit')) {
                    const itemPrefix = key.replace('_fit', '');
                    const boxDOM = document.querySelector(`.p3-${itemPrefix.replace('p3_','')}-fit-box`);
                    if (boxDOM) {
                        boxDOM.style.setProperty('left', (currentData[key] === '否') ? '188.5mm' : '183.5mm', 'important');
                    }
                }
            });
        }

        this.saveCurrentPositions();
    }

    // 4面個別／一括縦揃えコマンド (指定欄の中央軸基準でセンタリング揃え)
    static alignPage4(target = 'all') {
        const currentData = window.StorageService.getFormData();

        // 1. 規格・製品名テキスト指定欄中心揃え (左列中央: 47.5mm / 右列中央: 152.5mm)
        if (target === 'all' || target === 'spec') {
            document.querySelectorAll('[data-id^="p4_"][data-id$="_spec"]').forEach(el => {
                const id = el.getAttribute('data-id');
                const isRightCol = (id.includes('kasugai') || id.includes('techigai') || id.includes('suijaku'));
                el.style.setProperty('left', isRightCol ? '152.5mm' : '47.5mm', 'important');
                el.classList.add('align-center');
            });
        }

        // 2. 部位の丸囲み指定欄中心揃え
        if (target === 'all' || target === 'buwi') {
            Object.keys(currentData).forEach(key => {
                if (key.startsWith('p4_') && key.endsWith('_buwi_box')) {
                    const boxDOM = document.querySelector(`[data-id="${key}"]`);
                    const val = currentData[key];
                    if (boxDOM && val) {
                        const isRightCol = (key.includes('kasugai') || key.includes('techigai') || key.includes('suijaku'));
                        if (val === '柱') {
                            boxDOM.style.display = 'block';
                            boxDOM.style.setProperty('left', isRightCol ? '186.0mm' : '82.0mm', 'important');
                        } else if (val === '梁') {
                            boxDOM.style.display = 'block';
                            boxDOM.style.setProperty('left', isRightCol ? '191.5mm' : '87.5mm', 'important');
                        } else if (val === 'その他') {
                            boxDOM.style.display = 'block';
                            boxDOM.style.setProperty('left', isRightCol ? '198.0mm' : '94.0mm', 'important');
                        }
                    }
                }
            });
        }

        // 3. 確認方法指定欄中心揃え (施工列中央: 165.0mm, 監理列中央: 181.0mm)
        if (target === 'all' || target === 'method') {
            document.querySelectorAll('.chk-seiko').forEach(el => {
                el.style.setProperty('left', '165.0mm', 'important');
                el.classList.add('align-center');
            });
            document.querySelectorAll('.chk-kanri').forEach(el => {
                el.style.setProperty('left', '181.0mm', 'important');
                el.classList.add('align-center');
            });
        }

        this.saveCurrentPositions();
    }

    // 互換性のためのエイリアス
    static alignPage3Circles() { this.alignPage3('all'); }
    static alignPage4Columns() { this.alignPage4('all'); }
};
