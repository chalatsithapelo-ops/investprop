import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { minioClient, minioPublicBaseUrl } from "~/server/minio";
import { baseProcedure } from "~/server/trpc/main";
import { getAuthenticatedUser } from "~/server/trpc/auth-helpers";
import { checkRateLimit, RATE_LIMITS } from "~/server/utils/rate-limiter";
import { env } from "~/server/env";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

/** Whitelisted MIME types. KYC docs, property pics, contracts. */
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
]);

/** Map allowed MIME → permitted extensions (lower-case, no dot). */
const MIME_TO_EXT: Record<string, string[]> = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "application/pdf": ["pdf"],
  "application/msword": ["doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.ms-excel": ["xls"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Detect the real file family from magic bytes; null when unrecognised. */
function sniffMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf.subarray(0, 4).toString("latin1") === "%PDF") return "application/pdf";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (buf.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (buf[0] === 0x50 && buf[1] === 0x4b) return "application/zip"; // docx / xlsx
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) return "application/ole"; // doc / xls
  return null;
}

/**
 * Server-side file upload mutation.
 *
 * The client sends the file as a base64-encoded string and the server
 * uploads it to MinIO directly.  This avoids all browser CORS issues
 * that occur when the client tries to PUT to the MinIO presigned URL.
 *
 * Falls back to local filesystem storage if MinIO is unavailable.
 */
export const uploadFile = baseProcedure
  .input(
    z.object({
      authToken: z.string(),
      fileName: z.string(),
      fileType: z.string(),
      /** base64-encoded file content (no data-URI prefix) */
      fileBase64: z.string(),
    })
  )
  .mutation(async ({ input }) => {
    const user = await getAuthenticatedUser(input.authToken);

    // Rate limit per user
    const rl = checkRateLimit(`upload:${user.id}`, RATE_LIMITS.FILE_UPLOAD);
    if (!rl.allowed) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: `Upload rate limit exceeded. Try again in ${rl.retryAfter ?? 60}s.`,
      });
    }

    // Validate MIME type (clients such as the mobile picker often mislabel it,
    // so it is only a hint — the real type comes from the file bytes below).
    const clientMime = (input.fileType || "").toLowerCase().trim();

    // Decode the base64 content
    const buffer = Buffer.from(input.fileBase64, "base64");

    // Validate size
    if (buffer.length === 0) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Empty file" });
    }
    if (buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `File too large (${(buffer.length / 1024 / 1024).toFixed(2)} MB). Max 5 MB.`,
      });
    }

    // Build a unique object name. Use a cryptographically strong random
    // component so objects (incl. KYC/legal docs in the public bucket)
    // cannot be guessed or enumerated.
    const timestamp = Date.now();
    const randomString = crypto.randomBytes(16).toString("hex");
    const rawExt = input.fileName.includes(".")
      ? input.fileName.split(".").pop()!.toLowerCase().replace(/[^a-z0-9]/g, "")
      : "";

    const sniffed = sniffMime(buffer);
    let ext = rawExt && EXT_TO_MIME[rawExt] ? rawExt : "";
    if (!ext && ALLOWED_MIME_TYPES.has(clientMime)) ext = MIME_TO_EXT[clientMime]![0]!;
    // Real image/PDF bytes win over a wrong filename extension.
    if (sniffed && ["application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp"].includes(sniffed)) {
      if (EXT_TO_MIME[ext] !== sniffed) ext = MIME_TO_EXT[sniffed]![0]!;
    } else if (sniffed === "application/zip" && ext !== "docx" && ext !== "xlsx") {
      throw new TRPCError({ code: "BAD_REQUEST", message: `File "${input.fileName}" is not a valid Word/Excel document.` });
    } else if (sniffed === "application/ole" && ext !== "doc" && ext !== "xls") {
      throw new TRPCError({ code: "BAD_REQUEST", message: `File "${input.fileName}" is not a valid Word/Excel document.` });
    } else if (!sniffed) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `File "${input.fileName}" is not a supported type. Permitted: images, PDF, Word, Excel.` });
    }
    if (!ext || !EXT_TO_MIME[ext]) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `File "${input.fileName}" is not a supported type. Permitted: images, PDF, Word, Excel.`,
      });
    }
    const mime = EXT_TO_MIME[ext]!;
    const objectName = `${timestamp}-${randomString}.${ext}`;

    const bucketName = env.MINIO_BUCKET_NAME;
    try {
      // Ensure the bucket exists
      const bucketExists = await minioClient.bucketExists(bucketName);
      if (!bucketExists) {
        await minioClient.makeBucket(bucketName, "us-east-1");
      }

      // Always ensure the bucket has a public-read policy so images are
      // viewable in the browser (idempotent – safe to call every time).
      const publicPolicy = JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { AWS: ["*"] },
            Action: ["s3:GetObject"],
            Resource: [`arn:aws:s3:::${bucketName}/*`],
          },
        ],
      });
      await minioClient.setBucketPolicy(bucketName, publicPolicy);

      // Upload to MinIO
      await minioClient.putObject(bucketName, objectName, buffer, buffer.length, {
        "Content-Type": mime,
      });

      const publicUrl = `${minioPublicBaseUrl}/${bucketName}/${objectName}`;
      return { publicUrl, objectName };
    } catch (minioError) {
      console.warn("MinIO upload failed, falling back to local filesystem:", minioError);
    }

    // ─── Local filesystem fallback ───
    try {
      const uploadsDir = path.join(process.cwd(), "public", "uploads", bucketName);
      fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, objectName), buffer);

      const publicUrl = `/uploads/${bucketName}/${objectName}`;
      return { publicUrl, objectName };
    } catch (fsError) {
      console.error("Local filesystem upload also failed:", fsError);
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message:
          "File upload failed. MinIO is not available and local filesystem fallback also failed.",
      });
    }
  });
