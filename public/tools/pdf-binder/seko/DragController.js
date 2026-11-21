window.DragController = class DragController {
    constructor() {
        this.isDragMode = false;
        this.activeElement = null;
        this.startX = 0;
        this.startY = 0;
        this.initialTop = 0;
        this.initialLeft = 0;

        this.initEventListeners();
    }

    toggleDragMode() {
        this.isDragMode = !this.isDragMode;
        const pane = document.getElementById('modePaneSeko');
        const btn = document.getElementById('btnDragToggle');
        if (this.isDragMode) {
            if (pane) pane.classList.add('drag-mode-active');
            if (btn) {
                btn.classList.add('active');
                btn.textContent = '🖱️ ドラッグ位置調整 (ON)';
            }
        } else {
            if (pane) pane.classList.remove('drag-mode-active');
            if (btn) {
                btn.classList.remove('active');
                btn.textContent = '🖱️ ドラッグ位置調整 (OFF)';
            }
        }
    }

    toggleGuides() {
        const pane = document.getElementById('modePaneSeko');
        if (pane) pane.classList.toggle('show-guides');
    }

    initEventListeners() {
        document.addEventListener('mousedown', (e) => {
            if (!this.isDragMode) return;
            const target = e.target.closest('#modePaneSeko .L');
            if (!target) return;

            this.activeElement = target;
            const page = target.closest('.a4-page');
            if (!page) return;

            const pageRect = page.getBoundingClientRect();
            const elRect = target.getBoundingClientRect();

            this.startX = e.clientX;
            this.startY = e.clientY;

            const pxPerMmY = pageRect.height / 297.0;
            const pxPerMmX = pageRect.width / 210.0;

            this.initialTop = (elRect.top - pageRect.top) / pxPerMmY;
            this.initialLeft = (elRect.left - pageRect.left) / pxPerMmX;

            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (!this.activeElement) return;

            const page = this.activeElement.closest('.a4-page');
            const pageRect = page.getBoundingClientRect();
            const pxPerMmY = pageRect.height / 297.0;
            const pxPerMmX = pageRect.width / 210.0;

            const deltaX = (e.clientX - this.startX) / pxPerMmX;
            const deltaY = (e.clientY - this.startY) / pxPerMmY;

            const newTop = (this.initialTop + deltaY).toFixed(1) + 'mm';
            const newLeft = (this.initialLeft + deltaX).toFixed(1) + 'mm';

            this.activeElement.style.setProperty('top', newTop, 'important');
            this.activeElement.style.setProperty('left', newLeft, 'important');
        });

        document.addEventListener('mouseup', () => {
            if (this.activeElement) {
                window.PositionCalculator.saveCurrentPositions();
                this.activeElement = null;
            }
        });
    }
};
