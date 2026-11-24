import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const update = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      // The list of other papers with grades, for "copy them from another paper".
      select: () => ({ not: () => ({ order: async () => ({ data: [] }) }) }),
      update: (patch: unknown) => ({ eq: async (_: string, id: string) => { update(id, patch); return { error: null }; } }),
    }),
  },
}));

import { GradeBoundaries } from "./GradeBoundaries";

const paper = (grade_boundaries: unknown = null) => ({ id: "p1", title: "Forces mock", total_marks: 60, grade_boundaries: grade_boundaries as never });
const show = (p = paper()) => render(<QueryClientProvider client={new QueryClient()}><GradeBoundaries paper={p} /></QueryClientProvider>);
const mins = () => screen.getAllByRole("spinbutton") as HTMLInputElement[];
const names = () => screen.getAllByLabelText("Grade name") as HTMLInputElement[];

beforeEach(() => update.mockClear());
afterEach(cleanup);

describe("the grade boundaries editor", () => {
  it("starts from a preset's names, saves only once every boundary is filled in, and stores them best first", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Letters A to E" }));
    expect(names().map((n) => n.value)).toEqual(["A", "B", "C", "D", "E"]);
    const save = screen.getByRole("button", { name: "Save grade boundaries" });
    expect(save).toBeDisabled();
    expect(screen.getByText("Every grade needs the lowest score that earns it.")).toBeTruthy();
    ["80", "65", "50", "35", "20"].forEach((v, i) => fireEvent.change(mins()[i]!, { target: { value: v } }));
    // Each percentage is shown in marks too: 35% of 60 is 21 marks.
    expect(screen.getByText("21 marks")).toBeTruthy();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]).toEqual(["p1", { grade_boundaries: { basis: "percent", below: "U", grades: [
      { label: "A", min: 80 }, { label: "B", min: 65 }, { label: "C", min: 50 }, { label: "D", min: 35 }, { label: "E", min: 20 },
    ] } }]);
  });

  it("splits saved grades into +, = and - steps and converts them to marks", () => {
    show(paper({ basis: "percent", below: "U", grades: [{ label: "5", min: 50 }, { label: "4", min: 40 }] }));
    fireEvent.click(screen.getByRole("button", { name: "Split" }));
    expect(names().map((n) => n.value)).toEqual(["5+", "5=", "5-", "4+", "4=", "4-"]);
    fireEvent.click(screen.getByLabelText("Boundaries as marks out of 60"));
    expect(mins().map((m) => m.value)).toEqual(["50", "40", "30", "28", "26", "24"]);
  });

  it("refuses two grades with the same name and can remove grades from the paper", async () => {
    show(paper({ basis: "marks", below: "", grades: [{ label: "Merit", min: 40 }, { label: "Pass", min: 20 }] }));
    fireEvent.change(names()[1]!, { target: { value: "merit" } });
    expect(screen.getByText("Two grades have the same name.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove grades" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("p1", { grade_boundaries: null }));
  });
});
