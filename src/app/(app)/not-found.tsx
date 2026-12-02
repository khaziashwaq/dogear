import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

/** Inside the app shell, which already provides the page's <main> landmark. */
export default function AppNotFound() {
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <p className="font-serif text-[7rem] italic leading-none text-burgundy">404</p>
      <h1 className="mt-2 text-3xl">This page has been torn out.</h1>
      <p className="hand mt-2 text-2xl text-ink-soft">someone dog-eared the wrong corner</p>
      <div className="mt-8 flex gap-2"><ButtonLink href="/home">Back to your shelves</ButtonLink><ButtonLink href="/discover" variant="paper">Discover</ButtonLink></div>
    </div>
  );
}
