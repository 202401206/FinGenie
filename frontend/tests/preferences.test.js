import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createPreferencesStore,
  readCachedTheme,
} from "../src/context/preferences.js";
import AppLayout from "../src/components/layout/AppLayout.jsx";
import { AuthContext } from "../src/context/authContextDefinition.js";
import { PreferencesContext } from "../src/hooks/usePreferences.js";
import SettingsPage from "../src/features/settings/SettingsPage.jsx";
import { TransactionHistoryPage } from "../src/features/transactions/TransactionHistoryPage.jsx";
import { TransactionDetailDrawer } from "../src/features/transactions/TransactionDetailDrawer.jsx";

function stubStorage(t, localStorage) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage },
  });
  t.after(() => {
    if (previousWindow)
      Object.defineProperty(globalThis, "window", previousWindow);
    else delete globalThis.window;
  });
}

function storage(t) {
  const cache = new Map();
  stubStorage(t, {
    getItem: (key) => cache.get(key),
    setItem: (key, value) => cache.set(key, value),
    removeItem: (key) => cache.delete(key),
  });
  return cache;
}

test("the first paint prefers the confirmed tab theme and falls back to the OS", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.ok(html.indexOf(bootstrap) < html.indexOf('rel="stylesheet"'));

  function boot(matches, getItem) {
    const dataset = {};
    runInNewContext(bootstrap, {
      window: { matchMedia: () => ({ matches }) },
      sessionStorage: { getItem },
      document: { documentElement: { dataset } },
    });
    return dataset.theme;
  }

  assert.equal(
    boot(false, () => "dark"),
    "dark",
  );
  assert.equal(
    boot(true, () => "light"),
    "light",
  );
  assert.equal(
    boot(true, () => "unknown"),
    "dark",
  );
  assert.equal(
    boot(false, () => {
      throw new Error("Blocked storage");
    }),
    "light",
  );
});

test("preferences load once in flight and persist only the confirmed account theme", async (t) => {
  const cache = storage(t);
  const { promise, resolve } = Promise.withResolvers();
  const request = t.mock.fn(() => promise);
  const store = createPreferencesStore("account:a", request);
  const deactivate = store.activate();

  const first = store.load("token-a");
  await store.load("token-a");
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(request.mock.calls[0].arguments, [
    "/me/preferences",
    { method: "GET" },
    "token-a",
  ]);
  resolve({ theme: "dark", default_currency: "INR" });
  await first;
  deactivate();

  assert.deepEqual(store.getSnapshot().settings, {
    currency: "INR",
    theme: "dark",
  });
  assert.deepEqual([...cache], [["fingenie:theme:account:a", "dark"]]);
  assert.equal(
    createPreferencesStore("account:a").getSnapshot().cachedTheme,
    "dark",
  );
  assert.equal(
    createPreferencesStore("account:b").getSnapshot().cachedTheme,
    null,
  );
});

test("optimistic changes roll back on failure and successful writes send only the changed field", async (t) => {
  const cache = storage(t);
  const failed = Promise.withResolvers();
  const success = Promise.withResolvers();
  const responses = [
    Promise.resolve({ theme: "light", default_currency: "GBP" }),
    failed.promise,
    success.promise,
  ];
  const request = t.mock.fn(() => responses.shift());
  const store = createPreferencesStore("account:a", request);
  store.activate();
  await store.load("token-a");

  const themeSave = store.update("theme", "dark", "updated-token-a");
  assert.deepEqual(store.getSnapshot().settings, {
    currency: "GBP",
    theme: "dark",
  });
  assert.equal(cache.get("fingenie:theme:account:a"), "light");
  await store.update("currency", "USD", "updated-token-a");
  assert.equal(request.mock.callCount(), 2);
  assert.equal(request.mock.calls[1].arguments[1].body, '{"theme":"dark"}');
  assert.equal(request.mock.calls[1].arguments[2], "updated-token-a");
  failed.reject(new Error("Preference service unavailable"));
  await themeSave;

  assert.deepEqual(store.getSnapshot().settings, {
    currency: "GBP",
    theme: "light",
  });
  assert.equal(store.getSnapshot().error, "Preference service unavailable");
  assert.equal(store.getSnapshot().errorField, "theme");
  assert.equal(store.getSnapshot().saving, "");

  const currencySave = store.update("currency", "EUR", "updated-token-a");
  assert.equal(store.getSnapshot().settings.currency, "EUR");
  assert.equal(
    request.mock.calls[2].arguments[1].body,
    '{"default_currency":"EUR"}',
  );
  success.resolve({ theme: "light", default_currency: "EUR" });
  await currencySave;
  assert.deepEqual(store.getSnapshot().settings, {
    currency: "EUR",
    theme: "light",
  });
  assert.equal(store.getSnapshot().error, "");
});

