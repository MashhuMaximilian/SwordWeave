import { z } from "zod";
import type { PlayOverrides } from "./model";

export const resourceLimits = { name: 80, source: 160, note: 3000, links: 32 } as const;
export const resourceField = (id: string) => `resource:${id}`;
export const isResourceField = (field: string) => field.startsWith("resource:");
const line = (max: number) => z.string().max(max).regex(/^[^\r\n\u0000]+$/).refine(value => value.trim().length > 0);
const amount = z.number().int().nonnegative();

/** Local keys only. They are never fetched or used to grant access to another entity.
 * A pinned play copy includes the saved version. Stacked items identify a particular unit. */
const linkSchema = z.string().max(230).regex(/^(?:(?:primitive|capability|effect):[a-zA-Z0-9_-]{1,100}(?::[a-zA-Z0-9_-]{1,100})?|item:[a-zA-Z0-9_-]{1,100}(?::[a-zA-Z0-9_-]{1,100})?#[1-9]\d{0,15})$/);
export const resourceValueSchema = z.object({
  name: line(resourceLimits.name),
  current: amount,
  maximum: amount.optional(),
  source: line(resourceLimits.source).optional(),
  note: z.string().max(resourceLimits.note).regex(/^[^\u0000]*$/).optional(),
  links: z.array(linkSchema).max(resourceLimits.links).refine(links => new Set(links).size === links.length).default([]),
}).strict().refine(value => value.maximum === undefined || value.current <= value.maximum, {
  message: "Current value exceeds the maximum.", path: ["current"],
});
export type ResourceValue = z.infer<typeof resourceValueSchema>;
export type PlayResource = ResourceValue & { id: string };

export function parseResource(field: string, value: unknown): PlayResource | null {
  if (!isResourceField(field)) return null;
  const id = field.slice("resource:".length);
  if (!z.uuid().safeParse(id).success) return null;
  const parsed = resourceValueSchema.safeParse(value);
  return parsed.success ? { id, ...parsed.data } : null;
}

export function readResources(overrides: PlayOverrides): PlayResource[] {
  return Object.entries(overrides).flatMap(([field, value]) => parseResource(field, value) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function resourceChange({ id, ...value }: PlayResource) {
  return { field: resourceField(id), value: resourceValueSchema.parse(value) };
}

export function resourceAmount({ current, maximum }: ResourceValue) {
  return maximum === undefined ? String(current) : `${current} / ${maximum}`;
}

export function resourceControl(maximum?: number): "checkbox" | "circles" | "number" {
  if (maximum === 1) return "checkbox";
  if (maximum !== undefined && maximum >= 2 && maximum <= 10) return "circles";
  return "number";
}
