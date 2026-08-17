// ---------- AI 助手悬浮球 + 悬浮面板交互(对齐 smart-agri-dashboard) ----------
function openAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    panel.style.display = 'flex';
    applyAiPanelState();

    // 滚动聊天区到底部
    const chatArea = document.getElementById('aiChatArea');
    if (chatArea) chatArea.scrollTop = chatArea.scrollHeight;
}

export function closeAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (panel) panel.style.display = 'none';
}

function toggleAiPanel() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    if (panel.style.display === 'flex') closeAiPanel();
    else openAiPanel();
}

// 面板位置/尺寸记忆:localStorage('aiPanelState') { w, h, left, top }
function getAiPanelState() {
    try { return JSON.parse(localStorage.getItem('aiPanelState') || 'null'); }
    catch { return null; }
}

function applyAiPanelState() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const st = getAiPanelState();
    if (st && typeof st.w === 'number' && typeof st.h === 'number') {
        panel.style.width = Math.min(Math.max(280, st.w), window.innerWidth - 16) + 'px';
        panel.style.height = Math.min(Math.max(320, st.h), window.innerHeight - 16) + 'px';
        if (typeof st.left === 'number' && typeof st.top === 'number') {
            panel.style.left = st.left + 'px';
            panel.style.top = st.top + 'px';
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
        }
    }
    requestAnimationFrame(clampAiPanelToViewport);
}

function clampAiPanelToViewport() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = r.left, top = r.top;
    left = Math.min(Math.max(8, left), Math.max(8, vw - r.width - 8));
    top = Math.min(Math.max(8, top), Math.max(8, vh - r.height - 8));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
}

function saveAiPanelState() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    localStorage.setItem('aiPanelState', JSON.stringify({ w: r.width, h: r.height, left: r.left, top: r.top }));
}

// 面板整窗交互(华为式):鼠标靠近面板四角浮现缩放把手、靠近顶部浮现移动把手;
// 把手拖动移动整窗、四角缩放(对侧角固定);拖拽中全局抓手光标、禁文本选中;
// 位置/尺寸记忆在 localStorage('aiPanelState')
// (DEVLOG 7.7:pointermove 内不调 getBoundingClientRect,拖拽用按下时缓存的矩形 + rAF 节流)
function initAiPanelWindow() {
    const panel = document.getElementById('aiPanel');
    if (!panel) return;

    const handles = panel.querySelectorAll('.ai-rs');
    const bar = panel.querySelector('.ai-drag-bar');
    const CORNER = 16;                   // 距角阈值(px):进入此范围浮现缩放把手
    const MIN_W = 280, MIN_H = 320;
    const clamp = (v, lo, hi) => Math.min(Math.max(lo, v), Math.max(lo, hi));
    let drag = null;                     // 缩放:{dir,sx,sy,w,h,left,top,right,bottom} 移动:{dir:'move',...}
    let raf = null, lastX = 0, lastY = 0;

    // 近角检测:四角 → 对应把手 + 斜向缩放光标;顶部(非角) → 移动把手
    function updateCorner(e) {
        if (drag) return;
        const r = panel.getBoundingClientRect();
        const cx = e.clientX - r.left, cy = e.clientY - r.top;
        const dir = cx < CORNER && cy < CORNER ? 'tl'
            : r.width - cx < CORNER && cy < CORNER ? 'tr'
            : cx < CORNER && r.height - cy < CORNER ? 'bl'
            : r.width - cx < CORNER && r.height - cy < CORNER ? 'br'
            : '';
        handles.forEach(h => h.classList.toggle('show', h.dataset.dir === dir));
        panel.style.cursor = (dir === 'br' || dir === 'tl') ? 'nwse-resize'
            : (dir === 'tr' || dir === 'bl') ? 'nesw-resize' : '';
        if (bar) bar.classList.toggle('show', cy < 30 && !dir);
    }
    panel.addEventListener('mousemove', updateCorner);
    panel.addEventListener('mouseleave', () => {
        if (drag) return;
        handles.forEach(h => h.classList.remove('show'));
        if (bar) bar.classList.remove('show');
        panel.style.cursor = '';
    });

    // 统一拖拽执行:缩放(对侧角固定)+ 顶部移动,全部以 left/top 定位;rAF 节流
    function applyDrag(e) {
        lastX = e.clientX; lastY = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(() => {
            const x = lastX, y = lastY;
            if (!drag) { raf = null; return; }
            // 拖动后统一改 left/top 定位,清除 CSS 的 right/bottom 锚定
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
            if (drag.dir === 'move') {
                const left = clamp(drag.left + (x - drag.sx), 4, Math.max(4, window.innerWidth - drag.w - 4));
                const top = clamp(drag.top + (y - drag.sy), 4, Math.max(4, window.innerHeight - drag.h - 4));
                panel.style.left = left + 'px';
                panel.style.top = top + 'px';
            } else {
                const dw = (drag.dir === 'br' || drag.dir === 'tr') ? (x - drag.sx) : (drag.sx - x);
                const dh = (drag.dir === 'br' || drag.dir === 'bl') ? (y - drag.sy) : (drag.sy - y);
                const w = clamp(drag.w + dw, MIN_W, window.innerWidth - 8);
                const h = clamp(drag.h + dh, MIN_H, window.innerHeight - 8);
                let left = drag.left, top = drag.top;
                if (drag.dir === 'tl' || drag.dir === 'bl') left = drag.right - w;
                if (drag.dir === 'tl' || drag.dir === 'tr') top = drag.bottom - h;
                left = clamp(left, 4, Math.max(4, window.innerWidth - w - 4));
                top = clamp(top, 4, Math.max(4, window.innerHeight - h - 4));
                panel.style.left = left + 'px';
                panel.style.top = top + 'px';
                panel.style.width = w + 'px';
                panel.style.height = h + 'px';
            }
            raf = null;
        });
    }
    function endDrag() {
        if (raf) cancelAnimationFrame(raf);
        raf = null;
        if (!drag) return;
        drag = null;
        document.body.classList.remove('ai-resizing');
        panel.style.cursor = '';
        saveAiPanelState();
    }
    document.addEventListener('pointermove', applyDrag);
    document.addEventListener('pointerup', endDrag);
    document.addEventListener('pointercancel', endDrag);

    // 四角缩放把手
    handles.forEach(h => {
        h.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            const r = panel.getBoundingClientRect();
            drag = { dir: h.dataset.dir, sx: e.clientX, sy: e.clientY, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
            document.body.classList.add('ai-resizing');
            handles.forEach(x => x.classList.remove('show'));
        });
    });

    // 顶部移动把手:拖动整窗
    if (bar) {
        bar.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            const r = panel.getBoundingClientRect();
            drag = { dir: 'move', sx: e.clientX, sy: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
            document.body.classList.add('ai-resizing');
        });
    }
}

