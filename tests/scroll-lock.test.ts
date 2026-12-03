import test from "node:test";
import assert from "node:assert/strict";
import { lockPageScroll } from "../src/lib/scroll-lock";

test("overlapping drawer and dialog locks restore scrolling in either dismissal order", () => {
  for (const reversed of [false, true]) {
    const page = { body: { style: { overflow: "auto" } } } as Document;
    const drawer = lockPageScroll(page);
    const dialog = lockPageScroll(page);
    const [first, last] = reversed ? [dialog, drawer] : [drawer, dialog];
    assert.equal(page.body.style.overflow, "hidden");
    first();
    assert.equal(page.body.style.overflow, "hidden");
    first();
    assert.equal(page.body.style.overflow, "hidden");
    last();
    assert.equal(page.body.style.overflow, "auto");
    const reopened = lockPageScroll(page);
    assert.equal(page.body.style.overflow, "hidden");
    reopened();
    assert.equal(page.body.style.overflow, "auto");
  }
});
