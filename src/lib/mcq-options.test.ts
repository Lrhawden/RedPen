import { describe, expect, it } from "vitest";
import { chosenPositions, cleanOptions, correctPositions, optionsForReader, parseOptions, withCorrectOption, withOptions } from "./mcq-options";

// A Year 8 paper: one question with lettered options, the rest plain boxes beside the wording.
const eye = cleanOptions([{ label: "A", text: "Iris" }, { label: "B", text: "Cornea" }, { label: "C", text: "Pupil" }, { label: "D", text: "Retina" }]);
const bone = cleanOptions([{ label: "", text: "Bone marrow" }, { label: "", text: "Ends of bone" }, { label: "", text: "Cartilage" }]);

describe("a tick-box question's options", () => {
  it("keep printed letters, and number boxes that have none", () => {
    expect(eye.map((o) => o.label)).toEqual(["A", "B", "C", "D"]);
    expect(bone.map((o) => o.label)).toEqual(["1", "2", "3"]);
  });
  it("number the options when the labels are missing or repeated", () => {
    expect(cleanOptions([{ label: "A", text: "x" }, { label: "", text: "y" }]).map((o) => o.label)).toEqual(["1", "2"]);
    expect(cleanOptions([{ label: "A", text: "x" }, { label: "A", text: "y" }]).map((o) => o.label)).toEqual(["1", "2"]);
  });
  it("are kept as the last line of the question and read back in order", () => {
    const text = withOptions("In which part of a bone are blood cells produced?", bone);
    expect(text).toBe("In which part of a bone are blood cells produced?\nOptions: 1 Bone marrow | 2 Ends of bone | 3 Cartilage");
    expect(parseOptions(text)).toEqual(bone);
    expect(parseOptions(withOptions("Which part?", eye))).toEqual(eye);
  });
  it("replace an options line already there rather than add a second", () => {
    const once = withOptions("Which part?", bone);
    expect(withOptions(once, eye)).toBe("Which part?\nOptions: A Iris | B Cornea | C Pupil | D Retina");
  });
  it("can be typed by a teacher without labels, even when an option starts with a single letter", () => {
    expect(parseOptions("Which instrument?\nOptions: Photographic film | An ammeter | A cloud chamber | Geiger counter").map((o) => `${o.label} ${o.text}`))
      .toEqual(["1 Photographic film", "2 An ammeter", "3 A cloud chamber", "4 Geiger counter"]);
  });
  it("are absent from a question with no options line", () => {
    expect(parseOptions("State what happens to the wasted energy.")).toEqual([]);
    expect(optionsForReader("State what happens to the wasted energy.")).toBe("");
  });
  it("are told to the reader without the answer", () => {
    expect(optionsForReader(withOptions("Which part?", eye))).toBe("tick boxes; the options in printed order are: A Iris | B Cornea | C Pupil | D Retina");
  });
});

describe("the correct option", () => {
  it("is written on its own line of the mark scheme", () => {
    expect(withCorrectOption("Pupil (1)", eye, [3])).toBe("Pupil (1)\nCorrect option: C Pupil");
    expect(withCorrectOption("Bone marrow (1)", bone, [1])).toBe("Bone marrow (1)\nCorrect option: 1 Bone marrow");
    expect(correctPositions("Pupil (1)\nCorrect option: C Pupil", eye)).toEqual([3]);
    expect(correctPositions("Bone marrow (1)\nCorrect option: 1 Bone marrow", bone)).toEqual([1]);
  });
  it("is left off when the position given is not one of the options", () => {
    expect(withCorrectOption("Pupil (1)", eye, [7])).toBe("Pupil (1)");
    expect(withCorrectOption("Pupil (1)", eye, [])).toBe("Pupil (1)");
  });
  it("is found from a mark scheme that is only the option's wording or letter", () => {
    expect(correctPositions("Pupil (1)", eye)).toEqual([3]);
    expect(correctPositions("C", eye)).toEqual([3]);
    expect(correctPositions("Scapula and Humerus (1)", cleanOptions([{ text: "Femur and Tibia" }, { text: "Scapula and Humerus" }, { text: "Radius and Ulna" }]))).toEqual([2]);
  });
  it("is not guessed from a mark scheme that says something else", () => {
    expect(correctPositions("The part that lets light in (1)", eye)).toEqual([]);
    expect(correctPositions("Pupil (1)\nAccept iris if explained", eye)).toEqual([]);
    expect(correctPositions("Correct option: E Lens", eye)).toEqual([]);
  });
});

describe("the option a student chose", () => {
  it("is read from the reader's note by letter, by wording or by both", () => {
    expect(chosenPositions("[chosen: C Pupil]", eye)).toEqual([3]);
    expect(chosenPositions("[chosen: C]", eye)).toEqual([3]);
    expect(chosenPositions("[chosen: Pupil]", eye)).toEqual([3]);
    expect(chosenPositions("[chosen: Bone marrow]", bone)).toEqual([1]);
    expect(chosenPositions("[chosen: 2 Ends of bone]", bone)).toEqual([2]);
  });
  it("is read from a position only when the count matches this question's boxes", () => {
    expect(chosenPositions("[chosen: 2nd box of 3]", bone)).toEqual([2]);
    expect(chosenPositions("[chosen: last box of 3]", bone)).toEqual([3]);
    // The reader counted a box belonging to the question above.
    expect(chosenPositions("[chosen: 2nd box of 4]", bone)).toBeNull();
    expect(chosenPositions("[chosen: middle box]", bone)).toBeNull();
  });
  it("is every option left standing, so two choices can be refused", () => {
    expect(chosenPositions("[chosen: A Iris] [chosen: C Pupil]", eye)).toEqual([1, 3]);
    expect(chosenPositions("[chosen: C Pupil] [chosen: C]", eye)).toEqual([3]);
  });
  it("is not taken from an unsure reading, a contradiction or extra words", () => {
    expect(chosenPositions("[chosen: B Cornea/C Pupil]", eye)).toBeNull();
    expect(chosenPositions("[chosen: C Retina]", eye)).toBeNull();
    expect(chosenPositions("[chosen: C Pupil] but then crossed out", eye)).toBeNull();
    expect(chosenPositions("[chosen: Lens]", eye)).toBeNull();
    expect(chosenPositions("", eye)).toBeNull();
  });
  it("is taken from what a teacher typed when correcting the reading", () => {
    expect(chosenPositions("Pupil", eye)).toEqual([3]);
    expect(chosenPositions("c", eye)).toEqual([3]);
    expect(chosenPositions("bone marrow", bone)).toEqual([1]);
    expect(chosenPositions("the middle one", bone)).toBeNull();
  });
  it("still reads the older reader notes", () => {
    expect(chosenPositions("[ticked box: C]", eye)).toEqual([3]);
    expect(chosenPositions("[ticked box: Bone marrow]", bone)).toEqual([1]);
    // What a reader wrote before it was shown the options: no use without knowing the boxes.
    expect(chosenPositions("[ticked box: middle option]", bone)).toBeNull();
    expect(chosenPositions("[ticked box: second option shown]", bone)).toBeNull();
  });
});
