window.SekoApp = class SekoApp {
    constructor() {
        this.dragController = new window.DragController();
        this.modalController = new window.ModalController();

        this.initGlobalEvents();
        this.initApp();
    }

    initApp() {
        const runInit = () => {
            try {
                const savedData = window.StorageService.getFormData();
                if (!savedData) {
                    window.StorageService.saveFormData(window.PDF_EXTRACTED_DATA);
                }

                this.modalController.applyFormToReportSilently();

                const savedPositions = window.StorageService.getPositions();
                if (savedPositions && Object.keys(savedPositions).length > 0) {
                    window.PositionCalculator.sanitizeAndApplyPositions(savedPositions);
                } else if (window.DEFAULT_POSITIONS) {
                    window.PositionCalculator.sanitizeAndApplyPositions(window.DEFAULT_POSITIONS);
                }
            } catch (err) {
                console.error("SekoApp init error:", err);
            }
        };

        if (document.readyState === 'loading') {
            window.addEventListener('DOMContentLoaded', runInit);
        } else {
            runInit();
        }
    }

    initGlobalEvents() {
        const scope = document.getElementById('modePaneSeko');
        const modal = document.getElementById('sekoInputModal');

        const handler = (e) => {
            const actionEl = e.target.closest('[data-action]');
            if (!actionEl) return;
            const action = actionEl.getAttribute('data-action');
            this.handleAction(action, actionEl, e);
        };

        if (scope) scope.addEventListener('click', handler);
        if (modal) modal.addEventListener('click', handler);

        const jsonInput = document.getElementById('jsonFileInput');
        if (jsonInput) {
            jsonInput.addEventListener('change', (e) => this.handleJsonFileSelect(e));
        }

        const selZoom = document.getElementById('selectZoom');
        if (selZoom) {
            selZoom.addEventListener('change', () => this.updateZoomScale());
        }
    }

    handleAction(action, targetEl, evt) {
        if (evt && evt.preventDefault) {
            evt.preventDefault();
        }

        switch (action) {
            case 'toggle-drag':
                this.dragController.toggleDragMode();
                break;
            case 'toggle-guides':
                this.dragController.toggleGuides();
                break;
            case 'align-p3-exec': {
                const selP3 = document.getElementById('selectAlignP3');
                const targetP3 = selP3 ? selP3.value : 'all';
                window.PositionCalculator.alignPage3(targetP3);
                alert('📐 3面指定項目のX座標を縦一括揃えいたしました！');
                break;
            }
            case 'align-p4-exec': {
                const selP4 = document.getElementById('selectAlignP4');
                const targetP4 = selP4 ? selP4.value : 'all';
                window.PositionCalculator.alignPage4(targetP4);
                alert('📐 4面指定項目のX座標を縦一括揃えいたしました！');
                break;
            }
            case 'zoom-change':
                this.updateZoomScale();
                break;
            case 'modal-open':
                this.modalController.openModal();
                break;
            case 'modal-close':
                this.modalController.closeModal();
                break;
            case 'tab-switch': {
                const tabId = targetEl.getAttribute('data-tab');
                if (tabId) this.modalController.switchTab(tabId, evt);
                break;
            }
            case 'form-apply':
                this.modalController.applyFormToReport();
                break;
            case 'form-reset':
                this.modalController.resetToDefault();
                break;
            case 'json-export':
                this.exportProjectJson();
                break;
            case 'json-import-trigger': {
                const input = document.getElementById('jsonFileInput');
                if (input) input.click();
                break;
            }
            case 'print-page': {
                document.body.classList.add('printing-seko');
                const cleanup = () => document.body.classList.remove('printing-seko');
                window.addEventListener('afterprint', cleanup, { once: true });
                window.print();
                setTimeout(cleanup, 1500);
                break;
            }
        }
    }

    updateZoomScale() {
        const selZoom = document.getElementById('selectZoom');
        const container = document.querySelector('#modePaneSeko .seko-pages-container');
        if (!selZoom || !container) return;

        const val = selZoom.value || '100%';
        const scaleNum = parseFloat(val) / 100.0;
        container.style.transform = `scale(${scaleNum})`;
    }

    exportProjectJson() {
        const formData = window.StorageService.getFormData();
        const positions = window.PositionCalculator.saveCurrentPositions();
        window.StorageService.exportJson(formData, positions);
    }

    async handleJsonFileSelect(evt) {
        const file = evt.target.files[0];
        if (!file) return;

        try {
            const parsed = await window.StorageService.parseJsonFile(file);
            if (parsed.formData) {
                window.StorageService.saveFormData(parsed.formData);
                this.modalController.applyFormToReportSilently();
            }
            if (parsed.positions) {
                window.PositionCalculator.sanitizeAndApplyPositions(parsed.positions);
            }
            alert('案件JSONデータを復元しました！');
        } catch (err) {
            alert('JSONファイルの読み込みに失敗しました: ' + err.message);
        } finally {
            evt.target.value = '';
        }
    }
};

