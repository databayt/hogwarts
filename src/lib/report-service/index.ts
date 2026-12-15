// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

export { readServiceEnv } from "./config"
export { sendReport } from "./client"
export { submitReport, type SubmitResult } from "./submit"
export { requestUploadTicket } from "./ticket"
export { buildServiceBody, cleanPageUrl, hasVisualEvidence } from "./payload"
export { serviceEvidenceKeys, isServiceEvidenceKey } from "./evidence"
export { safePath } from "./paths"
export type {
  ReportServiceInput,
  ReportServiceReporter,
  ReportServiceMeta,
  SendOutcome,
} from "./types"
