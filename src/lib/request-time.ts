import "server-only";
import { cache } from "react";

/** When this request was rendered: one value for the whole render, so everything rendered from it agrees. */
export const requestTime = cache(() => Date.now());
