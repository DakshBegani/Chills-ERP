"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Renders a full-screen overlay into <body>.
 *
 * `position: fixed` is only relative to the viewport while no ancestor has a
 * transform, filter or backdrop-filter — any of those makes the ancestor a
 * containing block, and a "fixed" backdrop then sizes itself to that ancestor
 * instead. On a long page that pushes a centred dialog far below the fold,
 * which is exactly how the QR scanner went missing.
 *
 * Portalling to <body> puts the overlay outside every such ancestor, so it
 * cannot be re-broken by an animation or effect added anywhere up the tree.
 */
export function Overlay({ children, lockScroll = true }: { children: React.ReactNode; lockScroll?: boolean }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!lockScroll || !mounted) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [lockScroll, mounted]);

  // Portals need a DOM target, so nothing renders during SSR.
  if (!mounted) return null;

  return createPortal(children, document.body);
}
