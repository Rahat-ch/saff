import { test } from "node:test";
import assert from "node:assert/strict";
import { authorKey, withoutHidden } from "../src/community.ts";

const post = (id: string, username: string, name = "Same Name") => ({ id, author: { username, name } });
const posts = [post("1", "a"), post("2", "b"), post("3", "a")];
const ids = (l: { id: string }[]) => l.map((p) => p.id);

test("nothing is left out by default", () => assert.deepEqual(ids(withoutHidden(posts, [], [])), ["1", "2", "3"]));
test("a reported post is left out, not the author's others", () => assert.deepEqual(ids(withoutHidden(posts, [], ["1"])), ["2", "3"]));
test("blocking leaves out every post by that person, not others with the same name", () =>
  assert.deepEqual(ids(withoutHidden(posts, ["a"], [])), ["2"]));
test("a post without a username is blocked by name", () => assert.equal(authorKey(post("4", "", "Zayd")), "Zayd"));