// 悬浮球:长按 120ms 激活拖拽、激活瞬间对齐指针、反馈只加深投影绝不 scale;
// 单击切换面板;位置记忆在 localStorage('aiFabPos');
// 松手时距某边 ≤80px 自动吸附贴边,吸附后收成贴边齐平的半圆钮(悬停临时展开为胶囊);拖回中间则恢复胶囊形态
function initAiFab() {
    const fab = document.getElementById('aiFab');
    if (!fab) return;

    const SNAP_MARGIN = 0;      // 半圆钮齐平贴边,与边缘间距为 0
    const SNAP_THRESHOLD = 80;  // 距边缘小于该值时触发吸附
    const clamp = (v, lo, hi) => Math.min(Math.max(lo, v), Math.max(lo, hi));
    let curSnap = null;         // 当前吸附边,未吸附为 null

    // 贴边定位:edge = left/right 时 perp 为 top,edge = top/bottom 时 perp 为 left
    function applySnap(edge, perp) {
        const vw = window.innerWidth, vh = window.innerHeight;
        fab.classList.add('fab-snapped');
        fab.classList.remove('fab-snap-left', 'fab-snap-right', 'fab-snap-top', 'fab-snap-bottom');
        fab.classList.add('fab-snap-' + edge);
        fab.style.top = 'auto';
        fab.style.bottom = 'auto';
        fab.style.left = 'auto';
        fab.style.right = 'auto';
        const w = fab.offsetWidth, h = fab.offsetHeight;
        if (edge === 'left') {
            fab.style.left = SNAP_MARGIN + 'px';
            fab.style.top = clamp(perp, SNAP_MARGIN, vh - h - SNAP_MARGIN) + 'px';
        } else if (edge === 'right') {
            fab.style.right = SNAP_MARGIN + 'px';
            fab.style.top = clamp(perp, SNAP_MARGIN, vh - h - SNAP_MARGIN) + 'px';
        } else if (edge === 'top') {
            fab.style.top = SNAP_MARGIN + 'px';
            fab.style.left = clamp(perp, SNAP_MARGIN, vw - w - SNAP_MARGIN) + 'px';
        } else {
            fab.style.bottom = SNAP_MARGIN + 'px';
            fab.style.left = clamp(perp, SNAP_MARGIN, vw - w - SNAP_MARGIN) + 'px';
        }
        curSnap = edge;
    }

    // 恢复记忆位置(含吸附边)
    try {
        const st = JSON.parse(localStorage.getItem('aiFabPos') || 'null');
        if (st && typeof st.left === 'number' && typeof st.top === 'number') {
            const isSnap = ['left', 'right', 'top', 'bottom'].includes(st.snapped);
            if (isSnap) {
                applySnap(st.snapped, st.snapped === 'left' || st.snapped === 'right' ? st.top : st.left);
            } else {
                fab.style.left = st.left + 'px';
                fab.style.top = st.top + 'px';
                fab.style.right = 'auto';
                fab.style.bottom = 'auto';
            }
        }
    } catch { }

    let pressTimer = null, dragging = false, moved = false;
    let startX = 0, startY = 0, lastX = 0, lastY = 0, baseLeft = 0, baseTop = 0, raf = null;

    // 松手后的 FLIP 动画:先瞬时落到终态并回退视觉位置,再过渡归位
    function settleFab(first) {
        fab.style.transition = ''; // 恢复 CSS 过渡,供吸附态悬停展开动画使用
        const last = fab.getBoundingClientRect();
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        const sw = last.width ? first.width / last.width : 1;
        const sh = last.height ? first.height / last.height : 1;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sw - 1) < 0.005 && Math.abs(sh - 1) < 0.005) return;
        fab.style.transformOrigin = 'top left';
        fab.style.transform = `translate(${dx}px, ${dy}px) scale(${sw}, ${sh})`;
        fab.getBoundingClientRect(); // 强制回流,让反向 transform 先生效
        fab.classList.add('fab-settling');
        fab.style.transform = '';
        const done = (e) => {
            if (e && e.propertyName !== 'transform') return;
            fab.classList.remove('fab-settling');
            fab.removeEventListener('transitionend', done);
        };
        fab.addEventListener('transitionend', done);
        setTimeout(done, 350); // 兜底:动画被打断未触发 transitionend 时清理
    }

    fab.addEventListener('pointerdown', (e) => {
        // 中断未完成的吸附动画,以终态位置开始新一轮交互
        fab.classList.remove('fab-settling');
        fab.style.transform = '';
        startX = e.clientX; startY = e.clientY;
        moved = false;
        pressTimer = setTimeout(() => {
            dragging = true;
            fab.classList.add('fab-drag-arm');
            const r = fab.getBoundingClientRect();
            baseLeft = r.left; baseTop = r.top;
        }, 120);
    });

    window.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        if (Math.abs(e.clientX - startX) > 4 || Math.abs(e.clientY - startY) > 4) moved = true;
        lastX = e.clientX; lastY = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(() => {
            fab.style.left = (baseLeft + lastX - startX) + 'px';
            fab.style.top = (baseTop + lastY - startY) + 'px';
            fab.style.right = 'auto';
            fab.style.bottom = 'auto';
            raf = null;
        });
    });

    window.addEventListener('pointerup', () => {
        clearTimeout(pressTimer);
        if (!dragging) return;
        dragging = false;
        fab.classList.remove('fab-drag-arm');
        // 形态切换(收圆/展开)瞬时完成,视觉过渡交给 settleFab 的 FLIP 动画
        fab.style.transition = 'none';

        const r = fab.getBoundingClientRect();
        const vw = window.innerWidth, vh = window.innerHeight;
        const first = { left: r.left, top: r.top, width: r.width, height: r.height };

        // 距四边最近者优先;同距按 右 > 左 > 下 > 上 的次序取先者
        const cands = [
            ['right', vw - r.right],
            ['left', r.left],
            ['bottom', vh - r.bottom],
            ['top', r.top]
        ];
        let edge = null, dist = Infinity;
        for (const [name, d] of cands) if (d < dist) { dist = d; edge = name; }

        if (dist <= SNAP_THRESHOLD) {
            applySnap(edge, edge === 'left' || edge === 'right' ? r.top : r.left);
        } else {
            // 离开边缘:恢复完整胶囊形态,保持当前位置
            curSnap = null;
            fab.classList.remove('fab-snapped');
            fab.classList.remove('fab-snap-left', 'fab-snap-right', 'fab-snap-top', 'fab-snap-bottom');
            fab.style.left = r.left + 'px';
            fab.style.top = r.top + 'px';
            fab.style.right = 'auto';
            fab.style.bottom = 'auto';
        }

        const rr = fab.getBoundingClientRect();
        localStorage.setItem('aiFabPos', JSON.stringify({ left: rr.left, top: rr.top, snapped: curSnap }));

        settleFab(first);

        if (moved) {
            // 拖拽结束后的派生 click 应被吞掉,避免误开面板
            fab.dataset.suppress = '1';
            setTimeout(() => delete fab.dataset.suppress, 0);
        }
    });

    // 窗口尺寸变化时校正贴边球位置,避免滑出可视区
    window.addEventListener('resize', () => {
        if (!curSnap) return;
        const r = fab.getBoundingClientRect();
        if (curSnap === 'left' || curSnap === 'right') {
            fab.style.top = clamp(r.top, SNAP_MARGIN, window.innerHeight - r.height - SNAP_MARGIN) + 'px';
        } else {
            fab.style.left = clamp(r.left, SNAP_MARGIN, window.innerWidth - r.width - SNAP_MARGIN) + 'px';
        }
    });

    fab.addEventListener('click', () => {
        if (fab.dataset.suppress) return;
        toggleAiPanel();
    });
}

export function initAiPanel() {
    initAiFab();
    initAiPanelWindow();
    document.getElementById('closeAiPanelBtn')?.addEventListener('click', closeAiPanel);
}
