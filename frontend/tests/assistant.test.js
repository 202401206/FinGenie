import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantPage } from "../src/features/assistant/AssistantPage.jsx";
import {
  CALCULATIONS,
  SUGGESTIONS,
} from "../src/features/assistant/catalog.js";
import {
  describeChatError,
  isValidQuestion,
  messageLength,
  requestAssistantReply,
  retryDeadline,
} from "../src/features/assistant/chatService.js";
import { createConversation } from "../src/features/assistant/conversation.js";
import {
  buildDemoReply,
  DEMO_DOCUMENTS,
  requestDemoReply,
} from "../src/features/assistant/demoChat.js";

const REPLY = {
  text: "Here are your results.",
  calculation_ids: [],
  source_refs: [],
  disclaimer: "This is not financial advice.",
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const newConversation = (workspaceId = "workspace") =>
  createConversation({ retryAt: 0 }, workspaceId);

test("chat sends a single message to the encoded workspace with the captured token", async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json(REPLY),
  );
  const message = "Net cash flow?\nUse the entire statement.";
  const result = await requestAssistantReply({
    workspaceId: "workspace/id",
    token: "account-token",
    message,
    signal: controller.signal,
  });
  assert.equal(fetch.mock.callCount(), 1);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.ok(url.endsWith("/workspaces/workspace%2Fid/chat"));
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, "Bearer account-token");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.equal(options.signal, controller.signal);
  assert.deepEqual(JSON.parse(options.body), { message });
  assert.deepEqual(result, REPLY);
});

test("chat requires a captured token and rejects malformed answers", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ...REPLY, source_refs: [{ document_id: "doc" }] }),
  );
  const question = { workspaceId: "workspace", message: "Question" };
  await assert.rejects(requestAssistantReply(question), { status: 401 });
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(requestAssistantReply({ ...question, token: "jwt" }), {
    code: "invalid_chat_response",
  });
});

test("the shared client exposes Retry-After and the chat service honors both formats", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { detail: { code: "rate_limit_exceeded" } },
      {
        status: 429,
        headers: { "Retry-After": "7" },
      },
    ),
  );
  const now = Date.UTC(2026, 0, 1);
  await assert.rejects(
    requestAssistantReply({
      workspaceId: "workspace",
      token: "jwt",
      message: "Hello",
    }),
    (error) => describeChatError(error, now).retryAt === now + 7000,
  );
  assert.equal(
    retryDeadline(new Date(now + 2000).toUTCString(), now),
    now + 2000,
  );
  assert.equal(retryDeadline(new Date(now - 2000).toUTCString(), now), now);
  assert.equal(retryDeadline("0", now), now);
  assert.equal(retryDeadline("1.5", now), null);
  assert.equal(describeChatError({ status: 429 }, now).retryAt, now + 10000);
  assert.equal(
    describeChatError(
      { status: 503, code: "rate_limit_unavailable", retryAfter: "12" },
      now,
    ).retryAt,
    now + 12000,
  );
});

test("question validation uses Unicode code points and rejects blank input", () => {
  assert.equal(messageLength("💸".repeat(2000)), 2000);
  assert.equal(isValidQuestion("💸".repeat(2000)), true);
  assert.equal(isValidQuestion("💸".repeat(2001)), false);
  assert.equal(isValidQuestion(" ".repeat(2000) + "a"), false);
  assert.equal(isValidQuestion(" \t\n"), false);
  assert.equal(isValidQuestion("Cash flow?\nFor the statement period."), true);
});

test("a conversation survives subscriber navigation and accepts one independent request at a time", async () => {
  const conversation = newConversation();
  const reply = deferred();
  const requests = [];
  const ask = (message) => {
    requests.push(message);
    return reply.promise;
  };
  const unsubscribe = conversation.subscribe(() => {});
  assert.equal(conversation.send("What was my cash flow?", ask), true);
  assert.equal(conversation.send("What was my cash flow?", ask), false);
  assert.equal(conversation.send("A different question", ask), false);
  assert.equal(conversation.getSnapshot().pending, true);
  unsubscribe();
  reply.resolve(REPLY);
  await reply.promise;
  assert.equal(conversation.getSnapshot().turns[0].response, REPLY);

  assert.equal(conversation.send("How much went out?", ask), true);
  await reply.promise;
  assert.deepEqual(requests, ["What was my cash flow?", "How much went out?"]);
  assert.equal(conversation.getSnapshot().turns.length, 2);
});

