import { wilsonLowerBound } from "../src/05-drift-monitor/monitor.js";
import { driftBench, gatewayBench, locatorBench, runnerBench, schedulerBench } from "./scenarios.js";

console.log("1 gateway  ", await gatewayBench());
console.log("2 scheduler", schedulerBench());
console.log("3 runner   ", await runnerBench());
console.log("4 locator  ", locatorBench());
console.log("5 drift    ", driftBench(), { wilson10of10: wilsonLowerBound(10, 10), wilson200of200: wilsonLowerBound(200, 200) });
