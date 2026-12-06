/** Runs a fit away from the interface thread, reporting progress as it goes. */
import { runComparison, runScaling } from "./estimate.js";

self.addEventListener("message", (event) => {
  const { task, config } = event.data;
  const report = progress => self.postMessage({ type: "progress", progress });
  try {
    const result = task === "scaling" ? runScaling(config, report) : runComparison(config, report);
    self.postMessage({ type: "result", result });
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
});
