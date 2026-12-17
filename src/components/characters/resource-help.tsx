"use client";

import { Info, X } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { Markdown } from "@/components/ui/markdown";
import { RESOURCE_BLOCK, RESOURCE_RULE } from "@/lib/rules/playtest";

export function ResourceWarning() {
  return <div className="sw-resource-warning">
    <strong>{RESOURCE_BLOCK.title}</strong>
    <p><Markdown inline>{RESOURCE_RULE.replace("Do not use these counters as spell slots.", "**$&**")}</Markdown></p>
    <nav aria-label="Custom resource guidance">
      {RESOURCE_BLOCK.links?.map(link => <a key={link.url} target="_blank" rel="noopener noreferrer" href={link.url}>{link.title}</a>)}
    </nav>
  </div>;
}

/** Keep the panel next to its trigger in the tab order. The browser top layer
 * lets it escape a scrolling drawer without moving links out of reach. */
export function ResourceHelp() {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const delay = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancelDelay() { if (delay.current !== null) clearTimeout(delay.current); }
  function show() { cancelDelay(); setOpen(true); }
  const dismiss = useCallback((restore = false) => {
    cancelDelay();
    pinned.current = false;
    if (restore) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);
  function leave() {
    cancelDelay();
    delay.current = setTimeout(() => {
      if (!pinned.current && !container.current?.contains(document.activeElement)) dismiss();
    }, 200);
  }
  useLayoutEffect(() => {
    const button = trigger.current;
    const element = panel.current;
    if (!open || !button || !element) return;
    element.showPopover?.();
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      const above = anchor.top - bounds.height - 6;
      const below = anchor.bottom + 6;
      element.style.left = `${Math.max(10, Math.min(anchor.left, window.innerWidth - bounds.width - 10))}px`;
      element.style.top = `${Math.max(10, above >= 10 ? above : Math.min(below, window.innerHeight - bounds.height - 10))}px`;
    };
    place();
    const outside = (event: Event) => { if (!container.current?.contains(event.target as Node)) dismiss(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss(container.current?.contains(document.activeElement));
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", escape, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelDelay();
      element.hidePopover?.();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, dismiss]);
  return <div className="sw-resource-help" ref={container}
    onPointerEnter={event => { if (event.pointerType === "mouse") show(); }} onPointerLeave={leave}>
    <button type="button" className="v12-metal-button sw-resource-icon" ref={trigger}
      aria-label="About custom resources" aria-controls={panelId} aria-expanded={open} onFocus={show}
      onClick={() => { if (pinned.current) dismiss(); else { pinned.current = true; show(); } }}>
      <Info aria-hidden="true" size={17} />
    </button>
    {open && <aside popover="manual" id={panelId} className="sw-resource-popover" ref={panel}
      aria-label="Optional rule for custom resources" onPointerEnter={cancelDelay} onPointerLeave={leave}>
      <button type="button" aria-label="Close resource guidance" className="v12-metal-button sw-resource-icon" onClick={() => dismiss(true)}><X size={16} aria-hidden="true" /></button>
      <ResourceWarning />
      <p>{RESOURCE_BLOCK.example}</p>
    </aside>}
  </div>;
}
