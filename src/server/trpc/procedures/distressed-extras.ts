/**
 * Distressed Property Finder - subscriber workflow extras.
 *
 * Saved searches (with their own alerts), a personal deal tracker (stage, notes, own max bid),
 * an auction calendar, a vision check of the listing photo, and a source-health view for staff.
 * All subscriber procedures require the same DISTRESSED_FULL_ACCESS entitlement as browsing.
 */

import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { generateText } from "ai";
import { db } from "~/server/db";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser, requireRole } from "~/server/trpc/auth-helpers";
import { userHasFeature } from "~/server/subscriptions/subscription-service";
import { getModel, getModelId, runAIWithGuard, safeParseJson } from "~/server/ai/client";
import { isSafeFetchTarget } from "~/server/scrapers/distressed-property-scraper";

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/** Listing hosts often block the AI provider's fetcher, so download the photo ourselves (public hosts only). */
async function downloadListingPhoto(url: string): Promise<{ data: Uint8Array; mimeType: string }> {
  if (!isSafeFetchTarget(url)) throw new TRPCError({ code: "BAD_REQUEST", message: "This listing photo cannot be checked." });
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; InvestpropBot/1.0)", Accept: "image/*" },
    signal: AbortSignal.timeout(15_000),
  });
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The listing photo could not be loaded." });
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength === 0 || buf.byteLength > MAX_PHOTO_BYTES) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The listing photo is unusable (empty or too large)." });
  }
  return { data: buf, mimeType: type };
}

const GRADES = ["A", "B", "C", "D", "E"] as const;
const STAGES = ["INTERESTED", "VIEWING", "DUE_DILIGENCE", "BID_PLACED", "WON", "LOST", "PASSED"] as const;
const MAX_SAVED_SEARCHES = 10;

async function requireDistressedUser(authToken: string) {
  const user = await getAuthenticatedUser(authToken);
  const entitled = await userHasFeature(user.id, user.role, "DISTRESSED_FULL_ACCESS");
  if (!entitled) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Upgrade to a plan with distressed access." });
  }
  return user;
}

// ─── Saved searches ────────────────────────────────────────────
const searchFields = {
  name: z.string().trim().min(1).max(60),
  provinces: z.array(z.string()).max(9).optional(),
  cities: z.array(z.string()).max(20).optional(),
  maxPrice: z.number().positive().nullable().optional(),
  minDiscountPct: z.number().min(0).max(100).nullable().optional(),
  minAIGrade: z.enum(GRADES).nullable().optional(),
  propertyTypes: z.array(z.string()).max(12).optional(),
  alertsEnabled: z.boolean().optional(),
  channelEmail: z.boolean().optional(),
  channelPush: z.boolean().optional(),
};

export const getMyDistressedSavedSearches = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const searches = await db.distressedSavedSearch.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
    });
    return { searches };
  });

export const saveDistressedSearch = baseProcedure
  .input(z.object({ authToken: z.string(), id: z.number().optional(), ...searchFields }))
  .mutation(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const { authToken: _t, id, ...rest } = input;
    const data = {
      name: rest.name,
      provinces: rest.provinces ?? [],
      cities: rest.cities ?? [],
      maxPrice: rest.maxPrice ?? null,
      minDiscountPct: rest.minDiscountPct ?? null,
      minAIGrade: rest.minAIGrade ?? null,
      propertyTypes: rest.propertyTypes ?? [],
      alertsEnabled: rest.alertsEnabled ?? true,
      channelEmail: rest.channelEmail ?? true,
      channelPush: rest.channelPush ?? true,
    };
    if (id) {
      const existing = await db.distressedSavedSearch.findFirst({ where: { id, userId: user.id } });
      if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Saved search not found" });
      const search = await db.distressedSavedSearch.update({ where: { id }, data });
      return { search };
    }
    const count = await db.distressedSavedSearch.count({ where: { userId: user.id } });
    if (count >= MAX_SAVED_SEARCHES) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Delete one first.`,
      });
    }
    const search = await db.distressedSavedSearch.create({ data: { ...data, userId: user.id } });
    return { search };
  });

export const deleteDistressedSearch = baseProcedure
  .input(z.object({ authToken: z.string(), id: z.number() }))
  .mutation(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const res = await db.distressedSavedSearch.deleteMany({ where: { id: input.id, userId: user.id } });
    if (res.count === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Saved search not found" });
    return { success: true };
  });

// ─── Deal tracker (personal pipeline) ──────────────────────────
const trackedListingSelect = {
  id: true,
  title: true,
  suburb: true,
  city: true,
  province: true,
  askingPrice: true,
  imageUrl: true,
  aiGrade: true,
  auctionDate: true,
  status: true,
} as const;

export const getMyDistressedTrackedDeals = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const deals = await db.distressedTrackedDeal.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: { listing: { select: trackedListingSelect } },
    });
    return { deals };
  });

export const upsertDistressedTrackedDeal = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      listingId: z.number(),
      stage: z.enum(STAGES).optional(),
      notes: z.string().max(4000).nullable().optional(),
      maxBid: z.number().positive().nullable().optional(),
    }),
  )
  .mutation(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const listing = await db.distressedListing.findUnique({ where: { id: input.listingId }, select: { id: true } });
    if (!listing) throw new TRPCError({ code: "NOT_FOUND", message: "Listing not found" });
    const patch = {
      ...(input.stage ? { stage: input.stage } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.maxBid !== undefined ? { maxBid: input.maxBid } : {}),
    };
    const deal = await db.distressedTrackedDeal.upsert({
      where: { userId_listingId: { userId: user.id, listingId: input.listingId } },
      create: { userId: user.id, listingId: input.listingId, stage: input.stage ?? "INTERESTED", ...patch },
      update: patch,
    });
    return { deal };
  });

export const removeDistressedTrackedDeal = baseProcedure
  .input(z.object({ authToken: z.string(), listingId: z.number() }))
  .mutation(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    await db.distressedTrackedDeal.deleteMany({ where: { userId: user.id, listingId: input.listingId } });
    return { success: true };
  });

/** The caller's tracked deal for one listing (null when not tracked). */
export const getMyDistressedTrackedDeal = baseProcedure
  .input(z.object({ authToken: z.string(), listingId: z.number() }))
  .query(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const deal = await db.distressedTrackedDeal.findUnique({
      where: { userId_listingId: { userId: user.id, listingId: input.listingId } },
    });
    return { deal };
  });

