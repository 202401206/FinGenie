import test from "node:test";
import assert from "node:assert";
import {
  normalizeError,
  ApiError,
  isRecoveryPending,
  isAbortError,
  parseRetryAfter,
  setUnauthorizedHandler,
  uploadBankStatement,
  apiRequest,
} from "../src/services/api.js";

test("normalizeError handles structured detail object and preserves code, message, attemptId, operationId", () => {
  const err = normalizeError(
    503,
    {
      detail: {
        code: "reconciliation_required",
        message: "Upload completion could not be confirmed.",
        attempt_id: "att-123",
        operation_id: "op-456",
      },
    },
    45,
  );
  assert.strictEqual(err.status, 503);
  assert.strictEqual(err.code, "reconciliation_required");
  assert.strictEqual(err.message, "Upload completion could not be confirmed.");
  assert.strictEqual(err.attemptId, "att-123");
  assert.strictEqual(err.operationId, "op-456");
  assert.strictEqual(err.retryAfterSeconds, 45);
});

test("normalizeError handles FastAPI 422 array of validation errors", () => {
  const err = normalizeError(422, {
    detail: [{ loc: ["body", "file"], msg: "field required" }],
  });
  assert.strictEqual(err.status, 422);
  assert.strictEqual(err.code, "validation_error");
  assert.strictEqual(err.message, "file: field required");
});

test("normalizeError handles string detail message without overwriting with generic fallback", () => {
  const err = normalizeError(409, { detail: "Document conflict occurred." });
  assert.strictEqual(err.status, 409);
  assert.strictEqual(err.code, "http_409");
  assert.strictEqual(err.message, "Document conflict occurred.");
});

test("normalizeError applies standard fallback messages when detail is absent", () => {
  const err401 = normalizeError(401, {});
  assert.strictEqual(
    err401.message,
    "Your session has expired. Please sign in again.",
  );

  const err404 = normalizeError(404, {});
  assert.strictEqual(err404.message, "Workspace or document not found.");

  const err413 = normalizeError(413, {});
  assert.strictEqual(
    err413.message,
    "File is too large. Maximum supported size is 5 MiB.",
  );

  const err429 = normalizeError(429, {});
  assert.strictEqual(
    err429.message,
    "Too many requests. Please slow down and try again shortly.",
  );

  const err503 = normalizeError(503, {});
  assert.strictEqual(
    err503.message,
    "Service temporarily unavailable. Please retry shortly.",
  );
});

test("isRecoveryPending identifies 503 recovery codes correctly", () => {
  const recErr = new ApiError(503, "reconciliation_required", "Pending", null);
  assert.strictEqual(isRecoveryPending(recErr), true);

  const cleanErr = new ApiError(503, "cleanup_required", "Pending", null);
  assert.strictEqual(isRecoveryPending(cleanErr), true);

  const conflictErr = new ApiError(503, "state_conflict", "Pending", null);
  assert.strictEqual(isRecoveryPending(conflictErr), true);

  const genericErr = new ApiError(503, "http_503", "Unavailable", null);
  assert.strictEqual(isRecoveryPending(genericErr), false);

  const otherErr = new ApiError(404, "not_found", "Not found", null);
  assert.strictEqual(isRecoveryPending(otherErr), false);
});

test("parseRetryAfter parses numeric seconds and HTTP dates correctly", () => {
  assert.strictEqual(parseRetryAfter("30"), 30);
  assert.strictEqual(parseRetryAfter("0"), 0);
  assert.strictEqual(parseRetryAfter("invalid"), null);
  assert.strictEqual(parseRetryAfter(null), null);
  assert.strictEqual(parseRetryAfter(undefined), null);

  // Future date
  const futureDate = new Date(Date.now() + 60000).toUTCString();
  const parsedFuture = parseRetryAfter(futureDate);
  assert.strictEqual(typeof parsedFuture, "number");
  assert.ok(parsedFuture >= 58 && parsedFuture <= 62);
});

