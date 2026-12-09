import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

const mergeCache = new Map<string, string>()
const MAX_CACHE = 1024

export function cn(...inputs: ClassValue[]) {
  const raw = clsx(inputs)
  let merged = mergeCache.get(raw)
  if (merged === undefined) {
    merged = twMerge(raw)
    if (mergeCache.size >= MAX_CACHE) mergeCache.clear()
    mergeCache.set(raw, merged)
  }
  return merged
}
