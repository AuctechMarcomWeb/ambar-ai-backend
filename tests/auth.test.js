/**
 * Auth service unit tests.
 *
 * These tests use mocked dependencies.
 * Run: npm test
 *
 * SMTP and database credentials are mocked here.
 * Integration tests (actual DB calls) require a live DATABASE_URL.
 */

import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { generateInitialPassword, verifyPassword } from "../utils/generatePassword.js";
import { generateOTP, hashOTP, verifyOTP } from "../utils/generateOTP.js";
import { parsePagination, buildPaginationMeta } from "../utils/pagination.js";

describe("generateInitialPassword", () => {
  it("extracts first name and appends @123", () => {
    expect(generateInitialPassword("Rahul Gautam")).toBe("Rahul@123");
    expect(generateInitialPassword("Amit Kumar")).toBe("Amit@123");
    expect(generateInitialPassword("Shubhangi Shrivastava")).toBe("Shubhangi@123");
  });

  it("handles single-word names", () => {
    expect(generateInitialPassword("Rahul")).toBe("Rahul@123");
  });

  it("preserves capitalization", () => {
    expect(generateInitialPassword("RAHUL Kumar")).toBe("RAHUL@123");
  });

  it("trims leading/trailing whitespace", () => {
    expect(generateInitialPassword("  Rahul  ")).toBe("Rahul@123");
  });
});

describe("verifyPassword (dev plaintext)", () => {
  it("returns true for matching password", async () => {
    expect(await verifyPassword("Rahul@123", "Rahul@123")).toBe(true);
  });

  it("returns false for non-matching password", async () => {
    expect(await verifyPassword("Wrong@123", "Rahul@123")).toBe(false);
  });
});

describe("OTP generation and verification", () => {
  it("generates a 6-digit string", () => {
    const otp = generateOTP();
    expect(otp).toMatch(/^\d{6}$/);
  });

  it("hashes OTP and verifies correctly", () => {
    const otp = generateOTP();
    const hash = hashOTP(otp);
    expect(verifyOTP(otp, hash)).toBe(true);
  });

  it("rejects wrong OTP against stored hash", () => {
    const otp = generateOTP();
    const hash = hashOTP(otp);
    expect(verifyOTP("000000", hash)).toBe(false);
  });

  it("produces different hashes for different OTPs", () => {
    const hash1 = hashOTP("123456");
    const hash2 = hashOTP("654321");
    expect(hash1).not.toBe(hash2);
  });
});

describe("parsePagination", () => {
  it("returns defaults when query is empty", () => {
    const result = parsePagination({});
    expect(result.page).toBe(1);
    expect(result.limit).toBe(10);
    expect(result.skip).toBe(0);
    expect(result.isPagination).toBe(true);
  });

  it("computes correct skip", () => {
    const { skip } = parsePagination({ page: "3", limit: "10" });
    expect(skip).toBe(20);
  });

  it("caps limit at 100", () => {
    const { limit } = parsePagination({ limit: "500" });
    expect(limit).toBe(100);
  });

  it("sets isPagination=false when specified", () => {
    const { isPagination } = parsePagination({ isPagination: "false" });
    expect(isPagination).toBe(false);
  });
});

describe("buildPaginationMeta", () => {
  it("builds correct paginated meta", () => {
    const meta = buildPaginationMeta({
      isPagination: true,
      totalRecords: 100,
      page: 2,
      limit: 10,
    });
    expect(meta.totalPages).toBe(10);
    expect(meta.currentPage).toBe(2);
    expect(meta.hasNextPage).toBe(true);
    expect(meta.hasPreviousPage).toBe(true);
  });

  it("builds non-paginated meta", () => {
    const meta = buildPaginationMeta({ isPagination: false, totalRecords: 42 });
    expect(meta.isPagination).toBe(false);
    expect(meta.totalRecords).toBe(42);
    expect(meta.totalPages).toBeUndefined();
  });
});
