import type { StreamBlock, StreamSnapshot } from "@streamkit/core";

export type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

/**
 * Returns true when the scroll container is within `threshold` pixels of the bottom.
 */
export function isNearBottom(metrics: ScrollMetrics, threshold = 48): boolean {
  const distanceFromBottom = metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distanceFromBottom <= threshold;
}

export type SmartScrollController = {
  /** Whether auto-scroll should currently follow new streaming tokens. */
  isPinned(): boolean;
  /** Call from the scroll container's `onScroll` handler. */
  onScroll(metrics: ScrollMetrics): boolean;
  /** Re-pin auto-scroll to the bottom (e.g., when user clicks "Jump to latest"). */
  pinToBottom(): void;
  /** Unpin auto-scroll immediately. */
  unpin(): void;
  /** Reset controller state for a new message/thread. */
  reset(): void;
};

/**
 * Pure state machine for smart auto-scroll:
 * - Yields immediately when the user scrolls upward away from the bottom.
 * - Resumes following automatically once the user scrolls back within `threshold` px.
 */
export function createSmartScrollController(threshold = 48): SmartScrollController {
  let pinned = true;
  let lastScrollTop: number | null = null;

  return {
    isPinned: () => pinned,

    onScroll(metrics: ScrollMetrics): boolean {
      const scrolledUp = lastScrollTop !== null && metrics.scrollTop < lastScrollTop - 1;
      lastScrollTop = metrics.scrollTop;

      if (scrolledUp) {
        pinned = false;
      } else if (isNearBottom(metrics, threshold)) {
        pinned = true;
      } else if (!isNearBottom(metrics, threshold)) {
        pinned = false;
      }
      return pinned;
    },

    pinToBottom(): void {
      pinned = true;
    },

    unpin(): void {
      pinned = false;
    },

    reset(): void {
      pinned = true;
      lastScrollTop = null;
    },
  };
}

export type ThinkingState = {
  isOpen: boolean;
  elapsedMs: number;
  isThinking: boolean;
};

export type ThinkingController = {
  getState(): ThinkingState;
  start(): ThinkingState;
  stop(): ThinkingState;
  toggle(): ThinkingState;
  setOpen(open: boolean): ThinkingState;
  reset(): ThinkingState;
};

/**
 * Pure state controller for collapsible `<think>` reasoning traces with duration tracking.
 */
export function createThinkingController(
  defaultOpen = false,
  now: () => number = () => Date.now(),
): ThinkingController {
  let isOpen = defaultOpen;
  let isThinking = false;
  let startedAt: number | null = null;
  let elapsedMs = 0;

  const getState = (): ThinkingState => ({
    isOpen,
    isThinking,
    elapsedMs: isThinking && startedAt !== null ? elapsedMs + (now() - startedAt) : elapsedMs,
  });

  return {
    getState,

    start(): ThinkingState {
      if (!isThinking) {
        isThinking = true;
        startedAt = now();
      }
      return getState();
    },

    stop(): ThinkingState {
      if (isThinking && startedAt !== null) {
        elapsedMs += now() - startedAt;
        startedAt = null;
        isThinking = false;
      }
      return getState();
    },

    toggle(): ThinkingState {
      isOpen = !isOpen;
      return getState();
    },

    setOpen(open: boolean): ThinkingState {
      isOpen = open;
      return getState();
    },

    reset(): ThinkingState {
      isOpen = defaultOpen;
      isThinking = false;
      startedAt = null;
      elapsedMs = 0;
      return getState();
    },
  };
}

/**
 * Splits a `StreamSnapshot` into immutable frozen blocks and trailing active blocks.
 * Frozen blocks keep identical object references across pushes for `React.memo`.
 */
export function splitSnapshotBlocks(snapshot: StreamSnapshot): {
  frozen: StreamBlock[];
  active: StreamBlock[];
} {
  return {
    frozen: snapshot.blocks.slice(0, snapshot.frozenCount),
    active: snapshot.blocks.slice(snapshot.frozenCount),
  };
}
