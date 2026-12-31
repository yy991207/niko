import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useThemeStore } from "@renderer/stores/useThemeStore";

interface UseDockListOptions {
  /** 指针正下方条目的最大缩放倍数 */
  max?: number;
  /** 远离指针条目的回缩倍数（形成景深） */
  base?: number;
  /** 影响半径，单位为「行数」：越大，相邻条目放大越明显 */
  sigmaRow?: number;
  /** 排列方向：y 为纵向列表，x 为横向标签栏 */
  axis?: "y" | "x";
  /** 横向模式下按像素计算的影响半径（标签宽度不一，不宜按序号） */
  sigmaPx?: number;
  /** 最远处的不透明度 */
  minOpacity?: number;
  /** single：只放大指针所在的那一项；dock：选中项最大、相邻项递减并带景深 */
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
 * dock 模式（默认）：指针所在行放大最大，相邻行按行距递减、远处略微回缩形成景深，形似 macOS 程序坞。
 * single 模式：只放大指针所在的那一项。
 * 行位置用 offsetTop 读取，不受 transform 影响，避免缩放反馈导致的抖动。
 */
export function useDockList({
  max = 1.08,
  base = 0.96,
  sigmaRow = 1.15,
  minOpacity = 0.7,
  axis = "y",
  sigmaPx = 110,
  mode = "dock",
}: UseDockListOptions = {}): DockListController {
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemEls = useRef<Array<HTMLElement | null>>([]);
  const callbackCache = useRef(
    new Map<number, (el: HTMLElement | null) => void>(),
  );
  // 全局开关：订阅只为触发重渲染，事件回调里实时读根元素标记，避免闭包拿到旧值
  const dockEffect = useThemeStore((state) => state.dockEffect);
  const [hovering, setHovering] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [scales, setScales] = useState<number[]>([]);

  // 实时读取全局开关：直接看根元素标记，切换后下一次指针事件立刻生效
  const dockEnabled = useCallback((): boolean => {
    if (!dockEffect) return false;
    return document.documentElement.dataset.dock === "1";
  }, [dockEffect]);

  const reset = useCallback((): void => {
    setHovering(false);
    setActiveIndex(null);
    setScales([]);
  }, []);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (!dockEnabled()) return;
      const container = listRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const horizontal = axis === "x";
      const pos = horizontal
        ? event.clientX - rect.left
        : event.clientY - rect.top;
      // 沿 offsetParent 链累加到列表容器：Radix 弹层 / ScrollArea 里条目可能不是直接子元素，
      // 直接用 offsetTop 会算错基准；只读布局偏移，不受缩放 transform 影响
      const startOf = (el: HTMLElement): number => {
        let node: HTMLElement | null = el;
        let offset = 0;
        while (node && node !== container) {
          offset += horizontal ? node.offsetLeft : node.offsetTop;
          node = node.offsetParent as HTMLElement | null;
        }
        return offset;
      };
      const sizeOf = (el: HTMLElement): number =>
        horizontal ? el.offsetWidth : el.offsetHeight;
      const els = itemEls.current;
      setHovering(true);

      if (mode === "single") {
        // 命中指针所在条目；落在间隙时取最近的一项
        let hit = -1;
        let nearest = -1;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (let i = 0; i < els.length; i += 1) {
          const el = els[i];
          if (!el) continue;
          const start = startOf(el);
          const end = start + sizeOf(el);
          if (pos >= start && pos <= end) hit = i;
          const distance = Math.abs(pos - (start + sizeOf(el) / 2));
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearest = i;
          }
        }
        const nextIndex = hit >= 0 ? hit : nearest;
        setActiveIndex((prev) => (prev === nextIndex ? prev : nextIndex));
        setScales((prev) => (prev.length ? [] : prev));
        return;
      }

      const first = els[0];
      if (!first) return;
      const next: number[] = [];

      if (horizontal) {
        // 横向标签宽度不一，按各标签中线到指针的像素距离做高斯衰减
        for (let i = 0; i < els.length; i += 1) {
          const el = els[i];
          if (!el) {
            next.push(1);
            continue;
          }
          const center = startOf(el) + sizeOf(el) / 2;
          const distance = Math.abs(center - pos);
          next.push(
            base + (max - base) * Math.exp(-((distance / sigmaPx) ** 2)),
          );
        }
      } else {
        // 纵向列表：以首行中线为基准算出指针所在行号（可带小数），按行距衰减
        const firstStart = startOf(first);
        const second = els[1];
        const pitch =
          second && els.length > 1
            ? startOf(second) - firstStart
            : first.offsetHeight || 1;
        const rowFloat =
          (pos - (firstStart + first.offsetHeight / 2)) / (pitch || 1);
        for (let i = 0; i < els.length; i += 1) {
          const distance = Math.abs(i - rowFloat);
          next.push(
            base + (max - base) * Math.exp(-((distance / sigmaRow) ** 2)),
          );
        }
      }
      setScales(next);
    },
    [dockEnabled, mode, max, base, sigmaRow, axis, sigmaPx],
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
      if (!dockEnabled()) return undefined;

      if (mode === "single") {
        // 始终保留固定缩放原点：取消选中时若同时移除 transformOrigin，
        // 浏览器切回默认原点再缩放，会出现条目先偏移再回正的闪动；横向标签从中心缩放更稳
        const origin = axis === "x" ? "center" : "left center";
        if (index !== activeIndex || !hovering) {
          return { transformOrigin: origin };
        }
        return {
          transform: `scale(${max})`,
          transformOrigin: origin,
          zIndex: 50,
        };
      }

      if (!hovering) return undefined;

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
    [dockEnabled, hovering, mode, activeIndex, max, scales, base, minOpacity, axis],
  );

  return {
    listRef,
    registerItem,
    containerHandlers: { onPointerMove, onPointerLeave: reset },
    itemStyle,
    reset,
  };
}