test("late GET and PATCH responses from an abandoned account scope cannot replace a new preference", async (t) => {
  const cache = storage(t);
  const lateGet = Promise.withResolvers();
  const latePatch = Promise.withResolvers();
  const initial = { theme: "light", default_currency: "GBP" };

  const abandonedRead = createPreferencesStore(
    "account:a",
    () => lateGet.promise,
  );
  const stopReading = abandonedRead.activate();
  const get = abandonedRead.load("original-token-a");
  stopReading();

  const abandonedWrite = createPreferencesStore(
    "account:a",
    (_endpoint, options) =>
      options.method === "PATCH" ? latePatch.promise : Promise.resolve(initial),
  );
  const stopWriting = abandonedWrite.activate();
  await abandonedWrite.load("original-token-a");
  const patch = abandonedWrite.update("theme", "dark", "original-token-a");
  stopWriting();

  const activeAccount = createPreferencesStore("account:b", async () => ({
    theme: "dark",
    default_currency: "JPY",
  }));
  activeAccount.activate();
  await activeAccount.load("token-b");

  lateGet.resolve({ theme: "dark", default_currency: "USD" });
  latePatch.resolve({ theme: "dark", default_currency: "GBP" });
  await Promise.all([get, patch]);

  assert.deepEqual(activeAccount.getSnapshot().settings, {
    currency: "JPY",
    theme: "dark",
  });
  assert.equal(abandonedRead.getSnapshot().settings, null);
  assert.deepEqual(
    [...cache],
    [
      ["fingenie:theme:account:a", "light"],
      ["fingenie:theme:account:b", "dark"],
    ],
  );
});

test("a failed initial preference load keeps cached appearance and can be retried", async (t) => {
  const cache = storage(t);
  cache.set("fingenie:theme:account:a", "dark");
  const request = t.mock.fn(async () => {
    throw new Error("Offline");
  });
  request.mock.mockImplementationOnce(
    async () => ({ theme: "light", default_currency: "INR" }),
    1,
  );
  const store = createPreferencesStore("account:a", request);
  store.activate();
  await store.load("token");
  assert.equal(store.getSnapshot().status, "error");
  assert.equal(store.getSnapshot().cachedTheme, "dark");

  await store.load("token");
  assert.equal(store.getSnapshot().status, "ready");
  assert.equal(store.getSnapshot().cachedTheme, "light");
});

test("demo theme survives re-entry and remains independent of signed-out and account scopes", async (t) => {
  const cache = storage(t);
  cache.set("fingenie:theme:account:a", "light");
  const request = t.mock.fn();
  const demo = createPreferencesStore("demo", request);
  demo.activate();
  await demo.load();
  await demo.update("theme", "system");
  assert.equal(demo.getSnapshot().cachedTheme, null);
  await demo.update("theme", "dark");
  await demo.update("currency", "USD");
  assert.equal(request.mock.callCount(), 0);
  assert.equal(
    createPreferencesStore("demo").getSnapshot().cachedTheme,
    "dark",
  );
  assert.equal(
    createPreferencesStore("signed-out").getSnapshot().cachedTheme,
    null,
  );
  assert.equal(readCachedTheme("account:a"), "light");
});

test("demo Settings renders both previews, enables appearance, and disables account and data changes", () => {
  const markup = renderToStaticMarkup(
    createElement(
      AuthContext.Provider,
      { value: { user: null, loading: false } },
      createElement(
        PreferencesContext.Provider,
        { value: { theme: "dark", status: "demo" } },
        createElement(SettingsPage),
      ),
    ),
  );

  assert.match(
    markup,
    /<button[^>]*class="theme-option" aria-pressed="false">/,
  );
  assert.match(markup, /<button[^>]*class="theme-option" aria-pressed="true">/);
  assert.match(markup, /class="theme-preview" data-theme="light"/);
  assert.match(markup, /class="theme-preview" data-theme="dark"/);
  assert.match(markup, /class="settings-save-button" disabled="">Save changes/);
  assert.match(markup, /class="delete-button" disabled="">Delete all data/);
  assert.doesNotMatch(markup, /<select/);
});

test("the application shell exposes the current page and a mobile navigation control", () => {
  for (const [activePage, label] of [
    ["home", "Documents"],
    ["upload", "Documents"],
    ["settings", "Settings"],
    ["assistant", "AI Assistant"],
    ["dashboard", "Dashboard"],
  ]) {
    const markup = renderToStaticMarkup(
      createElement(
        AppLayout,
        {
          activePage,
          onNavigate: () => {},
        },
        label,
      ),
    );
    assert.match(
      markup,
      /aria-label="Open navigation" aria-haspopup="dialog" aria-expanded="false"/,
    );
    assert.match(
      markup,
      new RegExp(`aria-label="${label}" title="${label}" aria-current="page"`),
    );
    assert.equal(markup.match(/aria-current="page"/g).length, 1);
    assert.doesNotMatch(markup, /aria-label="Chat History"/);
    assert.match(markup, /<main[^>]*class="fg-page-content"/);
  }
});

