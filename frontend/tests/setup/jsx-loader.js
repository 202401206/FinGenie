import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  if (result.url.endsWith(".jsx") || result.url.includes(".jsx?")) {
    return {
      ...result,
      format: "module",
      shortCircuit: true,
    };
  }
  if (result.url.endsWith(".css") || result.url.includes(".css?")) {
    return {
      ...result,
      format: "module",
      shortCircuit: true,
    };
  }
  return result;
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".css") || url.includes(".css?")) {
    return {
      format: "module",
      shortCircuit: true,
      source: "export default {};",
    };
  }
  if (
    url.endsWith(".jsx") ||
    url.includes(".jsx?") ||
    (url.includes("/tests/") && url.endsWith(".test.js"))
  ) {
    const cleanUrl = url.split("?")[0];
    const filePath = fileURLToPath(cleanUrl);
    const code = await fs.readFile(filePath, "utf8");
    const transformed = await esbuild.transform(code, {
      loader: "jsx",
      format: "esm",
      jsx: "automatic",
      sourcemap: "inline",
      sourcefile: filePath,
    });
    return {
      format: "module",
      shortCircuit: true,
      source: transformed.code,
    };
  }
  return nextLoad(url, context);
}
