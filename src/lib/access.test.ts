import { describe, expect, it } from "vitest";
import { assertAppAdmin } from "./access";

describe("private preview access", () => {
  it("allows an admin", () => {
    expect(() => assertAppAdmin(true)).not.toThrow();
  });

  it("blocks a non-admin", () => {
    expect(() => assertAppAdmin(false)).toThrow();
  });

  it("blocks a missing or failed role lookup", () => {
    expect(() => assertAppAdmin(null)).toThrow();
    expect(() => assertAppAdmin(true, true)).toThrow();
  });
});
