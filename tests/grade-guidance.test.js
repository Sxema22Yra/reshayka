"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildGradeGuidance } = require("../grade-guidance");

test("AI guidance exists for every supported grade and subject", () => {
  const subjects = ["Математика", "Алгебра", "Геометрия", "Русский язык", "Физика", "Биология"];
  for (let grade = 5; grade <= 11; grade++) {
    for (const subject of subjects) {
      const guidance = buildGradeGuidance(grade, subject);
      assert.match(guidance, new RegExp(String(grade) + " класс"));
      assert.ok(guidance.includes(subject));
      assert.ok(guidance.includes("решай доступным ученику способом"));
    }
  }
});

test("unsupported grade and subject are rejected", () => {
  assert.throws(() => buildGradeGuidance(4, "Математика"));
  assert.throws(() => buildGradeGuidance(7, "Химия"));
});

test("lower grades are explicitly protected from advanced topics", () => {
  assert.match(buildGradeGuidance(5, "Математика"), /Не применяй отрицательные числа/);
  assert.match(buildGradeGuidance(6, "Алгебра"), /Не используй квадратные уравнения/);
  assert.match(buildGradeGuidance(9, "Алгебра"), /не используй логарифмы и производные/);
});
