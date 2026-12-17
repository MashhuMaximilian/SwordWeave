"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Shared composition cards are also used in the public Library. Keep them free
 * of play-session code until an authorized sheet supplies the controls. */
export const LinkedResourceContext = createContext<{
  render: (targetKey: string, adjustOnly?: boolean) => ReactNode;
  preview: (targetKey: string) => ReactNode;
  label: (link: string) => string | undefined;
} | null>(null);

export function LinkedResources({ targetKey, adjustOnly }: { targetKey: string; adjustOnly?: boolean }) {
  return useContext(LinkedResourceContext)?.render(targetKey, adjustOnly) ?? null;
}

export function usePreviewResources() {
  return useContext(LinkedResourceContext)?.preview;
}
