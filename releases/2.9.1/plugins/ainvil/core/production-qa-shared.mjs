import { executionFingerprint } from "./execution-contract.mjs";

export const digest = executionFingerprint;

export function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

export function rows(value, label, maximum, minimum = 0) {
  requireThat(Array.isArray(value) && value.length >= minimum && value.length <= maximum,
    `${label} must contain ${minimum}–${maximum} entries`);
  return value;
}

export function object(value, label) {
  requireThat(value && typeof value === "object" && !Array.isArray(value), `${label} must be an object`);
  return value;
}

export function identifier(value, label) {
  requireThat(typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value), `Invalid ${label}`);
  return value;
}

export function finite(value, label, low = -Infinity, high = Infinity) {
  requireThat(Number.isFinite(value) && value >= low && value <= high, `Invalid ${label}`);
  return value;
}

export function integer(value, label, low, high) {
  requireThat(Number.isSafeInteger(value), `Invalid ${label}`);
  return finite(value, label, low, high);
}

export function index(items, label) {
  const result = new Map();
  for (const item of items) {
    const id = identifier(item?.id, `${label} ID`);
    requireThat(!result.has(id), `Duplicate ${label} ID: ${id}`);
    result.set(id, item);
  }
  return result;
}

export function findingsReport(findings, extra = {}) {
  const failures = findings.filter(({ severity }) => severity === "fail");
  const missing = findings.filter(({ severity }) => severity !== "fail");
  return {
    status: failures.length ? "Fail" : missing.length ? "Incomplete" : "Pass",
    findings: [...failures, ...missing].slice(0, 100), findingCount: findings.length, ...extra
  };
}
