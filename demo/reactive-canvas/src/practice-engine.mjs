import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_QUESTIONS_PATH = path.resolve(__dirname, "..", "data-seed", "questions.json");

export function loadSeedQuestions(filePath = DEFAULT_QUESTIONS_PATH) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8").trim();
  return raw ? JSON.parse(raw) : [];
}

function parseNumericValue(raw) {
  const text = String(raw ?? "").trim().replace(/,/g, "");
  if (!text) return NaN;
  if (/^[+-]?\d+(?:\.\d+)?\/[+-]?\d+(?:\.\d+)?$/.test(text)) {
    const [num, den] = text.split("/").map(Number);
    if (den === 0) return NaN;
    return num / den;
  }
  return Number(text);
}

function normalizeSentence(str) {
  return String(str ?? "")
    .trim()
    .replace(/[.?!]+$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Replicates English Test's 7-type grading logic uniformly.
 */
export function gradeAnswer(question, userAnswer) {
  const type = question.type;

  if (type === "single_choice") {
    const expected = String(question.answer || "").trim().toUpperCase();
    const actual = String(userAnswer || "").trim().toUpperCase();
    return {
      isCorrect: Boolean(actual) && actual === expected,
      userSummary: actual || "(未作答)",
      correctSummary: expected,
    };
  }

  if (type === "multi_choice") {
    const expectedList = Array.isArray(question.answer) ? question.answer : [];
    const actualList = Array.isArray(userAnswer) ? userAnswer : [];
    const expNorm = [...new Set(expectedList.map((x) => String(x).trim().toUpperCase()))].sort();
    const actNorm = [...new Set(actualList.map((x) => String(x).trim().toUpperCase()))].sort();
    const isCorrect =
      expNorm.length > 0 &&
      expNorm.length === actNorm.length &&
      expNorm.every((v, idx) => v === actNorm[idx]);
    return {
      isCorrect,
      userSummary: actNorm.join(", ") || "(未作答)",
      correctSummary: expNorm.join(", "),
    };
  }

  if (type === "numeric") {
    const expectedNum = parseNumericValue(question.answer);
    const actualNum = parseNumericValue(userAnswer);
    const isCorrect =
      Number.isFinite(expectedNum) &&
      Number.isFinite(actualNum) &&
      Math.abs(expectedNum - actualNum) <= 1e-6;
    return {
      isCorrect,
      userSummary: String(userAnswer ?? "").trim() || "(未作答)",
      correctSummary: String(question.answer),
    };
  }

  if (type === "complete_words" || type === "fill_blank") {
    const blanks = question.blanks || [];
    const answers = Array.isArray(userAnswer) ? userAnswer : [userAnswer];
    const details = blanks.map((b, idx) => {
      const prefix = String(b.prefix || "").trim();
      const suffix = String(b.answer || "").trim();
      const fullWord = `${prefix}${suffix}`;
      const rawInput = String(answers[idx] ?? "").trim();
      const lowerInput = rawInput.toLowerCase();
      const ok =
        lowerInput.length > 0 &&
        (lowerInput === suffix.toLowerCase() || lowerInput === fullWord.toLowerCase());
      return {
        index: idx,
        prefix,
        expectedSuffix: suffix,
        expectedFull: fullWord,
        actual: rawInput,
        isCorrect: ok,
      };
    });
    const isCorrect = details.length > 0 && details.every((d) => d.isCorrect);
    return {
      isCorrect,
      details,
      userSummary: details
        .map((d) =>
          d.actual
            ? d.actual.toLowerCase().startsWith(d.prefix.toLowerCase())
              ? d.actual
              : `${d.prefix}[${d.actual}]`
            : "(空)"
        )
        .join(" / "),
      correctSummary: details.map((d) => d.expectedFull).join(" / "),
    };
  }

  if (type === "build_sentence") {
    const expected = normalizeSentence(question.answer);
    const actual = normalizeSentence(userAnswer);
    return {
      isCorrect: Boolean(actual) && actual === expected,
      userSummary: String(userAnswer || "").trim() || "(未作答)",
      correctSummary: String(question.answer || ""),
    };
  }

  if (type === "read_select") {
    const expectedBool = Boolean(question.answer);
    let actualBool = null;
    if (typeof userAnswer === "boolean") {
      actualBool = userAnswer;
    } else if (typeof userAnswer === "string") {
      if (userAnswer.toLowerCase() === "true") actualBool = true;
      if (userAnswer.toLowerCase() === "false") actualBool = false;
    }
    return {
      isCorrect: actualBool !== null && actualBool === expectedBool,
      userSummary: actualBool === null ? "(未作答)" : actualBool ? "真实词 (True)" : "伪词 (False)",
      correctSummary: expectedBool ? "真实词 (True)" : "伪词 (False)",
    };
  }

  return {
    isCorrect: false,
    userSummary: String(userAnswer ?? ""),
    correctSummary: String(question.answer ?? ""),
  };
}

export function filterQuestions(questions, filters = {}, wrongQuestionIds = new Set()) {
  let list = [...questions];
  if (filters.exam && filters.exam !== "ALL") {
    const target = String(filters.exam).toUpperCase();
    list = list.filter((q) => String(q.exam).toUpperCase() === target);
  }
  if (filters.type && filters.type !== "ALL") {
    list = list.filter((q) => q.type === filters.type);
  }
  if (filters.wrongOnly) {
    list = list.filter((q) => wrongQuestionIds.has(q.id));
  }
  return list;
}
