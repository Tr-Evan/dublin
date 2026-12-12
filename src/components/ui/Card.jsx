import { forwardRef } from "react";
import cn from "./cn";

const variants = {
  elevated: "ui-card",
  sand: "ui-card-sand",
  hero: "hero-panel",
};

const paddings = {
  none: "",
  md: "p-[var(--card-padding)]",
  lg: "p-[var(--card-padding-lg)]",
};

/** Carte Bento. `interactive` ajoute l'élévation au survol (cartes cliquables). */
const Card = forwardRef(function Card(
  { as: Tag = "div", variant = "elevated", padding = "md", interactive = false, className = "", ...props },
  ref,
) {
  return (
    <Tag
      ref={ref}
      className={cn("rounded-3xl", variants[variant] ?? variants.elevated, paddings[padding], interactive && "ui-card-interactive", className)}
      {...props}
    />
  );
});

export default Card;
