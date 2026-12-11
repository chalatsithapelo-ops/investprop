// Creates (or resets) the account that Google Play / App Store reviewers log in with.
// Run on the server so the password never passes through chat or git:
//   docker exec -e REVIEWER_PASSWORD='<choose one>' investprop-app-1 node scripts/create-reviewer-account.mjs
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const email = process.env.REVIEWER_EMAIL || "appreview@investprop.io";
const password = process.env.REVIEWER_PASSWORD;
if (!password || password.length < 10) {
  console.error("Set REVIEWER_PASSWORD (10+ characters).");
  process.exit(1);
}

const db = new PrismaClient();
try {
  const hash = await bcrypt.hash(password, 12);
  const existing = await db.user.findUnique({ where: { email } });
  const common = {
    name: "App Review",
    role: "INVESTOR",
    password: hash,
    emailVerified: true,
    status: "ACTIVE",
    ficaVerified: true,
    ficaVerifiedAt: new Date(),
    appropriatenessCompletedAt: new Date(),
    appropriatenessAssessment: { reviewer: true, completedAt: new Date().toISOString() },
    tokenVersion: { increment: 1 },
  };
  if (existing) {
    await db.user.update({ where: { id: existing.id }, data: common });
    console.log(`Reset reviewer account ${email} (id ${existing.id}).`);
  } else {
    const last = await db.user.findMany({ where: { investorCode: { startsWith: "IP-INV-" } }, select: { investorCode: true } });
    const next = Math.max(0, ...last.map((u) => Number(u.investorCode.replace(/\D/g, "")) || 0)) + 1;
    const { tokenVersion, ...create } = common;
    const u = await db.user.create({ data: { email, ...create, investorCode: `IP-INV-${String(next).padStart(5, "0")}` } });
    console.log(`Created reviewer account ${email} (id ${u.id}).`);
  }
} finally {
  await db.$disconnect();
}
