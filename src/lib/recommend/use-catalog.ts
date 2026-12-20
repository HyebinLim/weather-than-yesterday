"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { BUILTIN_CATALOG, fromRow, makeCatalog, type Catalog, type CatalogRow } from "./catalog";

let shared: Catalog | null = null;

/** 화면용 카탈로그: 먼저 기본값으로 그리고, DB에서 읽히면 바꾼다 */
export function useCatalog(): Catalog {
  const [catalog, setCatalog] = useState<Catalog>(shared ?? BUILTIN_CATALOG);
  useEffect(() => {
    if (shared) return;
    let alive = true;
    supabaseBrowser()
      .from("clothing_items")
      .select("*")
      .eq("active", true)
      .order("sort")
      .then(({ data }) => {
        if (!alive || !data?.length) return;
        shared = makeCatalog((data as CatalogRow[]).map(fromRow));
        setCatalog(shared);
      });
    return () => {
      alive = false;
    };
  }, []);
  return catalog;
}
