import test from "node:test";
import assert from "node:assert/strict";
import { apiRequest, apiRequestWithResponse } from "../src/services/api.js";

test("confirmed transport retains HTTP status while JSON callers keep their response shape", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return Response.json(
      { workspace: { id: "owned-workspace" } },
      { status: 201 },
    );
  });
  const options = { method: "POST", body: new FormData() };
  assert.deepEqual(
    await apiRequestWithResponse("/upload", options, "test-token"),
    {
      status: 201,
      data: { workspace: { id: "owned-workspace" } },
    },
  );
  assert.deepEqual(await apiRequest("/upload", options, "test-token"), {
    workspace: { id: "owned-workspace" },
  });
  assert.equal(calls, 2);
});

test("confirmed transport retains 204 and both Retry-After interfaces without retrying", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return calls === 1
      ? new Response(null, { status: 204 })
      : Response.json(
          {
            detail: {
              code: "rate_limit_exceeded",
              message: "Wait",
              attempt_id: "attempt-1",
            },
          },
          { status: 429, headers: { "Retry-After": "17" } },
        );
  });
  assert.deepEqual(
    await apiRequestWithResponse("/me/preferences", {}, "test-token"),
    {
      status: 204,
      data: null,
    },
  );
  await assert.rejects(
    apiRequestWithResponse("/upload", {}, "test-token"),
    (error) => {
      assert.equal(error.retryAfter, "17");
      assert.equal(error.retryAfterSeconds, 17);
      assert.equal(error.attemptId, "attempt-1");
      return true;
    },
  );
  assert.equal(calls, 2);
});
