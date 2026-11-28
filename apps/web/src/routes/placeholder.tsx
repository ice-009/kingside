interface PlaceholderProps {
  title: string;
  /** Which epic/issue builds the real page. */
  builtBy: string;
}

/** Honest stand-in: says what will live here, shows no fake data. */
export function Placeholder({ title, builtBy }: PlaceholderProps) {
  return (
    <section>
      <h1>{title}</h1>
      <p className="muted">Placeholder. This page is built by {builtBy}.</p>
    </section>
  );
}
