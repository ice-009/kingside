import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Cluster, Container, Split, Stack } from "./primitives.tsx";

afterEach(cleanup);

it("Stack and Cluster take their gap from the spacing tokens", () => {
  render(
    <>
      <Stack gap={6}>
        <p>a</p>
      </Stack>
      <Cluster as="ul" gap={3} align="baseline" justify="between">
        <li>b</li>
      </Cluster>
    </>,
  );
  expect(screen.getByText("a").parentElement?.style.gap).toBe("var(--space-6)");
  const cluster = screen.getByRole("list");
  expect(cluster.style.gap).toBe("var(--space-3)");
  expect(cluster.getAttribute("data-align")).toBe("baseline");
  expect(cluster.getAttribute("data-justify")).toBe("between");
});

it("Container keeps extra class names", () => {
  render(
    <Container className="extra">
      <p>c</p>
    </Container>,
  );
  expect(screen.getByText("c").parentElement?.className).toBe("ks-container extra");
});

it("Split renders the end region only when given", () => {
  const { container, rerender } = render(<Split start={<p>left</p>} />);
  expect(container.querySelector(".ks-split__end")).toBeNull();
  expect(container.querySelector(".ks-split")?.getAttribute("data-has-end")).toBe("false");
  rerender(<Split start={<p>left</p>} end={<p>right</p>} />);
  expect(container.querySelector(".ks-split")?.getAttribute("data-has-end")).toBe("true");
  expect(screen.getByText("right")).toBeTruthy();
});
