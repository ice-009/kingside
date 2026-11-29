import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Component } from "./dev-board.tsx";

afterEach(cleanup);

const mainBoard = () => document.querySelector<HTMLElement>('.ks-board[data-size="fluid"]');

describe("dev board page", () => {
  it("steps through the demo game, flips, and changes theme, coordinates and animation", () => {
    render(<Component />);
    expect(screen.getByTestId("step-label").textContent).toBe("Start");

    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("step-label").textContent).toBe("1.e4");
    fireEvent.click(screen.getByText("Previous"));
    expect(screen.getByTestId("step-label").textContent).toBe("Start");

    fireEvent.click(screen.getByText("Flip"));
    expect(mainBoard()?.getAttribute("data-orientation")).toBe("black");

    fireEvent.change(screen.getByLabelText(/Theme/), { target: { value: "blue" } });
    expect(mainBoard()?.classList.contains("board-theme-blue")).toBe(true);

    fireEvent.change(screen.getByLabelText(/Coordinates/), { target: { value: "outside" } });
    expect(mainBoard()?.getAttribute("data-coordinates")).toBe("outside");

    fireEvent.change(screen.getByLabelText(/Pieces/), { target: { value: "piece-set-cburnett" } });
    fireEvent.click(screen.getByLabelText(/Animation/));
    expect((screen.getByLabelText(/Animation/) as HTMLInputElement).checked).toBe(false);
  });

  it("reaches the end of the game without stepping past it", () => {
    render(<Component />);
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("step-label").textContent).toBe("Chess960");
  });
});