// ─── Auction calendar ──────────────────────────────────────────
export const getDistressedAuctionCalendar = baseProcedure
  .input(z.object({ authToken: z.string(), days: z.number().min(7).max(180).optional().default(90) }))
  .query(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + input.days * 86_400_000);
    const listings = await db.distressedListing.findMany({
      where: { status: { in: ["ACTIVE", "WATCHED"] }, auctionDate: { gte: start, lte: end } },
      orderBy: { auctionDate: "asc" },
      take: 300,
      select: {
        id: true,
        title: true,
        suburb: true,
        city: true,
        province: true,
        askingPrice: true,
        aiGrade: true,
        imageUrl: true,
        auctionDate: true,
        auctionTime: true,
        auctionVenue: true,
        auctionType: true,
        auctioneer: true,
        noReserve: true,
      },
    });
    const tracked = await db.distressedTrackedDeal.findMany({
      where: { userId: user.id, listingId: { in: listings.map((l) => l.id) } },
      select: { listingId: true, stage: true },
    });
    const stageById = new Map(tracked.map((t) => [t.listingId, t.stage]));
    return { auctions: listings.map((l) => ({ ...l, trackedStage: stageById.get(l.id) ?? null })) };
  });

// ─── Photo condition check (vision) ────────────────────────────
interface PhotoAssessment {
  conditionScore: number; // 1 (ruin) .. 10 (excellent)
  conditionLabel: string;
  renovationBand: "LIGHT" | "MODERATE" | "HEAVY" | "UNKNOWN";
  issues: string[];
  summary: string;
}

const RENOVATION_BANDS: Record<string, { lowPct: number; highPct: number } | undefined> = {
  LIGHT: { lowPct: 0.03, highPct: 0.07 },
  MODERATE: { lowPct: 0.08, highPct: 0.16 },
  HEAVY: { lowPct: 0.16, highPct: 0.32 },
};

