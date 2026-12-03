import { parse, stringify } from "lossless-json";
import { ApiError } from "../../services/api.js";
import { readChatEvents } from "../ai-v2/eventStream.js";

export const demoChatDocumentId = "30000000-0000-4000-8000-000000000001";

export const demoChatPrompts = [
  ["Spending breakdown", "Show my spending categories"],
  ["Follow up after the breakdown", "Why is that so high?"],
  ["Debit totals", "What are my total debits?"],
  ["Unusual or duplicate entries", "Flag unusual or duplicate transactions"],
  ["Reduce all debits", "What if I reduce spending by 20%?"],
  ["Reduce a category", "What if I reduce Food and Groceries by 12.50%?"],
  ["Cancel a recurring payment", "Cancel synthetic streaming"],
  ["Unavailable information", "What is my credit score?"],
];

export const demoStreamOutcomes = [
  { code: "slow", label: "Slow stream · try Stop" },
  { code: "terminal", label: "Verification failure" },
  { code: "interrupted", label: "Interrupted stream" },
  { code: "preflight", label: "Unavailable workspace (HTTP 404)" },
  { code: "cooldown", label: "Rate limit (HTTP 429)" },
];

const fixtures = {
  blocks: () =>
    import("../../../../contracts/examples/ai-v2/chat-blocks.json?raw"),
  multi: () =>
    import("../../../../contracts/examples/ai-v2/chat-multi-turn.json?raw"),
  stream: () =>
    import("../../../../contracts/examples/ai-v2/sse-success.json?raw"),
  error: () =>
    import("../../../../contracts/examples/ai-v2/sse-error.json?raw"),
  preflight: () =>
    import("../../../../contracts/examples/ai-v2/sse-preflight-error.json?raw"),
};

async function fixture(name) {
  return parse((await fixtures[name]()).default);
}

function unavailable(type, followUp) {
  const text =
    type !== "bank_statement"
      ? "Recorded Assistant V2 examples are available for the synthetic bank statement."
      : followUp
        ? "Start with the spending breakdown in this thread before asking about its largest category."
        : "This demo plays recorded examples. Choose a sample question in Demo settings.";
  return {
    version: "2.0",
    text,
    blocks: [
      {
        type: "unavailable",
        id: "demo-example",
        topic: "Recorded example",
        status: "unavailable",
        reason: text,
        limitations: [],
      },
    ],
    suggestions:
      type === "bank_statement"
        ? [
            {
              label: "Spending breakdown",
              prompt: demoChatPrompts[0][1],
              action_type: "query",
            },
          ]
        : [],
    limitations: [],
    disclaimer: "Synthetic data for demonstration.",
    calculation_ids: [],
    source_refs: [],
  };
}

const normalized = (message) =>
  message
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, "");

async function recordedAnswer(type, message, history) {
  if (type !== "bank_statement") return unavailable(type);
  const examples = await fixture("blocks");
  const prompt = normalized(message);
  const followUp = prompt === normalized(examples.transactions.request.message);
  if (followUp) {
    const [, next] = await fixture("multi");
    const eligible = next.request.history.every((turn, index) => {
      const previous = history.at(index - next.request.history.length);
      return previous?.role === turn.role && previous.content === turn.content;
    });
    return eligible ? next.response : unavailable(type, true);
  }
  const match = Object.values(examples).find(
    ({ request }) => normalized(request.message) === prompt,
  );
  if (match) return match.response;
  if (prompt === "flag any unusual or duplicate transactions")
    return examples.flags.response;
  return unavailable(type);
}

// Stream the captured events from local fixture assets. This adapter has no
// authenticated transport or private endpoint, even when the visitor is signed in.
function replay(events, delay) {
  const encoder = new TextEncoder();
  let index = 0;
  let timer;
  return new Response(
    new ReadableStream({
      start(controller) {
        function next() {
          const entry = events[index++];
          if (!entry) return controller.close();
          controller.enqueue(
            encoder.encode(
              `event: ${entry.event}\ndata: ${stringify(entry.data)}\n\n`,
            ),
          );
          timer = setTimeout(next, delay);
        }
        timer = setTimeout(next, delay);
      },
      cancel() {
        clearTimeout(timer);
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

export async function requestDemoChatV2({
  type,
  message,
  history,
  signal,
  onProgress,
  scenario,
}) {
  signal.throwIfAborted();
  if (scenario === "preflight") {
    const example = await fixture("preflight");
    signal.throwIfAborted();
    throw new ApiError(
      Number(example.http_status.toString()),
      example.response.detail.code,
    );
  }
  if (scenario === "cooldown")
    throw new ApiError(
      429,
      "rate_limit_exceeded",
      undefined,
      null,
      null,
      null,
      5,
    );
  const example = await fixture(
    scenario === "terminal" || scenario === "interrupted" ? "error" : "stream",
  );
  let events;
  if (scenario === "terminal") events = example.events;
  else if (scenario === "interrupted") events = example.events.slice(0, -1);
  else {
    const isRecordedStream =
      type === "bank_statement" &&
      normalized(message) === normalized(example.request.message);
    if (isRecordedStream) events = example.events;
    else {
      const response = await recordedAnswer(type, message, history);
      events = [
        ...example.events.filter(
          ({ event }) => event === "status" || event === "verifying",
        ),
        { event: "done", data: response },
      ];
    }
  }
  signal.throwIfAborted();
  return readChatEvents(replay(events, scenario === "slow" ? 1200 : 250), {
    documentId: demoChatDocumentId,
    signal,
    onProgress,
  });
}
