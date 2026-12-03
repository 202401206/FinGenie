import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantPage } from "../src/features/assistant/AssistantPage.jsx";
import { ConversationHistory } from "../src/features/assistant/ConversationHistory.jsx";
import {
  CALCULATIONS,
  SUGGESTIONS,
  suggestedFollowUps,
} from "../src/features/assistant/catalog.js";
import {
  describeChatError,
  isValidQuestion,
  messageLength,
  requestAssistantReply,
  retryDeadline,
} from "../src/features/assistant/chatService.js";
import {
  activeTurns,
  chatTitle,
  createConversation,
} from "../src/features/assistant/conversation.js";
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
  assert.equal(
    conversation.getSnapshot().pendingChatId,
    conversation.getSnapshot().activeId,
  );
  unsubscribe();
  reply.resolve(REPLY);
  await reply.promise;
  assert.equal(activeTurns(conversation.getSnapshot())[0].response, REPLY);

  assert.equal(conversation.send("How much went out?", ask), true);
  await reply.promise;
  assert.deepEqual(requests, ["What was my cash flow?", "How much went out?"]);
  assert.equal(activeTurns(conversation.getSnapshot()).length, 2);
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
  assert.equal(
    activeTurns(conversation.getSnapshot())[0].message,
    "New question",
  );
  assert.equal(activeTurns(conversation.getSnapshot())[0].status, "pending");

  conversation.clear();
  newReply.reject({ status: 429, retryAfter: "60" });
  await newReply.promise.catch(() => {});
  assert.equal(conversation.getSnapshot().retryAt, 0);
  assert.equal(activeTurns(conversation.getSnapshot()).length, 0);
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
  const [failed] = activeTurns(conversation.getSnapshot());
  assert.equal(failed.status, "failed");
  assert.equal(conversation.getSnapshot().retryAt, 6000);

  const switched = createConversation(rateLimit, "second");
  assert.deepEqual(activeTurns(switched.getSnapshot()), []);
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
  assert.deepEqual(activeTurns(conversation.getSnapshot()), [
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
    assert.deepEqual(activeTurns(conversation.getSnapshot()), []);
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
    empty,
    /<details class="fg-chat-demo-settings"><summary>Demo developer controls/,
  );
  assert.match(empty, /aria-expanded="false" aria-controls="fg-chat-history"/);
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
  assert.match(
    answered,
    /<details[^>]*>.*Answer evidence.*Source references.*Calculation methodology/,
  );
  assert.match(answered, /Regenerate answer/);
  assert.match(answered, /Suggested follow-up questions/);
  assert.match(answered, /aria-label="Edit question"/);
  assert.match(answered, /Rows 8, 15/);
  assert.match(answered, /balance_sheet\.current_ratio\.v1/);
  assert.match(answered, /Sample data for demonstration/);
});

test("chat switching preserves each transcript and routes pending answers to their originating chat", async () => {
  const conversation = newConversation();
  const reply = deferred();
  assert.equal(
    conversation.send("First question", async () => REPLY),
    true,
  );
  await Promise.resolve();
  const firstId = conversation.getSnapshot().activeId;

  conversation.newChat();
  assert.deepEqual(activeTurns(conversation.getSnapshot()), []);
  assert.equal(
    conversation.send("Second question", () => reply.promise),
    true,
  );
  const secondId = conversation.getSnapshot().activeId;
  assert.notEqual(firstId, secondId);
  assert.equal(conversation.getSnapshot().chats.length, 2);

  assert.equal(conversation.switchChat(firstId), true);
  assert.deepEqual(
    activeTurns(conversation.getSnapshot()).map((turn) => turn.message),
    ["First question"],
  );
  assert.equal(conversation.getSnapshot().pendingChatId, secondId);
  assert.equal(
    conversation.send("Another first question", async () => REPLY),
    false,
  );

  const secondReply = { ...REPLY, text: "Second answer" };
  reply.resolve(secondReply);
  await reply.promise;
  assert.equal(activeTurns(conversation.getSnapshot())[0].response, REPLY);
  assert.equal(conversation.switchChat(secondId), true);
  assert.equal(
    activeTurns(conversation.getSnapshot())[0].response,
    secondReply,
  );
});

test("chat names can be changed independently and deleting a pending chat aborts its work", async () => {
  const conversation = newConversation();
  conversation.send("Bank statement questions", async () => REPLY);
  await Promise.resolve();
  const firstId = conversation.getSnapshot().activeId;
  assert.equal(
    chatTitle(conversation.getSnapshot().chats[0]),
    "Bank statement questions",
  );
  assert.equal(conversation.renameChat(firstId, "  "), false);
  assert.equal(conversation.renameChat(firstId, "x".repeat(81)), false);
  assert.equal(
    conversation.renameChat(firstId, "  November statement  "),
    true,
  );

  const reply = deferred();
  let signal;
  conversation.newChat();
  conversation.send("Delete this chat", (_message, abortSignal) => {
    signal = abortSignal;
    return reply.promise;
  });
  const secondId = conversation.getSnapshot().activeId;
  assert.equal(conversation.deleteChat(secondId), true);
  assert.equal(signal.aborted, true);
  reply.resolve(REPLY);
  await reply.promise;
  const snapshot = conversation.getSnapshot();
  assert.equal(snapshot.pendingChatId, null);
  assert.equal(snapshot.activeId, firstId);
  assert.deepEqual(snapshot.chats.map(chatTitle), ["November statement"]);
  assert.equal(conversation.switchChat(secondId), false);
  assert.equal(conversation.deleteChat(firstId), true);
  assert.deepEqual(conversation.getSnapshot().chats, []);
});

