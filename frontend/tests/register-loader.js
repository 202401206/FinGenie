import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./tests/jsx-loader.js", pathToFileURL("./"));
