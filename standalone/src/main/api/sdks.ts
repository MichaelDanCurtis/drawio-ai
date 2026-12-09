import type AnthropicSdk from "@anthropic-ai/sdk";
import type OpenAiSdk from "openai";

/*
 * The two AI SDKs are loaded the first time a chat or Settings uses an API key, not at every start:
 * together they were half of the main process's code. build.mjs bundles each into a file of its
 * own beside main.js (sdk-anthropic.js, sdk-openai.js) and points these `require`s at those files;
 * run from the sources (the unit tests), they find the packages themselves.
 */

/** Anthropic's SDK: the client class, with its error classes on it. */
export function anthropicSdk(): typeof AnthropicSdk {
	return require("@anthropic-ai/sdk").default;
}

/** OpenAI's SDK (also used for the providers that speak OpenAI's protocol): the client class, with its error classes on it. */
export function openAiSdk(): typeof OpenAiSdk {
	return require("openai").default;
}
