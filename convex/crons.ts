import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "cancel stale processing messages",
  { minutes: 5 },
  internal.system.reapStaleProcessing,
  {}
);

export default crons;