test("clearing aborts requests and ignores late successes and failures", async () => {
  const conversation = newConversation();
  const oldReply = deferred();
  const newReply = deferred();
  let oldSignal;
  assert.equal(
    conversation.send("Old question", (_message, signal) => {
      oldSignal = signal;
      return oldReply.promise;
    }),
    true,
  );
  conversation.clear();
  assert.equal(oldSignal.aborted, true);
  assert.equal(
    conversation.send("New question", () => newReply.promise),
    true,
  );

  oldReply.resolve(REPLY);
  await oldReply.promise;
  assert.equal(conversation.getSnapshot().turns[0].message, "New question");
  assert.equal(conversation.getSnapshot().turns[0].status, "pending");

  conversation.clear();
  newReply.reject({ status: 429, retryAfter: "60" });
  await newReply.promise.catch(() => {});
  assert.equal(conversation.getSnapshot().retryAt, 0);
  assert.equal(conversation.getSnapshot().turns.length, 0);
});

test("retry reuses the original turn and cooldown survives clear and workspace switches", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const rateLimit = { retryAt: 0 };
  const conversation = createConversation(rateLimit, "first");
  assert.equal(
    conversation.send("My question", async () => {
      throw { status: 429, retryAfter: "5" };
    }),
    true,
  );
  await Promise.resolve();
  const [failed] = conversation.getSnapshot().turns;
  assert.equal(failed.status, "failed");
  assert.equal(conversation.getSnapshot().retryAt, 6000);

  const switched = createConversation(rateLimit, "second");
  assert.deepEqual(switched.getSnapshot().turns, []);
  assert.equal(
    conversation.retry(failed.id, async () => REPLY),
    false,
  );
  assert.equal(
    switched.send("Another question", async () => REPLY),
    false,
  );
  assert.equal(
    newConversation().send("Different account", async () => REPLY),
    true,
  );
  switched.clear();
  assert.equal(switched.getSnapshot().retryAt, 6000);

  t.mock.timers.setTime(6000);
  assert.equal(
    conversation.retry(failed.id, async (message) => {
      assert.equal(message, "My question");
      return REPLY;
    }),
    true,
  );
  await Promise.resolve();
  assert.deepEqual(conversation.getSnapshot().turns, [
    {
      id: failed.id,
      message: "My question",
      status: "answered",
      response: REPLY,
    },
  ]);
});

test("loss of workspace or account access clears turns and blocks further sends", async () => {
  for (const [status, block] of [
    [401, "auth"],
    [403, "auth"],
    [404, "workspace"],
  ]) {
    const conversation = newConversation();
    conversation.send("Question containing account data", async () => REPLY);
    await Promise.resolve();
    conversation.send("Another question", async () => {
      throw { status };
    });
    await Promise.resolve();
    assert.deepEqual(conversation.getSnapshot().turns, []);
    assert.equal(conversation.getSnapshot().blocked.block, block);
    assert.equal(
      conversation.send("Question", async () => REPLY),
      false,
    );
  }
});

test("chat failures are actionable without displaying raw backend details", () => {
  for (const [status, code, copy] of [
    [409, "document_not_ready", /document.*unavailable/],
    [409, "analysis_not_ready", /reliable analysis/],
    [502, "ai_validation_failed", /numeric verification/],
    [502, "ai_provider_error", /AI provider/],
    [503, "provider_unavailable", /temporarily unavailable/],
  ]) {
    const failure = describeChatError({
      status,
      code,
      message: "internal details",
    });
    assert.match(failure.message, copy);
    assert.doesNotMatch(failure.message, /internal details/);
    assert.equal(failure.retryable, true);
  }
});

