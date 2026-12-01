import { describe, expect, it } from "vitest";
import {
  extractHashtags,
  MAX_HASHTAGS_PER_POST,
  normalizeHashtagParam,
} from "../lib/hashtags.js";

describe("hashtags utility", () => {
  describe("extractHashtags", () => {
    it("extracts, lowercases, and deduplicates hashtags from captions", () => {
      expect(
        extractHashtags(
          "Morning walk at #CubbonPark with my #GoldenRetriever! Love #cubbonpark #Puppy_Life",
        ),
      ).toEqual(["#cubbonpark", "#goldenretriever", "#puppy_life"]);
    });

    it("ignores embedded hashes inside words or URLs", () => {
      expect(
        extractHashtags("Check https://example.com/page#section and word#notatag but #RealTag!"),
      ).toEqual(["#realtag"]);
    });

    it("caps extracted tags at MAX_HASHTAGS_PER_POST", () => {
      const many = Array.from({ length: 25 }, (_, i) => `#tag${i + 1}`).join(" ");
      const extracted = extractHashtags(many);
      expect(extracted).toHaveLength(MAX_HASHTAGS_PER_POST);
      expect(extracted[0]).toBe("#tag1");
      expect(extracted[14]).toBe("#tag15");
    });

    it("handles empty or null captions safely", () => {
      expect(extractHashtags("")).toEqual([]);
      expect(extractHashtags(null)).toEqual([]);
      expect(extractHashtags(undefined)).toEqual([]);
    });
  });

  describe("normalizeHashtagParam", () => {
    it("normalizes bare or hash-prefixed query params to lowercase #tag", () => {
      expect(normalizeHashtagParam("GoldenRetriever")).toBe("#goldenretriever");
      expect(normalizeHashtagParam("#Cubbon_Park")).toBe("#cubbon_park");
      expect(normalizeHashtagParam("  ##IndieDogs  ")).toBe("#indiedogs");
    });

    it("returns null for empty or invalid hashtag params", () => {
      expect(normalizeHashtagParam("")).toBeNull();
      expect(normalizeHashtagParam("#")).toBeNull();
      expect(normalizeHashtagParam("bad tag!")).toBeNull();
      expect(normalizeHashtagParam(undefined)).toBeNull();
    });
  });
});
