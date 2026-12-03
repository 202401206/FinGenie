import { parse, stringify } from "lossless-json";
import { ApiError } from "../../services/api.js";
import { readChatEvents } from "../ai-v2/eventStream.js";
import { demoDocuments, loadDemoReport } from "./demoDocuments.js";
import { buildDemoAnswer } from "./demoConversation.js";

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
  { code: "replay", label: "Replay a recorded bank answer" },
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

function unavailable() {
  const text =
    "No recorded answer matches this prompt. Switch to the normal demo to ask in your own words.";
  return {
    version: "2.0",
    text,
    blocks: [{ type: "text", id: "demo-example", markdown: text }],
    suggestions: [],
    limitations: [],
    disclaimer: "",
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
  if (type !== "bank_statement") return unavailable();
  const examples = await fixture("blocks");
  const prompt = normalized(message);
  const followUp = prompt === normalized(examples.transactions.request.message);
  if (followUp) {
    const [, next] = await fixture("multi");
    const eligible = next.request.history.every((turn, index) => {
      const previous = history.at(index - next.request.history.length);
      return previous?.role === turn.role && previous.content === turn.content;
    });
    return eligible ? next.response : unavailable();
  }
  const match = Object.values(examples).find(
    ({ request }) => normalized(request.message) === prompt,
  );
  if (match) return match.response;
  if (prompt === "flag any unusual or duplicate transactions")
    return examples.flags.response;
  return unavailable();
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

function pauseForStop(signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    function stop() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, 1600);
    signal.addEventListener("abort", stop, { once: true });
  });
}

export async function requestDemoChatV2({
  sample = "bank",
  message,
  history,
  signal,
  onProgress,
  scenario,
}) {
  signal.throwIfAborted();
  const { document } = demoDocuments[sample];
  const localAnswer = async () => {
    const report = await loadDemoReport(sample);
    signal.throwIfAborted();
    return buildDemoAnswer(sample, document, report, message, history);
  };
  if (!scenario) {
    onProgress?.("Reading the sample document");
    return localAnswer();
  }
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
  if (scenario === "slow") {
    onProgress?.("Reading the sample document");
    await pauseForStop(signal);
    return localAnswer();
  }

  const example = await fixture(
    scenario === "terminal" || scenario === "interrupted" ? "error" : "stream",
  );
  let events;
  if (scenario === "terminal") events = example.events;
  else if (scenario === "interrupted") events = example.events.slice(0, -1);
  else if (sample !== "bank") return localAnswer();
  else if (normalized(message) === normalized(example.request.message))
    events = example.events;
  else {
    const response = await recordedAnswer(
      document.document_type,
      message,
      history,
    );
    events = [
      ...example.events.filter(
        ({ event }) => event === "status" || event === "verifying",
      ),
      { event: "done", data: response },
    ];
  }
  signal.throwIfAborted();
  return readChatEvents(replay(events, 250), {
    documentId: document.id,
    signal,
    onProgress,
  });
}
