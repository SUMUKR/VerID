import { Queue } from "bullmq";
import { env } from "../config/env.js";

export interface VerificationJobData {
  documentId: string;
  userId: string;
}

export const VERIFICATION_QUEUE_NAME = "verid-verification";

export const verificationQueue = new Queue<VerificationJobData>(
  VERIFICATION_QUEUE_NAME,
  {
    connection: { url: env.redisUrl },
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  }
);

export async function enqueueVerificationJob(data: VerificationJobData) {
  await verificationQueue.add("verify-document", data, {
    jobId: `doc-${data.documentId}-${Date.now()}`,
  });
}
