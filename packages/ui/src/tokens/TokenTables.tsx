import { boardThemes } from "./board.ts";
import { duration, fontSize, radius, space } from "./scales.ts";
import { dark, light, type ThemeColors } from "./theme.ts";

// Docs-only helpers for Tokens.mdx. They read the same TypeScript objects that
// generate-tokens.ts turns into tokens.css, so this page cannot drift from the real values.

const cell = { padding: "var(--space-2) var(--space-3)", textAlign: "left" as const };
const table = { borderCollapse: "collapse" as const, width: "100%", marginBlock: "var(--space-4)" };
const row = { borderBottom: "1px solid var(--color-border-subtle)" };

function Swatch({ value }: { value: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
      <span
        aria-hidden="true"
        style={{
          width: "1.5rem",
          height: "1.5rem",
          background: value,
          border: "1px solid var(--color-border-strong)",
          borderRadius: "var(--radius-sm)",
        }}
      />
      <code>{value}</code>
    </span>
  );
}

/** Every semantic colour token, with its value in both themes. */
export function ColorTable() {
  const names = Object.keys(light) as Array<keyof ThemeColors>;
  return (
    <table style={table}>
      <thead>
        <tr style={row}>
          <th style={cell}>CSS variable</th>
          <th style={cell}>Light</th>
          <th style={cell}>Dark</th>
        </tr>
      </thead>
      <tbody>
        {names.map((name) => (
          <tr key={name} style={row}>
            <td style={cell}>
              <code>--color-{name}</code>
            </td>
            <td style={cell}>
              <Swatch value={light[name]} />
            </td>
            <td style={cell}>
              <Swatch value={dark[name]} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A generic name/value table for the theme-independent scales. */
export function ScaleTable({ prefix, scale }: { prefix: string; scale: Record<string, string> }) {
  return (
    <table style={table}>
      <thead>
        <tr style={row}>
          <th style={cell}>CSS variable</th>
          <th style={cell}>Value</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(scale).map(([key, value]) => (
          <tr key={key} style={row}>
            <td style={cell}>
              <code>
                --{prefix}-{key}
              </code>
            </td>
            <td style={cell}>
              <code>{value}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const SpaceTable = () => <ScaleTable prefix="space" scale={space} />;
export const RadiusTable = () => <ScaleTable prefix="radius" scale={radius} />;
export const FontSizeTable = () => <ScaleTable prefix="text" scale={fontSize} />;
export const DurationTable = () => <ScaleTable prefix="duration" scale={duration} />;

export function BoardThemeTable() {
  return (
    <table style={table}>
      <tbody>
        {Object.entries(boardThemes).map(([name, theme]) => (
          <tr key={name} style={row}>
            <th style={cell} scope="row">
              {name}
            </th>
            {Object.entries(theme).map(([token, value]) => (
              <td key={token} style={cell} title={token}>
                <Swatch value={value} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
