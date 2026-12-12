"use client";

import { useState, useRef, useCallback } from "react";

export type PullToRefreshState = "idle" | "pulling" | "ready" | "refreshing";

export interface UsePullToRefreshOptions {
  /** Acción asíncrona o síncrona a ejecutar al soltar en estado listo */
  onRefresh: () => Promise<void> | void;
  /** Distancia en px requerida para disparar la actualización (por defecto: 64) */
  threshold?: number;
  /** Distancia máxima de desplazamiento visual con amortiguación (por defecto: 120) */
  maxPullDistance?: number;
  /** Deshabilita los gestos touch */
  disabled?: boolean;
  /** Estado de refresco controlado externamente */
  isRefreshing?: boolean;
}

export interface UsePullToRefreshReturn {
  pullDistance: number;
  state: PullToRefreshState;
  isRefreshing: boolean;
  /** Progreso de 0 a 1 respecto al threshold */
  progress: number;
  handlers: {
    onTouchStart: (e: React.TouchEvent) => void;
    onTouchMove: (e: React.TouchEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
  triggerRefresh: () => Promise<void>;
}

export function usePullToRefresh({
  onRefresh,
  threshold = 64,
  maxPullDistance = 120,
  disabled = false,
  isRefreshing: controlledRefreshing,
}: UsePullToRefreshOptions): UsePullToRefreshReturn {
  const [internalRefreshing, setInternalRefreshing] = useState(false);
  const isRefreshing = controlledRefreshing !== undefined ? controlledRefreshing : internalRefreshing;

  const [distance, setPullDistance] = useState(0);
  const [gesture, setState] = useState<PullToRefreshState>("idle");
  const pullDistance = isRefreshing ? threshold : distance;
  const state = isRefreshing ? "refreshing" : gesture;

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const isPullingRef = useRef(false);

  const triggerRefresh = useCallback(async () => {
    if (disabled || isRefreshing) return;
    try {
      setState("refreshing");
      setPullDistance(threshold);
      if (controlledRefreshing === undefined) {
        setInternalRefreshing(true);
      }
      await onRefresh();
    } finally {
      if (controlledRefreshing === undefined) {
        setInternalRefreshing(false);
      }
      setState("idle");
      setPullDistance(0);
    }
  }, [disabled, isRefreshing, onRefresh, threshold, controlledRefreshing]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (disabled || isRefreshing) return;

      // En un shell con scroll propio, window.scrollY sigue en cero incluso a mitad de la lista.
      let container: Element | null = e.currentTarget;
      while (container && container.scrollTop <= 0) container = container.parentElement;
      if (container || e.touches.length !== 1 || (typeof window !== "undefined" && window.scrollY > 0)) {
        isPullingRef.current = false;
        startYRef.current = null;
        startXRef.current = null;
        setPullDistance(0);
        setState("idle");
        return;
      }

      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      isPullingRef.current = true;
    },
    [disabled, isRefreshing]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (disabled || isRefreshing || !isPullingRef.current || startYRef.current === null || startXRef.current === null) {
        return;
      }

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;

      const deltaY = currentY - startYRef.current;
      const deltaX = Math.abs(currentX - startXRef.current);

      // Un desplazamiento de la grilla no se convierte en recarga al desviar el dedo.
      if (deltaX > 8 && deltaX >= Math.abs(deltaY)) {
        isPullingRef.current = false;
        setPullDistance(0);
        setState("idle");
        return;
      }

      // Si el usuario desplaza hacia abajo y predomina el movimiento vertical sobre el horizontal
      if (deltaY > 0 && deltaY > deltaX) {
        // Amortiguación: resistencia elástica de 0.5 limitada a maxPullDistance
        const damped = Math.min(deltaY * 0.5, maxPullDistance);
        setPullDistance(damped);

        if (damped >= threshold) {
          setState("ready");
        } else {
          setState("pulling");
        }
      } else if (deltaY <= 0) {
        setPullDistance(0);
        setState("idle");
      }
    },
    [disabled, isRefreshing, maxPullDistance, threshold]
  );

  const resetPull = useCallback(() => {
    isPullingRef.current = false;
    startYRef.current = null;
    startXRef.current = null;
  }, []);

  const onTouchEnd = useCallback(async () => {
    if (disabled || isRefreshing || !isPullingRef.current) {
      resetPull();
      return;
    }

    resetPull();

    if (state === "ready" || pullDistance >= threshold) {
      await triggerRefresh();
    } else {
      setState("idle");
      setPullDistance(0);
    }
  }, [disabled, isRefreshing, state, pullDistance, threshold, triggerRefresh, resetPull]);

  const onTouchCancel = useCallback(() => {
    resetPull();
    if (!isRefreshing) {
      setState("idle");
      setPullDistance(0);
    }
  }, [resetPull, isRefreshing]);

  const progress = Math.min(Math.max(pullDistance / threshold, 0), 1);

  return {
    pullDistance,
    state,
    isRefreshing,
    progress,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
    triggerRefresh,
  };
}
