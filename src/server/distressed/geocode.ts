/**
 * Lazy geocoder for distressed listings (suburb-level coordinates for the map view).
 *
 * Uses OpenStreetMap Nominatim, which allows at most one request per second and needs an
 * identifying User-Agent. Each run resolves a small batch and shares one lookup between
 * listings in the same suburb, so a daily run stays well inside the policy.
 */

import { db } from "~/server/db";

const UA = "Investprop distressed-finder geocoder (support@investprop.io)";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function lookup(query: string): Promise<{ lat: number; lon: number } | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=za&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  const rows = (await res.json()) as { lat?: string; lon?: string }[];
  const first = rows?.[0];
  if (!first?.lat || !first?.lon) return null;
  const lat = Number(first.lat);
  const lon = Number(first.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

export async function geocodeListingsBatch(limit = 25): Promise<{ resolved: number; skipped: number; lookups: number }> {
  const todo = await db.distressedListing.findMany({
    where: { status: { in: ["ACTIVE", "WATCHED"] }, latitude: null, city: { not: "Unknown" } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, suburb: true, city: true, province: true },
  });

  const cache = new Map<string, { lat: number; lon: number } | null>();
  let lookups = 0;
  let resolved = 0;
  let skipped = 0;

  for (const l of todo) {
    const key = `${l.suburb ?? ""}|${l.city}|${l.province}`.toLowerCase();
    if (!cache.has(key)) {
      if (lookups >= limit) {
        skipped++;
        continue;
      }
      if (lookups > 0) await sleep(1100);
      lookups++;
      const q = [l.suburb, l.city, l.province, "South Africa"].filter(Boolean).join(", ");
      let hit = await lookup(q).catch(() => null);
      if (!hit && l.suburb) {
        await sleep(1100);
        hit = await lookup([l.city, l.province, "South Africa"].join(", ")).catch(() => null);
      }
      cache.set(key, hit);
    }
    const coords = cache.get(key);
    if (!coords) {
      skipped++;
      continue;
    }
    await db.distressedListing.update({ where: { id: l.id }, data: { latitude: coords.lat, longitude: coords.lon } });
    resolved++;
  }
  return { resolved, skipped, lookups };
}
