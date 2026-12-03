export const assistantVersion =
  import.meta.env?.VITE_AI_ASSISTANT_VERSION === "1.0" ? "1.0" : "2.0";

export const chatTransport =
  import.meta.env?.VITE_AI_CHAT_TRANSPORT === "json" ? "json" : "stream";