test("isAbortError distinguishes AbortError from general errors", () => {
  const abortErr = new Error("The operation was aborted");
  abortErr.name = "AbortError";
  assert.strictEqual(isAbortError(abortErr), true);

  const customAbort = new ApiError(0, "aborted", "Request cancelled");
  assert.strictEqual(isAbortError(customAbort), true);

  const normalErr = new Error("Failed to fetch");
  assert.strictEqual(isAbortError(normalErr), false);
  assert.strictEqual(isAbortError(null), false);
});

test("uploadBankStatement validates file presence and 5 MiB limit", async () => {
  await assert.rejects(
    async () => {
      await uploadBankStatement(null);
    },
    (err) => err.status === 400 && err.code === "missing_file",
  );

  const fakeOversizedFile = {
    name: "statement.csv",
    size: 6 * 1024 * 1024, // 6 MiB
  };

  await assert.rejects(
    async () => {
      await uploadBankStatement(fakeOversizedFile);
    },
    (err) => err.status === 413 && err.code === "file_too_large",
  );
});

test("apiRequest attaches Authorization Bearer token header on protected calls", async () => {
  const originalFetch = global.fetch;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    };
  };

  try {
    await apiRequest("/test", { method: "GET" }, "mock-jwt-token-xyz");
    assert.ok(capturedHeaders);
    assert.strictEqual(
      capturedHeaders["Authorization"],
      "Bearer mock-jwt-token-xyz",
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest with auth: false does not attach Authorization header", async () => {
  const originalFetch = global.fetch;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    };
  };

  try {
    await apiRequest(
      "/health",
      { method: "GET", auth: false },
      "mock-jwt-token-xyz",
    );
    assert.ok(capturedHeaders);
    assert.strictEqual(capturedHeaders["Authorization"], undefined);
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest signals unauthorizedHandler on 401 but not on /me", async () => {
  const originalFetch = global.fetch;
  let handlerCalledWith = null;

  setUnauthorizedHandler((err) => {
    handlerCalledWith = err;
  });

  try {
    // 401 on /workspaces should trigger handler
    global.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({ detail: "Token expired" }),
    });

    await assert.rejects(
      async () => {
        await apiRequest("/workspaces", { method: "GET" }, "token-xyz");
      },
      (err) => err.status === 401,
    );
    assert.ok(handlerCalledWith);
    assert.strictEqual(handlerCalledWith.status, 401);

    // 401 on /me must NOT trigger handler to avoid infinite verification loop
    handlerCalledWith = null;
    await assert.rejects(
      async () => {
        await apiRequest("/me", { method: "GET" }, "token-xyz");
      },
      (err) => err.status === 401,
    );
    assert.strictEqual(handlerCalledWith, null);
  } finally {
    setUnauthorizedHandler(null);
    global.fetch = originalFetch;
  }
});

