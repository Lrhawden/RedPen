import { describe, expect, it } from "vitest";
import { joinPageReadings, type PageReading } from "./page-readings";

const page = (n: number | null, main: string, status: PageReading["status"] = "single", alt = ""): PageReading => ({ page: n, main, alt, status });

describe("joinPageReadings", () => {
  it("joins an answer continued overleaf in page order, whichever page finished last", () => {
    // Lily's 9(c): page 27 finished first, page 26 last, and only page 26 reached the markers.
    const joined = joinPageReadings([
      page(27, "because with one big lump it takes longer to get to the unreacted parts", "unclear"),
      page(26, "The results show that larger sized lumps react slower. this also happens", "single"),
    ]);
    expect(joined?.main).toBe("The results show that larger sized lumps react slower. this also happens\nbecause with one big lump it takes longer to get to the unreacted parts");
    expect(joined?.status).toBe("unclear");
  });

  it("keeps the written page when the student did not need the second one", () => {
    expect(joinPageReadings([page(30, "Excess air moves the equilibrium right"), page(31, "")])).toEqual({ main: "Excess air moves the equilibrium right", alt: "", status: "single", flags: [] });
    expect(joinPageReadings([page(31, "", "not_found"), page(30, "Excess air", "agree")])?.main).toBe("Excess air");
  });

  it("calls an answer blank, not missing, when one page found its space empty", () => {
    expect(joinPageReadings([page(30, ""), page(31, "", "not_found")])).toEqual({ main: "", alt: "", status: "single", flags: [] });
    expect(joinPageReadings([page(30, "", "not_found"), page(31, "", "not_found")])).toBeNull();
  });

  it("joins the other reading too, using the main reading on pages without one", () => {
    const joined = joinPageReadings([page(1, "first part", "agree"), page(2, "second part", "differ", "secand part")]);
    expect(joined).toMatchObject({ main: "first part\nsecond part", alt: "first part\nsecand part", status: "differ" });
  });

  it("is agree only when every written page agrees", () => {
    expect(joinPageReadings([page(1, "a", "agree"), page(2, "b", "agree")])?.status).toBe("agree");
    expect(joinPageReadings([page(1, "a", "agree"), page(2, "b", "single")])?.status).toBe("single");
    expect(joinPageReadings([page(1, "a", "illegible"), page(2, "b", "differ")])?.status).toBe("illegible");
  });

  it("leaves a one-page answer alone and keeps any page's flags", () => {
    expect(joinPageReadings([page(5, "x")])).toBeNull();
    expect(joinPageReadings([{ ...page(1, "a"), flags: ["located on whole page — check"] }, page(2, "b")])?.flags).toEqual(["located on whole page — check"]);
  });
});