function normalisePhoto(parsed: unknown): PhotoAssessment | null {
  if (!parsed || typeof parsed !== "object") return null;
  const p = parsed as Record<string, unknown>;
  const band = String(p.renovationBand ?? "UNKNOWN").toUpperCase();
  const score = Number(p.conditionScore);
  if (!Number.isFinite(score) || typeof p.summary !== "string") return null;
  return {
    conditionScore: Math.max(1, Math.min(10, Math.round(score))),
    conditionLabel: typeof p.conditionLabel === "string" ? p.conditionLabel.slice(0, 40) : "Unknown",
    renovationBand: (["LIGHT", "MODERATE", "HEAVY"].includes(band) ? band : "UNKNOWN") as PhotoAssessment["renovationBand"],
    issues: Array.isArray(p.issues) ? p.issues.map((i) => String(i).slice(0, 120)).slice(0, 8) : [],
    summary: p.summary.slice(0, 600),
  };
}

function withCostEstimate(a: PhotoAssessment, basis: number) {
  const band = RENOVATION_BANDS[a.renovationBand];
  return {
    ...a,
    estimatedRenovationLow: band ? Math.round(basis * band.lowPct) : null,
    estimatedRenovationHigh: band ? Math.round(basis * band.highPct) : null,
    caveat:
      "Based on a single listing photo. It is a rough screening guide, not a quote or an inspection. Get a contractor's quote before bidding.",
  };
}

export const assessSubscriberDistressedPhoto = baseProcedure
  .input(z.object({ authToken: z.string(), listingId: z.number(), force: z.boolean().optional() }))
  .mutation(async ({ input }) => {
    const user = await requireDistressedUser(input.authToken);
    const listing = await db.distressedListing.findUnique({
      where: { id: input.listingId },
      select: { id: true, imageUrl: true, askingPrice: true, marketValue: true, title: true, aiPhotoAssessment: true, aiPhotoAssessedAt: true },
    });
    if (!listing) throw new TRPCError({ code: "NOT_FOUND", message: "Listing not found" });
    const basis = listing.marketValue && listing.marketValue > 0 ? listing.marketValue : listing.askingPrice;

    if (listing.aiPhotoAssessment && !input.force) {
      const cached = normalisePhoto(listing.aiPhotoAssessment);
      if (cached) return { ...withCostEstimate(cached, basis), cached: true, assessedAt: listing.aiPhotoAssessedAt };
    }
    if (!listing.imageUrl || !/^https:\/\//i.test(listing.imageUrl)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "This listing has no usable photo to check." });
    }

    const systemPrompt = `You are a property condition screener for South African distressed and auction properties. You see ONE listing photo.
Return ONLY JSON (no prose, no fences):
{
  "conditionScore": <integer 1-10, 1 = ruin / unsafe, 10 = excellent>,
  "conditionLabel": "<2-3 words, e.g. 'Needs a refresh'>",
  "renovationBand": "LIGHT" | "MODERATE" | "HEAVY" | "UNKNOWN",
  "issues": ["<visible problem, max 12 words>"],
  "summary": "<2 short sentences describing only what is visible>"
}
Rules: describe only what you can see. If the photo is not of the property, is too small or dark, or shows only a street or a plan, use renovationBand UNKNOWN and say so. Never guess at hidden defects (damp, structure, roof timber, electrics, plumbing): note that they cannot be judged from a photo.
LIGHT = paint, floors, minor repairs. MODERATE = kitchen/bathroom, ceilings, windows, roof repairs. HEAVY = structural, major water or fire damage, or a shell.`;

    const photo = await downloadListingPhoto(listing.imageUrl);

    const result = await runAIWithGuard({
      userId: user.id,
      feature: "photo-check",
      model: getModelId("vision"),
      metadata: { distressedListingId: listing.id },
      run: async () => {
        const ask = (tier: "vision" | "cheap") =>
          generateText({
            model: getModel(tier),
            maxTokens: 500, // a small cap keeps the request inside the provider's credit headroom
            system: systemPrompt,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: `Listing: ${listing.title}. Assess the photo and return the JSON now.` },
                  { type: "image", image: photo.data, mimeType: photo.mimeType },
                ],
              },
            ],
          });
        try {
          return await ask("vision");
        } catch {
          // gpt-4o-mini also reads images; fall back when the premium model is unavailable or over budget.
          return await ask("cheap");
        }
      },
      extractUsage: (r) => ({ promptTokens: r.usage?.promptTokens, completionTokens: r.usage?.completionTokens }),
    });

    const parsed = normalisePhoto(safeParseJson(result.text));
    if (!parsed) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The photo check returned no usable result." });

    const assessedAt = new Date();
    await db.distressedListing.update({
      where: { id: listing.id },
      data: { aiPhotoAssessment: parsed as unknown as object, aiPhotoAssessedAt: assessedAt },
    });
    return { ...withCostEstimate(parsed, basis), cached: false, assessedAt };
  });

