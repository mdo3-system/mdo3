window.StorageService = class StorageService {
    static getFormData() {
        try {
            const saved = localStorage.getItem(window.APP_CONFIG.STORAGE_KEY);
            if (!saved) {
                return { ...window.PDF_EXTRACTED_DATA };
            }
            const parsed = JSON.parse(saved);
            if (!parsed || typeof parsed !== 'object') {
                return { ...window.PDF_EXTRACTED_DATA };
            }

            // 保存データと初期デフォルトデータをマージ（空文字""も正しく保存値として反映）
            const merged = { ...window.PDF_EXTRACTED_DATA };
            Object.keys(window.PDF_EXTRACTED_DATA).forEach(key => {
                if (parsed[key] !== undefined && parsed[key] !== null) {
                    merged[key] = parsed[key];
                }
            });
            return merged;
        } catch (e) {
            console.error("getFormData error:", e);
            return { ...window.PDF_EXTRACTED_DATA };
        }
    }

    static saveFormData(data) {
        try {
            localStorage.setItem(window.APP_CONFIG.STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            console.error("saveFormData error:", e);
        }
    }

    static resetFormDataToDefault() {
        try {
            localStorage.removeItem(window.APP_CONFIG.STORAGE_KEY);
            this.saveFormData(window.PDF_EXTRACTED_DATA);
            return { ...window.PDF_EXTRACTED_DATA };
        } catch (e) {
            console.error("resetFormDataToDefault error:", e);
            return { ...window.PDF_EXTRACTED_DATA };
        }
    }

    static getPositions() {
        try {
            const saved = localStorage.getItem(window.APP_CONFIG.POSITIONS_KEY);
            return saved ? JSON.parse(saved) : null;
        } catch (e) {
            return null;
        }
    }

    static savePositions(positions) {
        try {
            localStorage.setItem(window.APP_CONFIG.POSITIONS_KEY, JSON.stringify(positions));
        } catch (e) {
            console.error("savePositions error:", e);
        }
    }

    static exportJson(formData, positions) {
        const exportObj = {
            version: window.APP_CONFIG.VERSION,
            timestamp: new Date().toISOString(),
            formData: formData,
            positions: positions
        };

        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportObj, null, 2));
        const downloadAnchor = document.createElement('a');
        const fileName = `施工結果報告書_データ_${new Date().toISOString().slice(0,10)}.json`;
        downloadAnchor.setAttribute("href", dataStr);
        downloadAnchor.setAttribute("download", fileName);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
    }

    static parseJsonFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    resolve(data);
                } catch (err) {
                    reject(err);
                }
            };
            reader.onerror = (err) => reject(err);
            reader.readAsText(file);
        });
    }
};
