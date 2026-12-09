import type { LinkProps } from "react-router-dom";
import { Link } from "react-router-dom";

type Variant = "primary" | "secondary" | "ghost";

/**
 * A navigation control that uses the same action tokens as Button.
 * `primary` is reserved for page-level actions; row actions should be
 * `secondary` or `ghost` so one screen never becomes a wall of filled CTAs.
 */
export function LinkButton({
  variant = "secondary",
  className = "",
  children,
  ...rest
}: LinkProps & { variant?: Variant }) {
  return (
    <Link {...rest} className={["button-like", variant, className].filter(Boolean).join(" ")}>
      {children}
    </Link>
  );
}