window.SekoReportTool = {
    applySharedData(data) {
        if (!data || !window.StorageService) return;
        const current = window.StorageService.getFormData() || { ...window.PDF_EXTRACTED_DATA };
        const splitTel = (window.KakuninParser && typeof window.KakuninParser.splitTel === 'function')
            ? window.KakuninParser.splitTel
            : ((s) => {
                const m = String(s || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).match(/(\d{2,5})\D+(\d{1,4})\D+(\d{3,4})/);
                return m ? [m[1], m[2], m[3]] : ['', '', ''];
            });

        const setIf = (k, v) => {
            if (v !== undefined && v !== null && String(v).trim() !== '') {
                current[k] = String(v).trim();
            }
        };

        setIf('p1_client_line1', data.clientLine1);
        setIf('p1_client_line2', data.clientLine2);
        setIf('p1_site_name', data.projectName);
        setIf('p1_site_loc', data.address);
        setIf('p1_work_type', data.workType);
        setIf('p1_structure', data.structure);
        setIf('p1_floors_3', data.storiesAbove);
        if (data.storiesBelow !== undefined && data.storiesBelow !== '') {
            current.p1_floors_0 = data.storiesBelow === '0' ? '' : data.storiesBelow;
        }
        setIf('p1_area_build', data.buildingArea);
        setIf('p1_area_total', data.totalArea);
        setIf('p1_height_noki', data.eavesHeight);
        setIf('p1_height_max', data.maxHeight);

        setIf('p1_owner_name', data.ownerName);
        setIf('p1_owner_addr', data.ownerAddr);
        if (data.ownerTel) {
            const [t1, t2, t3] = splitTel(data.ownerTel);
            setIf('p1_owner_tel1', t1);
            setIf('p1_owner_tel2', t2);
            setIf('p1_owner_tel3', t3);
        }

        // 構造設計者・設計事務所
        setIf('p1_struc_des_name', data.designerName);
        setIf('p1_struc_des_comp', data.officeName);
        if (data.officeTel) {
            const [t1, t2, t3] = splitTel(data.officeTel);
            setIf('p1_struc_des_tel1', t1);
            setIf('p1_struc_des_tel2', t2);
            setIf('p1_struc_des_tel3', t3);
        }
        setIf('p2_cls', data.designerClass);
        setIf('p2_num', data.designerNum);
        setIf('p2_name', data.designerName);

        // 工事監理者
        setIf('p1_kanri_name', data.kanriName);
        setIf('p1_kanri_company', data.kanriCompany);
        setIf('p1_kanri_addr', data.kanriAddr);
        if (data.kanriTel) {
            const [t1, t2, t3] = splitTel(data.kanriTel);
            setIf('p1_kanri_tel1', t1);
            setIf('p1_kanri_tel2', t2);
            setIf('p1_kanri_tel3', t3);
        }
        setIf('p1_kanri_person_type', data.kanriClass);
        setIf('p1_kanri_person_pref', data.kanriPref);
        setIf('p1_kanri_person_num', data.kanriNum);
        setIf('p1_kanri_office_type', data.kanriOfficeClass);
        setIf('p1_kanri_office_pref', data.kanriOfficePref);
        setIf('p1_kanri_office_num', data.kanriOfficeNum);

        // 工事施工者
        setIf('p1_seiko_company', data.seikoCompany);
        setIf('p1_seiko_name', data.seikoName);
        setIf('p1_seiko_addr', data.seikoAddr);
        if (data.seikoTel) {
            const [t1, t2, t3] = splitTel(data.seikoTel);
            setIf('p1_seiko_tel1', t1);
            setIf('p1_seiko_tel2', t2);
            setIf('p1_seiko_tel3', t3);
        }

        // 代理者
        setIf('p1_agent_name', data.agentName);
        setIf('p1_agent_office', data.agentOffice);
        if (data.agentTel) {
            const [t1, t2, t3] = splitTel(data.agentTel);
            setIf('p1_agent_tel1', t1);
            setIf('p1_agent_tel2', t2);
            setIf('p1_agent_tel3', t3);
        }

        // 確認済証情報
        setIf('p1_kakunin_kikan', data.kakuninKikan);
        setIf('p1_kakunin_no_code', data.kakuninNoCode);
        setIf('p1_kakunin_no_num', data.kakuninNoNum);

        window.StorageService.saveFormData(current);
        if (window.sekoApp && window.sekoApp.modalController) {
            window.sekoApp.modalController.applyFormToReportSilently();
        }
    }
};

window.addEventListener('DOMContentLoaded', () => {
    window.sekoApp = new window.SekoApp();
});
