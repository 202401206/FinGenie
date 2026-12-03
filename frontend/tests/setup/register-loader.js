import { register } from "node:module";
import { JSDOM } from "jsdom";

// Register JSX and CSS loader
register("./jsx-loader.js", import.meta.url);

// Initialize JSDOM environment for React component rendering
if (typeof globalThis.window === "undefined") {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="root"></div></body></html>',
    {
      url: "http://localhost:3000",
      pretendToBeVisual: true,
    },
  );

  const locationProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "assign") {
          return (url) => {
            if (typeof globalThis.__mockLocationAssign === "function") {
              globalThis.__mockLocationAssign(url);
            } else {
              dom.window.location.assign(url);
            }
          };
        }
        const val = dom.window.location[prop];
        if (typeof val === "function") {
          return val.bind(dom.window.location);
        }
        return val;
      },
      set(_target, prop, val) {
        dom.window.location[prop] = val;
        return true;
      },
    },
  );

  const windowProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "location") {
          return locationProxy;
        }
        const val = dom.window[prop];
        if (typeof val === "function") {
          return val.bind(dom.window);
        }
        return val;
      },
      set(_target, prop, val) {
        dom.window[prop] = val;
        return true;
      },
    },
  );

  const defineGlobal = (key, val) => {
    try {
      Object.defineProperty(globalThis, key, {
        value: val,
        configurable: true,
        writable: true,
      });
    } catch {
      globalThis[key] = val;
    }
  };

  defineGlobal("window", windowProxy);
  defineGlobal("document", dom.window.document);
  defineGlobal("navigator", dom.window.navigator);
  defineGlobal("HTMLElement", dom.window.HTMLElement);
  defineGlobal("Element", dom.window.Element);
  defineGlobal("Node", dom.window.Node);
  defineGlobal("customElements", dom.window.customElements);
  defineGlobal("history", dom.window.history);
  defineGlobal("location", locationProxy);
  defineGlobal("sessionStorage", dom.window.sessionStorage);
  defineGlobal("localStorage", dom.window.localStorage);
  defineGlobal("requestAnimationFrame", (cb) => setTimeout(cb, 0));
  defineGlobal("cancelAnimationFrame", (id) => clearTimeout(id));
}
