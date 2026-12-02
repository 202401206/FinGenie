import esbuild from "esbuild";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

export async function load(url, context, nextLoad) {
  if (url.endsWith(".css")) {
    return {
      format: "module",
      shortCircuit: true,
      source: "export default {};",
    };
  }

  if (url.endsWith(".jsx")) {
    const filePath = fileURLToPath(url);
    const code = await fs.readFile(filePath, "utf8");
    const result = await esbuild.transform(code, {
      loader: "jsx",
      format: "esm",
      jsx: "automatic",
    });
    return {
      format: "module",
      shortCircuit: true,
      source: result.code,
    };
  }

  return nextLoad(url, context);
}