// ─── Source health (staff) ─────────────────────────────────────
export const getDistressedSourceHealth = baseProcedure
  .input(z.object({ authToken: z.string() }))
  .query(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);
    requireRole(user, ["ADMIN", "DEVELOPMENT_MANAGER", "PROJECT_MANAGER"]);

    const since = new Date(Date.now() - 14 * 86_400_000);
    const logs = await db.distressedScrapeLog.findMany({
      where: { scrapedAt: { gte: since } },
      orderBy: { scrapedAt: "desc" },
      take: 1500,
    });
    const active = await db.distressedListing.groupBy({
      by: ["source"],
      where: { status: { in: ["ACTIVE", "WATCHED"] } },
      _count: { _all: true },
    });
    const activeBySource = new Map(active.map((a) => [a.source, a._count._all]));

    const bySource = new Map<string, typeof logs>();
    for (const l of logs) {
      const arr = bySource.get(l.source) ?? [];
      arr.push(l);
      bySource.set(l.source, arr);
    }
    const names = new Set<string>([...bySource.keys(), ...activeBySource.keys()]);
    const now = Date.now();
    const sources = [...names].map((source) => {
      const runs = bySource.get(source) ?? [];
      const last = runs[0] ?? null;
      const lastSuccess = runs.find((r) => r.status === "SUCCESS" && r.listingsFound > 0) ?? null;
      const recent = runs.slice(0, 7);
      const failures = recent.filter((r) => r.status === "FAILED").length;
      const empty = recent.filter((r) => r.listingsFound === 0).length;
      const hoursSinceSuccess = lastSuccess ? (now - lastSuccess.scrapedAt.getTime()) / 3_600_000 : null;
      let health: "HEALTHY" | "DEGRADED" | "DOWN" = "HEALTHY";
      if (!lastSuccess || (hoursSinceSuccess ?? 9999) > 96 || (recent.length >= 3 && failures >= Math.ceil(recent.length / 2))) {
        health = "DOWN";
      } else if ((hoursSinceSuccess ?? 0) > 36 || last?.status !== "SUCCESS" || empty >= 2) {
        health = "DEGRADED";
      }
      return {
        source,
        health,
        activeListings: activeBySource.get(source) ?? 0,
        lastRunAt: last?.scrapedAt ?? null,
        lastStatus: last?.status ?? null,
        lastError: last?.errorMessage ?? null,
        lastSuccessAt: lastSuccess?.scrapedAt ?? null,
        recentRuns: recent.length,
        recentFailures: failures,
        recentEmpty: empty,
        avgFound: recent.length ? Math.round(recent.reduce((s, r) => s + r.listingsFound, 0) / recent.length) : 0,
        lastDurationMs: last?.durationMs ?? null,
      };
    });
    const order = { DOWN: 0, DEGRADED: 1, HEALTHY: 2 } as const;
    sources.sort((a, b) => order[a.health] - order[b.health] || a.source.localeCompare(b.source));
    return {
      sources,
      summary: {
        healthy: sources.filter((s) => s.health === "HEALTHY").length,
        degraded: sources.filter((s) => s.health === "DEGRADED").length,
        down: sources.filter((s) => s.health === "DOWN").length,
      },
    };
  });
