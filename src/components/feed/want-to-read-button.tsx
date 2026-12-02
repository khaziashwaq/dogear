"use client";

import { Check, Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { setShelfStatusAction } from "@/app/actions/books";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/call-action";
import type { SavedBook, ShelfStatus } from "@/lib/types";

const LABEL: Record<ShelfStatus, string> = { want_to_read: "Want to read", reading: "Reading", read: "Read", dnf: "Did not finish" };

/** One click to keep a book someone passed you. A book already on a shelf stays where it is. */
export function WantToReadButton({ book, status }: { book: SavedBook; status: ShelfStatus | null }) {
  const [shelf, setShelf] = useState(status);
  const [pending, start] = useTransition();
  const toast = useToast();
  if (shelf) {
    return (
      <span className="meta inline-flex min-h-8 items-center gap-1 normal-case tracking-normal text-sage-deep">
        <Check className="size-3.5" aria-hidden /> On your {LABEL[shelf]} shelf
      </span>
    );
  }
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await callAction(setShelfStatusAction, { id: book.id }, "want_to_read");
          if (!res.ok) return toast(res.error, "error");
          setShelf("want_to_read");
          toast(`${book.title} is on your Want to read shelf`);
        })
      }
    >
      <Plus className="size-3.5" aria-hidden /> Want to read
    </Button>
  );
}
