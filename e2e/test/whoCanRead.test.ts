import { describe, expect, it } from "vitest";
import { whoCanReadFaults } from "../src/scenarios.ts";

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe("who-can-read reads /marketing's Who can read what (B70.7)", () => {
  it("passes two columns side by side at 1440 and one under the other at 375", () => {
    expect(
      whoCanReadFaults({
        width: 1440,
        cols: [box(140, 300, 712, 700), box(728, 300, 1300, 700)],
        sideways: false,
      }),
    ).toEqual([]);
    expect(
      whoCanReadFaults({
        width: 375,
        cols: [box(20, 300, 355, 700), box(20, 716, 355, 1100)],
        sideways: false,
      }),
    ).toEqual([]);
  });

  it("names columns that stay side by side on a phone, stack on a wide screen, or push the page sideways", () => {
    expect(
      whoCanReadFaults({
        width: 375,
        cols: [box(20, 300, 180, 900), box(196, 300, 355, 900)],
        sideways: true,
      }),
    ).toEqual([
      "375px: the two columns are not one under the other",
      "375px: the page scrolls sideways",
    ]);
    expect(
      whoCanReadFaults({
        width: 1440,
        cols: [box(140, 300, 1300, 700), box(140, 716, 1300, 1100)],
        sideways: false,
      }),
    ).toEqual(["1440px: the two columns are not side by side"]);
    expect(
      whoCanReadFaults({
        width: 1440,
        cols: [box(140, 300, 1300, 700)],
        sideways: false,
      }),
    ).toEqual(["1440px: 1 columns, not 2"]);
  });
});
