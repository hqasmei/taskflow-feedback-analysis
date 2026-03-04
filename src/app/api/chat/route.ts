import { NextRequest, NextResponse } from "next/server";

const SECLAI_API_KEY = process.env.SECLAI_API_KEY;
const SECLAI_AGENT_ID = process.env.SECLAI_AGENT_ID;

const MAX_POLL_ATTEMPTS = 60;
const POLL_INTERVAL_MS = 1000;

type RunRecord = {
  run_id?: string;
  status?: string;
  output?: string | null;
  attempts?: Array<{ error?: string | null }>;
  steps?: Array<{
    step_type?: string;
    status?: string;
    output?: string | null;
  }>;
  error?: string | null;
};

function getBestRunOutput(run?: RunRecord): string | null {
  if (!run) return null;
  if (typeof run.output === "string" && run.output.trim().length > 0) {
    return run.output;
  }

  if (!Array.isArray(run.steps)) return null;

  const stepPriority = [
    "display_result",
    "prompt_call",
    "transform",
    "text",
    "retrieval",
  ];

  for (const stepType of stepPriority) {
    const step = [...run.steps]
      .reverse()
      .find(
        (item) =>
          item.step_type === stepType &&
          item.status === "completed" &&
          typeof item.output === "string" &&
          item.output.trim().length > 0,
      );

    if (step?.output) {
      return step.output;
    }
  }

  return null;
}

async function pollForCompletion(
  runId: string,
): Promise<{ output: string | null; error: string | null }> {
  const pollUrl = `https://api.seclai.com/agents/runs/${encodeURIComponent(runId)}?include_step_outputs=true`;
  console.log("Polling URL:", pollUrl);

  for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
    try {
      const response = await fetch(pollUrl, {
        headers: {
          "X-API-Key": SECLAI_API_KEY!,
          "Content-Type": "application/json",
        },
      });

      console.log(`Poll attempt ${i + 1}: status ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Poll error response:", errorText);
        // Continue polling on error, don't fail immediately
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        continue;
      }

      const data: RunRecord = await response.json();
      const run: RunRecord | undefined = data;
      const status = run?.status;
      console.log(`Poll attempt ${i + 1}: run status = ${status ?? "unknown"}`);

      if (!run || run.run_id !== runId) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        continue;
      }

      if (status === "completed") {
        return { output: getBestRunOutput(run), error: null };
      }

      if (status === "failed") {
        const errorMsg =
          run.attempts?.[0]?.error || run.error || "Agent run failed";
        return { output: null, error: errorMsg };
      }

      // Still processing, wait and retry
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    } catch (err) {
      console.error("Poll fetch error:", err);
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }

  return { output: null, error: "Timeout waiting for response" };
}

export async function POST(request: NextRequest) {
  try {
    const { message } = await request.json();

    if (!message) {
      return NextResponse.json(
        { error: "Message is required" },
        { status: 400 },
      );
    }

    if (!SECLAI_API_KEY || !SECLAI_AGENT_ID) {
      return NextResponse.json(
        { error: "Seclai API configuration missing" },
        { status: 500 },
      );
    }

    // Start the Seclai agent run
    const response = await fetch(
      `https://api.seclai.com/agents/${SECLAI_AGENT_ID}/runs`,
      {
        method: "POST",
        headers: {
          "X-API-Key": SECLAI_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          input: message,
          priority: true,
        }),
      },
    );

    if (!response.ok) {
      const errorData = await response.text();
      console.error("Seclai API error:", errorData);
      return NextResponse.json(
        { error: "Failed to get response from Seclai" },
        { status: response.status },
      );
    }

    const data = await response.json();
    const runId = data.run_id || data.id || data.runId;

    if (!runId || typeof runId !== "string") {
      console.error("Unexpected run creation response:", data);
      return NextResponse.json(
        { error: "Seclai did not return a valid run ID" },
        { status: 502 },
      );
    }

    // If already completed, return immediately
    if (data.status === "completed" && data.output) {
      return NextResponse.json({
        response: data.output,
        runId,
      });
    }

    // Poll for completion
    const result = await pollForCompletion(runId);

    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    return NextResponse.json({
      response: result.output ?? "Run completed but returned no output.",
      runId,
    });
  } catch (error) {
    console.error("Chat API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
