import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlatformProvider, usePlatform } from "./react.tsx";
import { createMemoryPlatform } from "./testing/memory.ts";

function Kind() {
  return <p>{usePlatform().kind}</p>;
}

describe("PlatformProvider / usePlatform", () => {
  it("hands the provided platform to components", () => {
    render(
      <PlatformProvider platform={createMemoryPlatform()}>
        <Kind />
      </PlatformProvider>,
    );
    expect(screen.getByText("memory")).toBeTruthy();
  });

  it("throws a clear error without a provider", () => {
    expect(() => render(<Kind />)).toThrow(/PlatformProvider/);
  });
});
