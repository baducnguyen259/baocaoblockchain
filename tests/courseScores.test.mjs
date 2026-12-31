import test from "node:test";
import assert from "node:assert/strict";
import { calculateScores } from "../frontend/src/utils/courseScores.js";

test("2–4 tín chỉ cần lần lượt 1–3 điểm thành phần và điểm cuối kỳ", () => {
  assert.deepEqual(calculateScores(2, { regular1: 0, finalExam: 10 }), { regularAverage: 0, score: 7 });
  assert.deepEqual(calculateScores(3, { regular1: 7, regular2: 7.5, finalExam: 8 }), { regularAverage: 7.3, score: 7.79 });
  assert.deepEqual(calculateScores(4, { regular1: 7.1, regular2: 7.2, regular3: 7.3, finalExam: 0 }), { regularAverage: 7.2, score: 2.16 });
  assert.deepEqual(calculateScores(2, { regular1: 7.01, finalExam: 8.25 }), { regularAverage: 7.1, score: 7.91 });
});

test("8 tín chỉ giữ nguyên điểm TB nhập trực tiếp và chờ điểm thi", () => {
  assert.deepEqual(calculateScores(8, { regularAverage: 8.25 }), { regularAverage: 8.25, score: "" });
  assert.deepEqual(calculateScores(8, { regularAverage: 8.25, finalExam: 9 }), { regularAverage: 8.25, score: 8.78 });
});

test("Thiếu điểm, sai thang điểm hoặc sai tín chỉ thì chưa có tổng kết", () => {
  const marks = { regular1: 8, finalExam: 9 };
  for (const credits of [1, 3, 4, 5, 2.5]) assert.equal(calculateScores(credits, marks).score, "");
  for (const finalExam of [undefined, -1, 11, 7.111]) {
    assert.deepEqual(calculateScores(2, { regular1: 8, finalExam }), { regularAverage: 8, score: "" });
  }
});
