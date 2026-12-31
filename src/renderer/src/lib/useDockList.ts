import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

interface UseDockListOptions {
  /** 指针正下方条目的最大缩放倍数 */
  max?: number;
  /** dock 模式下远离指针条目的回缩倍数（形成景深） */
  base?: number;
  /** dock 模式的影响半径：越大，被放大的相邻条目越多 */
  sigma?: number;
  /** dock 模式最远处的不透明度 */
  minOpacity?: number;
  /** single：只放大指针所在的那一项；dock：按距离放大相邻多项并带景深 */
  mode?: "single" | "dock";
}

export interface DockListController {
  listRef: RefObject<HTMLDivElement | null>;
  /** 取稳定的 ref 回调，供每个条目挂到元素上 */
  registerItem: (index: number) => (el: HTMLElement | null) => void;
  /** 挂到列表容器上，监听指针移动与离开 */
  containerHandlers: {
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerLeave: () => void;
  };
  /** 每个条目按索引取内联样式（缩放/透明度/层级），无悬停时不返回样式 */
  itemStyle: (index: number) => CSSProperties | undefined;
  /** 指针离开或列表收起时归位 */
  reset: () => void;
}

/**
 * 列表项的悬停放大效果。
 * single 模式只放大指针命中的那一项，响应直接、跟手；dock 模式按指针距离放大相邻多项并带景深。
 * 行位置用 offsetTop 读取，不受 transform 影响，避免缩放反馈导致的抖动。
 */
export function useDockList({
  max = 1.07,
  base = 0.95,
  sigma = 65,
  minOpacity = 0.55,
  mode = "single",
}: UseDockListOptions = {}): DockListController {
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemEls = useRef<Array<HTMLElement | null>>([]);
  const callbackCache = useRef(
    new Map<number, (el: HTMLElement | null) => void>(),
  );
  const [hovering, setHovering] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scales, setScales] = useState<number[]>([]);

  const reset = useCallback((): void => {
    setHovering(false);
    setActiveIndex(null);
    setScales([]);
  }, []);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      const container = listRef.current;
      if (!container) return;
      const y = event.clientY - container.getBoundingClientRect().top;
      const els = itemEls.current;
      setHovering(true);

      if (mode === "single") {
        // 命中指针所在行；落在行间空隙时取最近的一行
        let hit = -1;
        let nearest = -1;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (let i = 0; i < els.length; i += 1) {
          const el = els[i];
          if (!el) continue;
          const top = el.offsetTop;
          const bottom = top + el.offsetHeight;
          if (y >= top && y <= bottom) hit = i;
          const distance = Math.abs(y - (top + el.offsetHeight / 2));
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearest = i;
          }
        }
        setActiveIndex(hit >= 0 ? hit : nearest);
        setScales([]);
        return;
      }

      const next: number[] = [];
      for (let i = 0; i < els.length; i += 1) {
        const el = els[i];
        if (!el) {
          next.push(1);
          continue;
        }
        const center = el.offsetTop + el.offsetHeight / 2;
        const distance = Math.abs(y - center);
        next.push(base + (max - base) * Math.exp(-((distance / sigma) ** 2)));
      }
      setScales(next);
    },
    [mode, max, base, sigma],
  );

  const registerItem = useCallback((index: number) => {
    const cached = callbackCache.current.get(index);
    if (cached) return cached;
    const callback = (el: HTMLElement | null): void => {
      itemEls.current[index] = el;
    };
    callbackCache.current.set(index, callback);
    return callback;
  }, []);

  const itemStyle = useCallback(
    (index: number): CSSProperties | undefined => {
      if (!hovering) return undefined;

      if (mode === "single") {
        if (index !== activeIndex) return undefined;
        return { transform: `scale(${max})`, zIndex: 50 };
      }

      const scale = scales[index] ?? 1;
      if (scale === 1) return undefined;
      return {
        transform: `scale(${scale})`,
        opacity: Math.min(
          1,
          minOpacity + ((scale - base) / (max - base)) * (1 - minOpacity),
        ),
        zIndex: Math.round(scale * 100),
      };
    },
    [hovering, mode, activeIndex, max, scales, base, minOpacity],
  );

  return {
    listRef,
    registerItem,
    containerHandlers: { onPointerMove, onPointerLeave: reset },
    itemStyle,
    reset,
  };
}
