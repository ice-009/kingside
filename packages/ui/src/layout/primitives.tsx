import { type CSSProperties, createElement, type ReactNode } from "react";
import type { space } from "../tokens/scales.ts";

/** A key of the spacing scale: the only way to ask for space, so there are no magic numbers. */
export type SpaceStep = keyof typeof space;
const gapVar = (step: SpaceStep) => `var(--space-${step})`;

type BlockTag = "div" | "section" | "article" | "ul" | "ol";

interface BaseProps {
  as?: BlockTag;
  className?: string;
  children?: ReactNode;
}

const join = (...names: Array<string | undefined>) => names.filter(Boolean).join(" ");

/** Children in a vertical column with a fixed gap. Replaces ad hoc margins between siblings. */
export function Stack({
  as = "div",
  gap = 4,
  className,
  children,
}: BaseProps & { gap?: SpaceStep }) {
  return createElement(
    as,
    { className: join("ks-stack", className), style: { gap: gapVar(gap) } },
    children,
  );
}

/** Children in a wrapping row (tags, buttons, metadata) with a fixed gap. */
export function Cluster({
  as = "div",
  gap = 2,
  align = "center",
  justify = "start",
  className,
  children,
}: BaseProps & {
  gap?: SpaceStep;
  align?: "start" | "center" | "end" | "baseline";
  justify?: "start" | "center" | "end" | "between";
}) {
  const style: CSSProperties = { gap: gapVar(gap) };
  return createElement(
    as,
    {
      className: join("ks-cluster", className),
      style,
      "data-align": align,
      "data-justify": justify,
    },
    children,
  );
}

/** Centres content and caps its line length; the gutter respects the left/right safe area. */
export function Container({ as = "div", className, children }: BaseProps) {
  return createElement(as, { className: join("ks-container", className) }, children);
}

/**
 * Two regions side by side when the *container* is wide enough, stacked when it is not.
 * The decision is a container query, so a Split inside a narrow panel stacks even on a
 * 4K monitor, and the same Split fills a tablet in landscape without a viewport check.
 */
export function Split({
  start,
  end,
  className,
}: {
  start: ReactNode;
  end?: ReactNode;
  className?: string;
}) {
  return (
    <div className={join("ks-split", className)} data-has-end={end ? "true" : "false"}>
      <div className="ks-split__start">{start}</div>
      {end ? <div className="ks-split__end">{end}</div> : null}
    </div>
  );
}
