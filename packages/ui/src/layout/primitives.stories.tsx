import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { Cluster, Container, Split, Stack } from "./primitives.tsx";

/** A visible box so the spacing the primitives add is easy to see. */
const Box = ({ children }: { children: ReactNode }) => (
  <div
    style={{
      padding: "var(--space-3)",
      background: "var(--color-accent-subtle)",
      border: "1px solid var(--color-border-subtle)",
      borderRadius: "var(--radius-md)",
    }}
  >
    {children}
  </div>
);

const meta = {
  title: "Layout/Primitives",
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

/** Vertical column; `gap` takes a step of the spacing scale, never a raw number. */
export const StackDefault: Story = {
  name: "Stack",
  render: () => (
    <Stack gap={4}>
      <Box>One</Box>
      <Box>Two</Box>
      <Box>Three</Box>
    </Stack>
  ),
};

/** Wrapping row; narrow the viewport to watch it wrap. */
export const ClusterDefault: Story = {
  name: "Cluster",
  render: () => (
    <Cluster gap={2}>
      {["Sicilian", "French", "Caro-Kann", "Ruy Lopez", "Italian", "London"].map((name) => (
        <Box key={name}>{name}</Box>
      ))}
    </Cluster>
  ),
};

export const ContainerDefault: Story = {
  name: "Container",
  render: () => (
    <Container>
      <Box>Centred, with a capped line length and safe-area gutters.</Box>
    </Container>
  ),
};

/** Side by side when the container is wide enough (container query), stacked otherwise. */
export const SplitDefault: Story = {
  name: "Split",
  render: () => <Split start={<Box>Board area</Box>} end={<Box>Side panel</Box>} />,
};