test("uploadBankStatement sends multipart request with exact contract fields", async () => {
  const originalFetch = global.fetch;
  let capturedBody = null;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedBody = options.body;
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 201,
      json: async () => ({
        workspace: { id: "ws-123", name: "Test" },
        document: { id: "doc-123", status: "parsed" },
      }),
    };
  };

  try {
    const fakeFile = {
      name: "bank.csv",
      size: 1024,
    };

    await uploadBankStatement(fakeFile, "business", "token-abc");
    assert.ok(capturedBody);
    // Let browser set multipart Content-Type automatically (boundary included)
    assert.strictEqual(capturedHeaders["Content-Type"], undefined);
    assert.strictEqual(capturedHeaders["Authorization"], "Bearer token-abc");
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest preserves caller Idempotency-Key and custom headers", async () => {
  const originalFetch = global.fetch;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    };
  };

  try {
    await apiRequest(
      "/workspaces",
      {
        method: "POST",
        headers: {
          "Idempotency-Key": "idem-key-777",
          "X-Custom-Client": "FinGenie-Test",
        },
      },
      "test-token",
    );

    assert.ok(capturedHeaders);
    assert.strictEqual(capturedHeaders["Idempotency-Key"], "idem-key-777");
    assert.strictEqual(capturedHeaders["X-Custom-Client"], "FinGenie-Test");
    assert.strictEqual(capturedHeaders["Authorization"], "Bearer test-token");
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest strips caller content-type on FormData regardless of casing", async () => {
  const originalFetch = global.fetch;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    };
  };

  try {
    const fakeFormData = new FormData();
    fakeFormData.append("test", "val");

    // Pass lowercase 'content-type' in headers
    await apiRequest(
      "/upload",
      {
        method: "POST",
        body: fakeFormData,
        headers: {
          "content-type": "application/json",
          "X-Request-Id": "req-123",
        },
      },
      "test-token",
    );

    assert.ok(capturedHeaders);
    assert.strictEqual(capturedHeaders["content-type"], undefined);
    assert.strictEqual(capturedHeaders["Content-Type"], undefined);
    assert.strictEqual(capturedHeaders["X-Request-Id"], "req-123");
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest replaces case-variant authorization header with canonical Bearer", async () => {
  const originalFetch = global.fetch;
  let capturedHeaders = null;

  global.fetch = async (url, options) => {
    capturedHeaders = options.headers;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    };
  };

  try {
    await apiRequest(
      "/me",
      {
        method: "GET",
        headers: {
          authorization: "Old-Scheme old-token",
        },
      },
      "new-token",
    );

    assert.ok(capturedHeaders);
    assert.strictEqual(capturedHeaders["authorization"], undefined);
    assert.strictEqual(capturedHeaders["Authorization"], "Bearer new-token");
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest strictly rejects external, protocol-relative, or backslash endpoints without fetch", async () => {
  const originalFetch = global.fetch;
  let fetchCalled = false;

  global.fetch = async () => {
    fetchCalled = true;
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    const maliciousEndpoints = [
      "https://attacker.example/api",
      "http://attacker.example/api",
      "//attacker.example/api",
      "/\\attacker.example/api",
      "\\malicious\\path",
      "",
      "   ",
      null,
    ];

    for (const ep of maliciousEndpoints) {
      await assert.rejects(
        async () => {
          await apiRequest(ep, { method: "GET" }, "test-token");
        },
        (err) => err instanceof ApiError && err.code === "invalid_endpoint",
        `Endpoint '${ep}' should be rejected as invalid_endpoint`,
      );
    }

    assert.strictEqual(
      fetchCalled,
      false,
      "fetch must never be called for rejected endpoints",
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest passes failedToken to unauthorizedHandler on 401", async () => {
  const originalFetch = global.fetch;
  let capturedError = null;
  let capturedFailedToken = null;

  setUnauthorizedHandler((err, token) => {
    capturedError = err;
    capturedFailedToken = token;
  });

  try {
    global.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => null },
      json: async () => ({ detail: "Token expired" }),
    });

    await assert.rejects(
      async () => {
        await apiRequest(
          "/workspaces",
          { method: "GET" },
          "token-of-account-a",
        );
      },
      (err) => err.status === 401,
    );

    assert.ok(capturedError);
    assert.strictEqual(capturedError.status, 401);
    assert.strictEqual(capturedFailedToken, "token-of-account-a");
  } finally {
    setUnauthorizedHandler(null);
    global.fetch = originalFetch;
  }
});

test("apiRequest returns null for 204 No Content responses", async () => {
  const originalFetch = global.fetch;

  global.fetch = async () => ({
    ok: true,
    status: 204,
  });

  try {
    const result = await apiRequest(
      "/workspaces/1",
      { method: "DELETE" },
      "test-token",
    );
    assert.strictEqual(result, null);
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest throws aborted ApiError when AbortSignal triggers", async () => {
  const originalFetch = global.fetch;

  global.fetch = async () => {
    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  };

  try {
    await assert.rejects(
      async () => {
        await apiRequest("/workspaces", { method: "GET" }, "test-token");
      },
      (err) =>
        err instanceof ApiError && err.code === "aborted" && err.status === 0,
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("apiRequest preserves structured details and readable Retry-After headers", async (t) => {
  const detail = { code: "rate_limit_unavailable", message: "Try later." };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { detail },
      { status: 503, headers: { "Retry-After": "17" } },
    ),
  );
  await assert.rejects(
    apiRequest(
      "/workspaces/test/summary",
      { method: "POST", body: "{}" },
      "fake-token",
    ),
    (error) => {
      assert.equal(error.status, 503);
      assert.equal(error.code, detail.code);
      assert.deepEqual(error.rawDetail, detail);
      assert.equal(error.retryAfter, "17");
      return true;
    },
  );
});
