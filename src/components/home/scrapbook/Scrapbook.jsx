import { useEffect, useState } from "react";
import { Plane } from "lucide-react";
import cn from "../../ui/cn";

/*
 * Éléments « scrapbook » des carnets (matières dans `src/styles/scrapbook.css`) :
 * Polaroïd scotché, autocollant avion et tampon de destination. Purement décoratifs (`aria-hidden`).
 */

/** Photo Polaroïd inclinée, scotchée, avec un autocollant avion sur son coin ; visuel de secours sans image. */
export function TripPolaroid({ image, Motif, tilt = 4, sticker = true, onImageError, eager = false, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [image]);
  const showImage = Boolean(image) && !failed;

  return (
    <span aria-hidden="true" className={cn("scrap-polaroid", className)} style={{ "--tilt": `${tilt}deg` }}>
      <span className="scrap-polaroid__photo">
        {showImage ? (
          <img
            src={image}
            alt=""
            draggable="false"
            loading={eager ? "eager" : "lazy"}
            decoding={eager ? "sync" : "async"}
            onError={() => {
              setFailed(true);
              onImageError?.();
            }}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="scrap-fallback">{Motif && <Motif size={22} strokeWidth={1.3} />}</span>
        )}
      </span>
      <span className="scrap-tape" />
      {sticker && (
        <span className="scrap-sticker -bottom-2 -left-2.5">
          <Plane size={12} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}

/** Tampon encré rond : motif de la destination et son nom court. */
export function DestinationStamp({ destination = "", Motif, tone = "light", className }) {
  const label = destination.split(/[,(/]/)[0].trim();
  return (
    <span aria-hidden="true" className={cn("scrap-stamp", tone === "ink" ? "scrap-stamp--ink" : "scrap-stamp--light", className)}>
      <span className="flex flex-col items-center gap-0.5 text-center">
        {Motif && <Motif size={15} strokeWidth={1.5} />}
        <span className="max-w-[2.7rem] truncate text-[6.5px] font-bold uppercase leading-none tracking-[0.14em]">{label}</span>
      </span>
    </span>
  );
}
