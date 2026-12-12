import { useEffect, useState } from "react";
import cn from "./cn";

const SIZES = { sm: "h-9 w-9 text-xs", md: "h-11 w-11 text-sm", xl: "h-28 w-28 text-3xl" };

export function initialsOf(name) {
  const words = String(name ?? "").trim().split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return "?";
  return (words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : words[0].slice(0, 2)).toLocaleUpperCase("fr");
}

/** Photo de profil ronde ; initiales en secours (pas de photo, ou image introuvable). */
export default function Avatar({ src, name, size = "md", className = "" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft font-semibold text-primary ring-2 ring-elevated", SIZES[size] ?? SIZES.md, className)}>
      {src && !failed
        ? <img src={src} alt="" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <span aria-hidden="true">{initialsOf(name)}</span>}
    </span>
  );
}
