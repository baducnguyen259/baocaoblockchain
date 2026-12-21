import { test } from "node:test";
import assert from "node:assert/strict";
import { gpa } from "../shared/gpa.js";

test("GPA includes zero and uses graded credits only", () => {
  const row = (scoreHundredths, credits = 1) => ({ scoreHundredths, credits });
  assert.equal(gpa([row(null)]), "Chưa có điểm");
  assert.equal(gpa([row(850,3),row(0),row(null,5)]), "6.38/10 · 3.00/4 · Khá");
  assert.equal(gpa([row(700),row(550),row(400)]), "5.50/10 · 2.00/4 · Trung bình");
});
