import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

type Side = 'left' | 'right';
type Placement = { side: Side; topRatio: number };
type Point = { left: number; top: number };

const STORAGE_KEY = 'agropulse-assistant-capsule';
const EDGE_GAP = 16;
const MIN_TOP = 82;
const RETRACT_DELAY = 240;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function loadPlacement(): Placement {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Placement>;
    if ((stored.side === 'left' || stored.side === 'right') && typeof stored.topRatio === 'number') {
      return { side: stored.side, topRatio: clamp(stored.topRatio, 0.12, 0.88) };
    }
  } catch { /* Keep the safe default when storage is unavailable or malformed. */ }
  return { side: 'right', topRatio: 0.72 };
}

export function AssistantCapsule({ onOpen }: { onOpen: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const retractTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoveredRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [placement, setPlacement] = useState<Placement>(loadPlacement);
  const [point, setPoint] = useState<Point | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [bounds, setBounds] = useState(() => ({ left: 0, right: window.innerWidth }));

  function cancelRetract() {
    if (retractTimerRef.current !== null) clearTimeout(retractTimerRef.current);
    retractTimerRef.current = null;
  }

  function reveal() {
    cancelRetract();
    setRevealed(true);
  }

  function scheduleRetract() {
    cancelRetract();
    retractTimerRef.current = setTimeout(() => {
      const hasFocus = document.activeElement === buttonRef.current;
      if (!hoveredRef.current && !hasFocus && !dragRef.current) setRevealed(false);
      retractTimerRef.current = null;
    }, RETRACT_DELAY);
  }

  useEffect(() => {
    const main = document.querySelector<HTMLElement>('.main-shell');
    const update = () => {
      const rect = main?.getBoundingClientRect();
      setBounds(rect && rect.width > 0 ? { left: rect.left, right: rect.right } : { left: 0, right: window.innerWidth });
    };
    update();
    const observer = main && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (main && observer) observer.observe(main);
    window.addEventListener('resize', update);
    return () => { observer?.disconnect(); window.removeEventListener('resize', update); };
  }, []);

  useEffect(() => () => cancelRetract(), []);

  const width = buttonRef.current?.offsetWidth || 184;
  const height = buttonRef.current?.offsetHeight || 52;
  const restingTop = clamp(placement.topRatio * window.innerHeight, MIN_TOP, window.innerHeight - height - 18);
  const restingLeft = placement.side === 'left' ? bounds.left + EDGE_GAP : bounds.right - width - EDGE_GAP;
  const visiblePoint = point ?? { left: restingLeft, top: restingTop };

  function move(clientX: number, clientY: number) {
    const drag = dragRef.current;
    if (!drag) return;
    if (Math.hypot(clientX - drag.startX, clientY - drag.startY) > 4) drag.moved = true;
    setPoint({
      left: clamp(clientX - drag.offsetX, bounds.left + EDGE_GAP, bounds.right - width - EDGE_GAP),
      top: clamp(clientY - drag.offsetY, MIN_TOP, window.innerHeight - height - 18),
    });
  }

  function finish(clientX: number, clientY: number, pointerId: number) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    move(clientX, clientY);
    const top = clamp(clientY - drag.offsetY, MIN_TOP, window.innerHeight - height - 18);
    const next: Placement = {
      side: clientX < (bounds.left + bounds.right) / 2 ? 'left' : 'right',
      topRatio: top / window.innerHeight,
    };
    setPlacement(next);
    setPoint(null);
    suppressClick.current = drag.moved;
    dragRef.current = null;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Dragging still works without persistence. */ }
    if (buttonRef.current?.hasPointerCapture?.(pointerId)) buttonRef.current.releasePointerCapture(pointerId);
  }

  return <button
    ref={buttonRef}
    className={`assistant-capsule ${revealed ? 'is-revealed' : ''} ${point ? 'is-dragging' : ''}`}
    style={{ left: visiblePoint.left, top: visiblePoint.top }}
    data-side={placement.side}
    data-revealed={revealed || Boolean(point)}
    aria-label="打开 AI 农事助手"
    title="悬浮展开，拖动后吸附边缘，点击打开农事助手"
    onMouseEnter={() => { hoveredRef.current = true; reveal(); }}
    onMouseLeave={() => { hoveredRef.current = false; scheduleRetract(); }}
    onFocus={reveal}
    onBlur={scheduleRetract}
    onPointerDown={event => {
      reveal();
      const rect = event.currentTarget.getBoundingClientRect();
      dragRef.current = {
        pointerId: event.pointerId,
        offsetX: event.clientX - (rect.width ? rect.left : visiblePoint.left),
        offsetY: event.clientY - (rect.height ? rect.top : visiblePoint.top),
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
      setPoint(visiblePoint);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={event => { if (dragRef.current?.pointerId === event.pointerId) move(event.clientX, event.clientY); }}
    onPointerUp={event => finish(event.clientX, event.clientY, event.pointerId)}
    onPointerCancel={event => finish(event.clientX, event.clientY, event.pointerId)}
    onClick={event => {
      if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); return; }
      onOpen();
    }}
  >
    <span className="capsule-icon"><Sparkles size={18} /></span>
    <span><strong>农事助手</strong><small>让数据变成行动</small></span>
  </button>;
}