test("every demo suggestion computes its own result with sample provenance", () => {
  const figures = [
    [/₹69,000\.00/, /₹97,500\.00/, /₹28,500\.00/, /₹1,09,000\.00/],
    [/₹2,40,000\.00/, /2\.00×/, /Reconciled.*₹0\.00/],
  ];
  Object.entries(SUGGESTIONS).forEach(([type, ids], documentIndex) => {
    ids.forEach((id, index) => {
      const reply = buildDemoReply(type, CALCULATIONS[id].question);
      assert.deepEqual(reply.calculation_ids, [id]);
      assert.match(reply.text, figures[documentIndex][index]);
      assert.match(reply.disclaimer, /Sample data/);
      assert.equal(reply.source_refs[0].document_id, DEMO_DOCUMENTS[type].id);
      assert.ok(reply.source_refs[0].source_rows.length);
    });
  });
  const bank = buildDemoReply(
    "bank_statement",
    "Compare total deposits and total spending.",
  );
  assert.equal(bank.calculation_ids.length, 2);
  assert.deepEqual(bank.source_refs[0].source_rows, [6, 7, 8, 9]);
  for (const question of [
    "Forecast next month's cash flow.",
    "What is my credit score?",
    "What is my current ratio?",
  ]) {
    const unsupported = buildDemoReply("bank_statement", question);
    assert.match(unsupported.text, /don’t have a tool/);
    assert.deepEqual(unsupported.calculation_ids, []);
    assert.deepEqual(unsupported.source_refs, []);
  }
});

test("demo transport stays local for successes, simulated failures and cancellation", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected network call");
  });
  const controller = new AbortController();
  const options = {
    type: "bank_statement",
    message: "What were my total deposits?",
    signal: controller.signal,
  };
  const success = requestDemoReply(options);
  t.mock.timers.tick(650);
  assert.match((await success).text, /₹97,500\.00/);
  const limited = requestDemoReply({
    ...options,
    scenario: "rate_limit_exceeded",
  });
  t.mock.timers.tick(650);
  await assert.rejects(limited, { status: 429, retryAfter: "8" });
  const aborted = requestDemoReply(options);
  controller.abort();
  await assert.rejects(aborted, { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("assistant renders document-specific questions, escaped answers and expandable evidence", async () => {
  const conversation = newConversation();
  const props = {
    conversation,
    workspaceId: "workspace",
    document: DEMO_DOCUMENTS.balance_sheet,
    documentType: "balance_sheet",
    demo: true,
  };
  const render = (overrides) =>
    renderToStaticMarkup(
      createElement(AssistantPage, { ...props, ...overrides }),
    );
  const empty = render();
  assert.match(empty, /What is the current ratio on this balance sheet/);
  assert.doesNotMatch(empty, /What was my net cash flow/);
  assert.match(empty, /Questions are processed independently/);
  assert.match(
    render({ workspaceId: null, document: null }),
    /Start with a document/,
  );
  assert.match(
    render({ document: { status: "uploaded" } }),
    /Your document is processing/,
  );

  conversation.send("What is my current ratio?", async () => ({
    ...buildDemoReply("balance_sheet", "What is my current ratio?"),
    text: "**Current ratio**\n- 2.00×\n\n<img src=x onerror=alert(1)>",
  }));
  await Promise.resolve();
  const answered = render();
  assert.match(answered, /<strong>Current ratio<\/strong>/);
  assert.match(answered, /<li>2\.00×<\/li>/);
  assert.match(answered, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(answered, /<img/);
  assert.match(answered, /<details[^>]*>.*Source references/);
  assert.match(answered, /<details[^>]*>.*Calculation methodology/);
  assert.match(answered, /Rows 8, 15/);
  assert.match(answered, /balance_sheet\.current_ratio\.v1/);
  assert.match(answered, /Sample data for demonstration/);
});