test("editing an earlier question resends only the changed text and preserves later turns", async () => {
  const conversation = newConversation();
  const requests = [];
  async function ask(message) {
    requests.push(message);
    return { ...REPLY, text: message };
  }
  conversation.send("My deposits?", ask);
  await Promise.resolve();
  conversation.send("My closing balance?", ask);
  await Promise.resolve();
  const [first, second] = activeTurns(conversation.getSnapshot());
  assert.equal(conversation.edit(first.id, first.message, ask), false);
  assert.equal(conversation.edit(first.id, "   ", ask), false);
  assert.equal(
    conversation.edit(first.id, "What were my total deposits?", ask),
    true,
  );
  assert.equal(conversation.edit(first.id, "Duplicate send", ask), false);
  await Promise.resolve();

  const [edited, later] = activeTurns(conversation.getSnapshot());
  assert.equal(edited.id, first.id);
  assert.equal(edited.response.text, "What were my total deposits?");
  assert.equal(later, second);
  assert.deepEqual(requests, [
    "My deposits?",
    "My closing balance?",
    "What were my total deposits?",
  ]);
});

test("regeneration reuses the latest answered question and preserves its previous answer on failure", async () => {
  const conversation = newConversation();
  conversation.send("My deposits?", async () => REPLY);
  await Promise.resolve();
  conversation.send("My cash flow?", async () => REPLY);
  await Promise.resolve();
  const [earlier, latest] = activeTurns(conversation.getSnapshot());
  let regeneratedQuestion;
  conversation.regenerate(async (message) => {
    regeneratedQuestion = message;
    throw { status: 503, code: "provider_unavailable" };
  });
  assert.equal(
    activeTurns(conversation.getSnapshot()).at(-1).response,
    latest.response,
  );
  await Promise.resolve();

  assert.equal(regeneratedQuestion, latest.message);
  assert.equal(
    activeTurns(conversation.getSnapshot()).at(-1).response,
    latest.response,
  );
  assert.equal(activeTurns(conversation.getSnapshot()).at(-1).status, "failed");
  assert.equal(
    conversation.regenerate(async () => REPLY),
    false,
  );

  const newReply = { ...REPLY, text: "Regenerated result" };
  assert.equal(
    conversation.retry(latest.id, async () => newReply),
    true,
  );
  await Promise.resolve();
  assert.equal(activeTurns(conversation.getSnapshot()).length, 2);
  assert.equal(activeTurns(conversation.getSnapshot())[0], earlier);
  assert.equal(
    activeTurns(conversation.getSnapshot()).at(-1).response,
    newReply,
  );
});

test("workspace invalidation clears every chat, including inactive history", async () => {
  const conversation = newConversation();
  conversation.send("First", async () => REPLY);
  await Promise.resolve();
  conversation.newChat();
  conversation.send("Second", async () => REPLY);
  await Promise.resolve();
  conversation.newChat();
  assert.equal(conversation.getSnapshot().chats.length, 2);
  conversation.send("Lost workspace access", async () => {
    throw { status: 404 };
  });
  await Promise.resolve();
  assert.deepEqual(conversation.getSnapshot().chats, []);
  assert.equal(conversation.getSnapshot().activeId, null);
  assert.equal(
    conversation.send("Try again", async () => REPLY),
    false,
  );
});

test("follow-up questions rank related calculations and omit questions already covered", () => {
  const deposit = buildDemoReply(
    "bank_statement",
    "What are my total deposits?",
  );
  const flow = buildDemoReply("bank_statement", "What is my net cash flow?");
  const turns = [
    {
      message: "What are my total deposits?",
      status: "answered",
      response: deposit,
    },
    {
      message: "What is my net cash flow?",
      status: "answered",
      response: {
        ...flow,
        text: "Current ratio 500",
        calculation_ids: [
          ...flow.calculation_ids,
          "balance_sheet.current_ratio.v1",
          "unknown",
        ],
      },
    },
  ];
  assert.deepEqual(
    suggestedFollowUps("bank_statement", turns).map(({ title }) => title),
    ["Total spending", "Closing balance"],
  );
  assert.deepEqual(
    suggestedFollowUps("bank_statement", [
      { message: "Question", status: "pending" },
    ]),
    [],
  );
  assert.deepEqual(suggestedFollowUps("invalid", turns), []);
});

test("chat history marks the selected and pending chats and includes management controls", () => {
  const list = [
    { id: 1, title: "Monthly spending", turns: [] },
    { id: 2, title: "Business statement", turns: [] },
  ];
  const history = renderToStaticMarkup(
    createElement(ConversationHistory, {
      open: true,
      chats: list,
      activeId: 1,
      pendingChatId: 2,
    }),
  );
  assert.match(history, /aria-current="true" title="Monthly spending"/);
  assert.match(history, /Business statement<\/strong><small>Answering…/);
  assert.match(history, /aria-label="Rename Monthly spending"/);
  assert.match(history, /aria-label="Delete Business statement"/);
  assert.match(history, /New chat/);
});
