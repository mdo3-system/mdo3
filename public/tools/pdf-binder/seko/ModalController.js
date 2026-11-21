window.ModalController = class ModalController {
    constructor() {
        this.modalOverlay = document.getElementById('sekoInputModal');
    }

    openModal() {
        try {
            if (!this.modalOverlay) {
                this.modalOverlay = document.getElementById('sekoInputModal');
            }
            if (this.modalOverlay) {
                this.modalOverlay.style.display = 'flex';
                this.switchTab('tab1');
                this.syncReportToForm();
            }
        } catch (err) {
            console.error("openModal error:", err);
            if (this.modalOverlay) this.modalOverlay.style.display = 'flex';
            const tab1 = document.getElementById('tab1');
            if (tab1) tab1.classList.add('active');
        }
    }

    closeModal() {
        if (this.modalOverlay) {
            this.modalOverlay.style.display = 'none';
        }
    }

    switchTab(tabId, evt) {
        try {
            const targetId = tabId || 'tab1';
            const modalRoot = document.getElementById('sekoInputModal') || document;

            modalRoot.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            modalRoot.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

            let activeBtn = null;
            if (evt && evt.target && typeof evt.target.closest === 'function') {
                activeBtn = evt.target.closest('.tab-btn');
            }
            if (!activeBtn) {
                activeBtn = modalRoot.querySelector(`.tab-btn[data-tab="${targetId}"]`);
            }
            if (activeBtn) {
                activeBtn.classList.add('active');
            }

            let targetTab = document.getElementById(targetId);
            if (!targetTab) {
                targetTab = document.getElementById('tab1');
            }
            if (targetTab) {
                targetTab.classList.add('active');
            }

            this.syncReportToForm();
        } catch (err) {
            console.error("switchTab error:", err);
        }
    }

    syncReportToForm() {
        try {
            const currentData = window.StorageService.getFormData();
            if (!window.PDF_EXTRACTED_DATA) return;

            Object.keys(window.PDF_EXTRACTED_DATA).forEach(key => {
                const inputEl = document.getElementById('f_' + key);
                if (inputEl) {
                    let val = currentData[key];
                    if (val === undefined || val === null) {
                        val = window.PDF_EXTRACTED_DATA[key] || '';
                    }
                    inputEl.value = val;
                }
            });
        } catch (err) {
            console.error("syncReportToForm error:", err);
        }
    }

    resetToDefault() {
        if (confirm('入力フォームと帳票を初期データに戻しますか？')) {
            window.StorageService.resetFormDataToDefault();
            this.switchTab('tab1');
            this.applyFormToReportSilently();
            alert('標準初期データに復元しました。');
        }
    }

    applyFormToReportSilently() {
        try {
            const dataToApply = window.StorageService.getFormData();
            if (!dataToApply) return;

            Object.keys(dataToApply).forEach(key => {
                const val = dataToApply[key];
                const targetDOM = document.querySelector(`#modePaneSeko [data-field="${key}"]`);
                if (targetDOM) {
                    if ((key === 'p1_floors_0' || key === 'p1_change_month' || key === 'p1_change_day' || key === 'p2_org') && (val === '0' || val === '')) {
                        targetDOM.textContent = '';
                    } else {
                        targetDOM.textContent = val;
                    }
                }

                if (key === 'p1_report_type') {
                    const titleBox = document.querySelector('#modePaneSeko .p1-report-type-box');
                    if (titleBox && !titleBox.style.top) {
                        titleBox.style.setProperty('left', (val === '完了') ? '153.0mm' : '141.0mm', 'important');
                    }
                }

                if (key.startsWith('p3_') && key.endsWith('_chg')) {
                    const itemPrefix = key.replace('_chg', '');
                    const boxDOM = document.querySelector(`#modePaneSeko .p3-${itemPrefix.replace('p3_','')}-chg-box`);
                    if (boxDOM && !boxDOM.style.top) {
                        boxDOM.style.setProperty('left', (val === '有') ? '169.5mm' : '174.5mm', 'important');
                    }
                }
                if (key.startsWith('p3_') && key.endsWith('_fit')) {
                    const itemPrefix = key.replace('_fit', '');
                    const boxDOM = document.querySelector(`#modePaneSeko .p3-${itemPrefix.replace('p3_','')}-fit-box`);
                    if (boxDOM && !boxDOM.style.top) {
                        boxDOM.style.setProperty('left', (val === '否') ? '188.5mm' : '183.5mm', 'important');
                    }
                }

                if (key.startsWith('p3_') && key.endsWith('_spec_select')) {
                    const itemPrefix = key.replace('_spec_select', '');
                    const boxDOM = document.querySelector(`#modePaneSeko .p3-${itemPrefix.replace('p3_','')}-spec-box`);
                    if (boxDOM) {
                        boxDOM.style.display = (!val || val === '') ? 'none' : 'block';
                    }
                }

                if (key.startsWith('p4_') && key.endsWith('_buwi_box')) {
                    const boxDOM = document.querySelector(`#modePaneSeko [data-id="${key}"]`);
                    if (boxDOM) {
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
                        } else {
                            boxDOM.style.display = 'none';
                        }
                    }
                }

                if (key.startsWith('p5_c') && key.endsWith('_bui')) {
                    const rowNum = key.replace('p5_c', '').replace('_bui', '');
                    const boxDOM = document.querySelector(`#modePaneSeko [data-id="p5_c${rowNum}_bui_box"]`);
                    if (boxDOM) {
                        if (val === '耐圧盤') {
                            boxDOM.style.display = 'block';
                            boxDOM.className = 'L p5-c' + rowNum + '-bui-box circle-bui-taiatu';
                            if (!boxDOM.style.top) boxDOM.style.setProperty('left', '19.0mm', 'important');
                        } else if (val === '階立上り') {
                            boxDOM.style.display = 'block';
                            boxDOM.className = 'L p5-c' + rowNum + '-bui-box circle-bui-tachi';
                            if (!boxDOM.style.top) boxDOM.style.setProperty('left', '31.0mm', 'important');
                        } else {
                            boxDOM.style.display = 'none';
                        }
                    }
                }
                if (key.startsWith('p5_c') && key.endsWith('_futekikaku')) {
                    const rowNum = key.replace('p5_c', '').replace('_futekikaku', '');
                    const boxDOM = document.querySelector(`#modePaneSeko [data-id="p5_c${rowNum}_futekikaku_box"]`);
                    if (boxDOM && !boxDOM.style.top) {
                        boxDOM.style.setProperty('left', (val === '有') ? '183.5mm' : '188.5mm', 'important');
                    }
                }
                if (key.startsWith('p5_c') && key.endsWith('_gohi')) {
                    const rowNum = key.replace('p5_c', '').replace('_gohi', '');
                    const boxDOM = document.querySelector(`#modePaneSeko [data-id="p5_c${rowNum}_gohi_box"]`);
                    if (boxDOM && !boxDOM.style.top) {
                        boxDOM.style.setProperty('left', (val === '否') ? '203.5mm' : '198.5mm', 'important');
                    }
                }
            });
        } catch (err) {
            console.error("applyFormToReportSilently error:", err);
        }
    }

    applyFormToReport() {
        const dataToSave = {};
        if (window.PDF_EXTRACTED_DATA) {
            Object.keys(window.PDF_EXTRACTED_DATA).forEach(key => {
                const inputEl = document.getElementById('f_' + key);
                dataToSave[key] = inputEl ? inputEl.value : '';
            });
        }
        window.StorageService.saveFormData(dataToSave);
        this.applyFormToReportSilently();
        this.closeModal();
    }
};
