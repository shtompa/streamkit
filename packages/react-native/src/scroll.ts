export type NativeScrollEventLike = {
  nativeEvent: {
    contentOffset: { y: number };
    contentSize: { height: number };
    layoutMeasurement: { height: number };
  };
};

export type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

/**
 * Converts a React Native `ScrollView`/`FlatList` `onScroll` event into
 * normalized scroll metrics shared across StreamKit controllers.
 */
export function toScrollMetrics(event: NativeScrollEventLike): ScrollMetrics {
  return {
    scrollTop: event.nativeEvent.contentOffset.y,
    scrollHeight: event.nativeEvent.contentSize.height,
    clientHeight: event.nativeEvent.layoutMeasurement.height,
  };
}

export type NativeSmartScrollController = {
  isPinned(): boolean;
  onScroll(event: NativeScrollEventLike): boolean;
  pinToBottom(): void;
  unpin(): void;
  reset(): void;
};

/**
 * Pure smart auto-scroll state machine tailored for React Native `ScrollView` / `FlatList`.
 * Yields immediately when the user scrolls up and re-pins when within `threshold` dp of bottom.
 */
export function createNativeSmartScrollController(threshold = 48): NativeSmartScrollController {
  let pinned = true;
  let lastY: number | null = null;

  const isNearBottom = (m: ScrollMetrics): boolean =>
    m.scrollHeight - m.scrollTop - m.clientHeight <= threshold;

  return {
    isPinned: () => pinned,

    onScroll(event: NativeScrollEventLike): boolean {
      const m = toScrollMetrics(event);
      const scrolledUp = lastY !== null && m.scrollTop < lastY - 1;
      lastY = m.scrollTop;

      if (scrolledUp) {
        pinned = false;
      } else if (isNearBottom(m)) {
        pinned = true;
      } else {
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
      lastY = null;
    },
  };
}

/**
 * Returns a stable FlatList `keyExtractor` keyed by `StreamBlock.id`.
 */
export function streamBlockKeyExtractor(block: { id: string }): string {
  return block.id;
}