test("ledger exposes a keyboard-scrollable region and retains debit, credit and balance columns", () => {
  const transaction = {
    id: "row-1",
    type: "debit",
    description: "Purchase",
    amount: 13.64,
    debit: 13.64,
    credit: null,
    balance: 123456789.42,
    currency: "USD",
    date: "2026-06-28",
    source_row: 19,
    source_file: "Statement.csv",
  };
  const markup = renderToStaticMarkup(
    createElement(TransactionHistoryPage, {
      transactions: [transaction],
      onSelectTransaction: () => {},
    }),
  );
  assert.match(
    markup,
    /role="region" aria-label="Scrollable financial transactions" tabindex="0"/i,
  );
  assert.match(
    markup,
    /<button type="button" class="fg-ledger-detail-button">Purchase<\/button>/,
  );
  for (const label of ["Debit", "Credit", "Balance"]) {
    assert.match(markup, new RegExp(`<th[^>]*>${label}</th>`));
  }
  assert.match(markup, /123,456,789\.42/);

  const drawer = renderToStaticMarkup(
    createElement(TransactionDetailDrawer, {
      isOpen: true,
      transaction,
      onClose: () => {},
    }),
  );
  assert.match(drawer, /<dialog[^>]*aria-labelledby="fg-record-title"/);
  assert.match(drawer, /aria-label="Close transaction detail"/);
});

test("key text, focus and chart colors meet contrast targets in light and dark", () => {
  const css = readFileSync(
    new URL("../src/styles/design-tokens.css", import.meta.url),
    "utf8",
  );
  function readTokens(block) {
    return Object.fromEntries(
      [...block.matchAll(/--fg-([\w-]+): (#\w+|var\(--fg-[\w-]+\));/g)].map(
        ([, name, color]) => [name, color],
      ),
    );
  }

  const shared = readTokens(css.match(/:root \{([^}]+)}/)[1]);
  const [light, dark] = [
    ...css.matchAll(/\[data-theme="(?:light|dark)"\] \{([^}]+)}/g),
  ].map(([, block]) => ({ ...shared, ...readTokens(block) }));

  function colorFor(palette, name) {
    const color = palette[name];
    assert.ok(color, `Missing color token ${name}`);
    if (color.startsWith("#")) return color.slice(1);
    return colorFor(palette, color.slice("var(--fg-".length, -1));
  }

  function luminance(hex) {
    const rgb =
      hex.length === 3
        ? [...hex].map((char) => char.repeat(2))
        : hex.match(/../g);
    const [red, green, blue] = rgb.map((channel) => {
      const value = Number.parseInt(channel, 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }

  const pairs = [
    ["text", "bg", 4.5],
    ["inverse-text", "hero", 4.5],
    ["inverse-muted", "hero", 4.5],
    ["analytics-coral", "hero", 4.5],
    ["inverse-text", "obsidian", 4.5],
    ["inverse-muted", "obsidian", 4.5],
    ["emerald", "hero", 4.5],
    ["emerald", "emerald-tinted", 4.5],
    ["on-emerald", "emerald", 4.5],
    ["inverse-border", "obsidian-raised", 3],
    ["method", "method-bg", 4.5],
    ["text-2", "surface", 4.5],
    ["muted", "surface", 4.5],
    ["muted", "elevated", 4.5],
    ["placeholder", "input", 4.5],
    ["disabled", "disabled-bg", 4.5],
    ["on-primary", "primary", 4.5],
    ["on-primary", "primary-hover", 4.5],
    ["primary", "selected", 4.5],
    ["positive", "positive-bg", 4.5],
    ["negative-ink", "negative-bg", 4.5],
    ["warning-ink", "warning-bg", 4.5],
    ["info", "info-bg", 4.5],
    ["focus", "surface", 3],
    ["input-border", "input", 3],
    ["chart-positive", "chart-grid", 3],
    ["chart-negative", "chart-grid", 3],
    ["chart-info", "chart-grid", 3],
    ["chart-warning", "chart-grid", 3],
    ["chart-net", "chart-grid", 3],
    ["chart-balanced", "chart-grid", 3],
  ];

  for (const [index, palette] of [light, dark].entries()) {
    for (const [foreground, background, minimum] of pairs) {
      const values = [
        luminance(colorFor(palette, foreground)),
        luminance(colorFor(palette, background)),
      ];
      const ratio = (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
      assert.ok(
        ratio >= minimum,
        `${index === 0 ? "Light" : "Dark"} ${foreground}/${background} is ${ratio.toFixed(2)}:1`,
      );
    }
  }
});
