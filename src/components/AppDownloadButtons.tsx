import { Smartphone } from "lucide-react";
import { APP_LINKS } from "~/config/app-links";

function StoreButton({ href, small, name }: { href: string; small: string; name: string }) {
  const body = (
    <>
      <Smartphone size={22} aria-hidden />
      <span className="text-left leading-tight">
        <span className="block text-[11px] font-normal opacity-80">{href ? small : "Coming soon"}</span>
        <span className="block text-base font-semibold">{name}</span>
      </span>
    </>
  );
  const base = "inline-flex items-center gap-3 rounded-lg px-5 py-2.5 text-white";
  if (!href) {
    return (
      <span className={`${base} cursor-not-allowed bg-gray-400`} aria-disabled="true">
        {body}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${base} bg-gray-900 transition hover:bg-gray-700`}
    >
      {body}
    </a>
  );
}

export function AppDownloadButtons() {
  return (
    <div>
      <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
        <StoreButton href={APP_LINKS.android} small="Android - direct download" name="Download APK" />
        <StoreButton href={APP_LINKS.ios} small="iPhone beta" name="TestFlight" />
      </div>
      <p className="mx-auto mt-3 max-w-md text-xs text-gray-500">
        Android: allow installs from your browser when asked. iPhone: until TestFlight opens, open investprop.io in
        Safari and choose Share, then Add to Home Screen.
      </p>
    </div>
  );
}
