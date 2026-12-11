import type { ReactNode } from "react";
import { Navbar } from "~/components/Navbar";
import { LEGAL } from "~/config/legal";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navbar />
      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-bold">{title}</h1>
        <p className="mt-1 text-sm text-gray-500">
          {LEGAL.companyName}
          {LEGAL.registrationNumber ? ` (Reg. ${LEGAL.registrationNumber})` : ""} &middot; Last updated {LEGAL.lastUpdated}
        </p>
        <div className="mt-8 space-y-4 text-[15px] leading-relaxed text-gray-700 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-gray-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
          {children}
        </div>
      </article>
    </div>
  );
}
