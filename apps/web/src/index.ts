import { packageName as apiClient } from "@kingside/api-client";
import { packageName as review } from "@kingside/review";
import { packageName as ui } from "@kingside/ui";

/** Kingside web app. The Vite + React shell replaces this placeholder in #22. */
export const packageName = "@kingside/web";

export const dependsOn = [apiClient, review, ui] as const;
