import { test } from "node:test";
import assert from "node:assert/strict";
import { isAuthReturn } from "../src/authLink.ts";

test("the return from Quran ID is not a screen", () => {
  for (const p of ["saff://auth?code=a&state=b", "saff://auth/?error=access_denied", "/auth?code=a", "auth", "saff:///auth?code=a"]) {
    assert.equal(isAuthReturn(p), true, p);
  }
});

test("other links still open their screens", () => {
  for (const p of ["saff://pray", "/", "", "/prayer/auth", "saff://authors", "exp://192.168.1.2:8081", "saff://prayer/1?x=auth"]) {
    assert.equal(isAuthReturn(p), false, p);
  }
});
