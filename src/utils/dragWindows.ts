// Windows can be dragged by their title bar, like on a desktop.
const PHONE_WIDTH = 720;
// How much of a window always stays on the screen, so it can be grabbed again.
const KEEP_VISIBLE = { x: 120, y: 44 };

type Offset = { x: number, y: number };

// A page re-renders its window, but the <section> around it stays: that is
// what moves. Pop-up windows have no such wrapper and move themselves.
const offsets = new WeakMap<HTMLElement, Offset>();

const getMovable = (windowElement: HTMLElement) => (
    windowElement.closest('#app > section') as HTMLElement | null
) ?? windowElement;

const isFixedInPlace = (windowElement: HTMLElement) => windowElement.matches('.chat_maximized, .window_maximized')
    || window.innerWidth <= PHONE_WIDTH
    || window.matchMedia('(display-mode: standalone)').matches;

const startDrag = (event: PointerEvent) => {
    const target = event.target as HTMLElement;
    const titlebar = target.closest('.window__titlebar') as HTMLElement | null;
    // The buttons of the title bar are for clicking, not for dragging.
    if (!titlebar || event.button !== 0 || target.closest('button')) {
        return;
    }
    const windowElement = titlebar.closest('.window') as HTMLElement;
    if (isFixedInPlace(windowElement)) {
        return;
    }

    const movable = getMovable(windowElement);
    const start = offsets.get(movable) ?? { x: 0, y: 0 };
    const box = titlebar.getBoundingClientRect();
    // How far the title bar may travel from where it is now.
    const limits = {
        left: KEEP_VISIBLE.x - box.right,
        right: window.innerWidth - KEEP_VISIBLE.x - box.left,
        up: -box.top,
        down: window.innerHeight - KEEP_VISIBLE.y - box.top,
    };

    const move = (moveEvent: PointerEvent) => {
        const dx = Math.min(Math.max(moveEvent.clientX - event.clientX, limits.left), limits.right);
        const dy = Math.min(Math.max(moveEvent.clientY - event.clientY, limits.up), limits.down);
        const offset = { x: start.x + dx, y: start.y + dy };
        offsets.set(movable, offset);
        movable.style.transform = `translate(${offset.x}px, ${offset.y}px)`;
    };
    const stop = () => {
        document.body.classList.remove('is-dragging-window');
        titlebar.removeEventListener('pointermove', move);
        titlebar.removeEventListener('pointerup', stop);
        titlebar.removeEventListener('pointercancel', stop);
    };

    event.preventDefault();
    titlebar.setPointerCapture(event.pointerId);
    document.body.classList.add('is-dragging-window', 'has-dragged-window');
    titlebar.addEventListener('pointermove', move);
    titlebar.addEventListener('pointerup', stop);
    titlebar.addEventListener('pointercancel', stop);
};

export const enableWindowDragging = () => {
    document.addEventListener('pointerdown', startDrag);
};
